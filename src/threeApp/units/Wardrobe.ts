import * as T from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { visibleParts, type Appearance } from '../../core/Appearance.ts';
import { itemCatalog, type Body } from '../../core/ItemCatalog.ts';
import type { ResourceKind } from '../../core/ResourceManager.ts';
import type { Resident } from '../../core/Residents.ts';
import { fitTool, workClip, type WorkAction } from './WorkAnimation.ts';

export interface Motion {
  clip: T.AnimationClip;
  arms: Map<string, T.Quaternion>;
}

export interface Look {
  key: string;
  portraitKey: string;
  appearance: Appearance;
  parts: string[];
  motion: Motion;
  work?: WorkAction;
}

interface Outfit extends Look {
  geometry: T.BufferGeometry;
  users: number;
}

const portraitSlots = new Set([
  'Face', 'Hair', 'UnderHat', 'Beard', 'Hat', 'Neck', 'Top', 'Torso',
  'Strap', 'Cloak', 'Collar', 'Back', 'Apron', 'Surcoat',
]);

export interface DressedModel {
  readonly body: Body;
  rig: T.Group;
  mesh: T.SkinnedMesh;
  mixer: T.AnimationMixer;
  walk: T.AnimationAction;
  outfit: Outfit;
}

// The game export shares one skin per body, with all vertices in the rig's local space.
function combine(parts: T.SkinnedMesh[], appearance: Appearance, skin: T.Skeleton, work?: WorkAction): T.BufferGeometry {
  let vertices = 0, indices = 0;
  for (const { geometry } of parts) {
    vertices += geometry.attributes.position.count;
    indices += geometry.index!.count;
  }
  const position = new Float32Array(vertices * 3);
  const color = new T.BufferAttribute(new Uint16Array(vertices * 3), 3, true);
  const joints = new Uint8Array(vertices * 4);
  const weights = new Float32Array(vertices * 4);
  const index = vertices < 65535 ? new Uint16Array(indices) : new Uint32Array(indices);
  const paint = new T.Color();
  let first = 0, offset = 0;
  for (const part of parts) {
    const { geometry, userData } = part;
    const a = geometry.attributes;
    if (work && work !== 'pick' && (userData.slot === 'GripL' || userData.slot === 'PropL')) {
      const transform = fitTool(part, appearance.body, skin, work);
      const p = new T.Vector3();
      for (let i = 0; i < a.position.count; i++)
        p.fromBufferAttribute(a.position, i).applyMatrix4(transform).toArray(position, (first + i) * 3);
    } else position.set(a.position.array, first * 3);
    joints.set(a.skinIndex.array, first * 4);
    weights.set(a.skinWeight.array, first * 4);
    const hair = ['Hair', 'UnderHat', 'Beard'].includes(userData.slot);
    const tone = hair ? appearance.hairTone : appearance.skinTone;
    const tint = tone.some((v) => v !== 1);
    for (let i = 0; i < a.position.count; i++) {
      paint.fromBufferAttribute(a.color, i);
      if (tint && (hair || a._skin?.getX(i))) {
        // Blender applies the multiplier in sRGB. The shader receives linear colors.
        paint.convertLinearToSRGB();
        paint.setRGB(Math.min(1, paint.r * tone[0]), Math.min(1, paint.g * tone[1]), Math.min(1, paint.b * tone[2]));
        paint.convertSRGBToLinear();
      }
      color.setXYZ(first + i, paint.r, paint.g, paint.b);
    }
    for (const i of geometry.index!.array) index[offset++] = first + i;
    first += a.position.count;
  }
  const geometry = new T.BufferGeometry();
  geometry.setIndex(new T.BufferAttribute(index, 1));
  geometry.setAttribute('position', new T.BufferAttribute(position, 3));
  geometry.setAttribute('color', color);
  geometry.setAttribute('skinIndex', new T.BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new T.BufferAttribute(weights, 4));
  geometry.computeBoundingSphere();
  return geometry;
}

function motion(source: T.AnimationClip, skeleton: T.Skeleton, grips: T.SkinnedMesh[]): Motion {
  const arms = new Map<string, T.Quaternion>();
  for (const bone of skeleton.bones) {
    const [, segment, side] = bone.name.split('_');
    if (!['UpperArm', 'Forearm', 'Hand'].includes(segment)) continue;
    const grip = grips.find((part) => part.userData.slot === 'Grip' + side);
    arms.set(bone.name, grip ? new T.Quaternion().fromArray(grip.userData[segment]) : bone.quaternion);
  }
  if (!grips.length) return { clip: source, arms };

  const tracks = source.tracks.map((track) => {
    const bone = track.name.split('.')[0];
    const [, segment, side] = bone.split('_');
    const pose = arms.get(bone);
    if (!pose || !grips.some((part) => part.userData.slot === 'Grip' + side)) return track;
    const fitted = track.clone();
    const q = new T.Quaternion(), swing = new T.Quaternion();
    for (let i = 0; i < track.values.length; i += 4) {
      // As in wardrobe.py, retain a small shoulder swing while carrying an item.
      q.copy(pose);
      if (segment === 'UpperArm') q.slerp(swing.fromArray(track.values, i), 0.12);
      q.toArray(fitted.values, i);
    }
    return fitted;
  });
  return { clip: new T.AnimationClip(source.name, source.duration, tracks), arms };
}

function play(skeleton: T.Skeleton, mixer: T.AnimationMixer, motion: Motion, time: number, weight: number) {
  for (const [name, rotation] of motion.arms) skeleton.getBoneByName(name)!.quaternion.copy(rotation);
  const walk = mixer.clipAction(motion.clip).setEffectiveWeight(weight).play();
  walk.time = time;
  mixer.update(0);
  return walk;
}

function fit(mesh: T.SkinnedMesh, outfit: Outfit): void {
  mesh.geometry = outfit.geometry;
  // Include swinging limbs in the picking and frustum bounds without reskinning all vertices each frame.
  mesh.boundingSphere = outfit.geometry.boundingSphere!.clone();
  mesh.boundingSphere.radius += 0.6;
}

/** One library per renderer. Only the rig and animation state belong to an individual. */
export class Wardrobe {
  private readonly parts = new Map<string, T.SkinnedMesh>();
  private readonly skins = new Map<Body, T.Skeleton>();
  private readonly clips: T.AnimationClip[];
  private readonly motions = new Map<string, Motion>();
  private readonly outfits = new Map<string, Outfit>();
  private readonly unused = new Set<Outfit>();
  private cacheHits = 0;
  private assemblies = 0;
  public readonly available: ReadonlySet<string>;

  constructor(gltf: GLTF) {
    this.clips = gltf.animations;
    gltf.scene.traverse((part) => {
      if (!(part instanceof T.SkinnedMesh)) return;
      const body: Body = part.userData.body;
      const skin = this.skins.get(body);
      if (skin && skin !== part.skeleton) throw new Error('Разные скелеты в библиотеке для ' + body);
      this.skins.set(body, part.skeleton);
      this.parts.set(part.name, part);
    });
    this.available = new Set(this.parts.keys());
  }

  public describe(resident: Resident, resource?: ResourceKind): Look {
    const { appearance, inventory } = resident;
    const work = !resource ? undefined : resource === 'food' ? 'pick' : resource === 'wood' ? 'chop' : 'mine';
    const { handL, handR, ...freeHands } = inventory.equipment;
    let keys = visibleParts(appearance, work ? freeHands : inventory.equipment);
    if (work && work !== 'pick') {
      const tool = itemCatalog[work === 'chop' ? 'axe' : 'pickaxe'].variants.M![0];
      keys = keys.filter(name => !['PalmL', 'GloveL', 'GripL'].includes(this.parts.get(name)!.userData.slot));
      keys.push(tool.mesh, tool.grip!);
    }
    const key = [appearance.body, appearance.skinTone, appearance.hairTone, ...keys].join('|') + (work ? '|' + work : '');
    const parts = keys.map((name) => this.parts.get(name)!);
    const grips = parts.filter((part) => part.userData.slot.startsWith('Grip'));
    const clip = appearance.body === 'M' ? 'TrousersWalk'
      : inventory.equipment.bottom?.definitionId === 'blueSkirt' ? 'SkirtWalk' : 'FemaleWalk';
    const poseKey = work ? appearance.body + work : [clip, ...grips.map((part) => part.name)].join('|');
    let walk = this.motions.get(poseKey);
    if (!walk) {
      const source = T.AnimationClip.findByName(this.clips, clip);
      if (!source) throw new Error('Не найдена анимация ' + clip);
      const skin = this.skins.get(appearance.body)!;
      walk = work ? { clip: workClip(appearance.body, skin, work), arms: new Map() } : motion(source, skin, grips);
      this.motions.set(poseKey, walk);
    }
    const bust = parts.filter((part) => portraitSlots.has(part.userData.slot)).map((part) => part.name);
    const portraitKey = [appearance.skinTone, appearance.hairTone, ...bust].join('|');
    return { key, portraitKey, parts: keys, appearance, motion: walk, work };
  }

  private acquire(look: Look): Outfit {
    const cached = this.outfits.get(look.key);
    if (cached) {
      this.cacheHits++;
      cached.users++;
      this.unused.delete(cached);
      return cached;
    }
    const parts = look.parts.map(name => this.parts.get(name)!);
    const geometry = combine(parts, look.appearance, this.skins.get(look.appearance.body)!, look.work);
    const outfit = { ...look, geometry, users: 1 };
    this.assemblies++;
    this.outfits.set(look.key, outfit);
    return outfit;
  }

  private skeleton(body: Body) {
    const source = this.skins.get(body)!;
    const root = source.bones.find((bone) => !(bone.parent instanceof T.Bone))!.clone();
    const bones = new Map<string, T.Bone>();
    root.traverse((child) => {
      if (child instanceof T.Bone) bones.set(child.name, child);
    });
    // Preserve the exact JOINTS_0 order of the library, independently of traversal order.
    const skeleton = new T.Skeleton(source.bones.map((bone) => bones.get(bone.name)!), source.boneInverses);
    const rig = new T.Group();
    rig.add(root);
    return { rig, skeleton };
  }

  // One standing pose followed by the 24 samples of a complete stride in rig space.
  public bake(look: Look): Float32Array {
    const { rig, skeleton } = this.skeleton(look.appearance.body);
    const mixer = new T.AnimationMixer(rig);
    const walk = play(skeleton, mixer, look.motion, 0, 0);
    const stride = skeleton.bones.length * 16;
    const poses = new Float32Array(25 * stride);
    for (let i = 0; i <= 24; i++) {
      walk.time = i ? (i - 1) * look.motion.clip.duration / 24 : 0;
      walk.setEffectiveWeight(i ? 1 : 0);
      mixer.update(0);
      rig.updateMatrixWorld(true);
      skeleton.update();
      poses.set(skeleton.boneMatrices!, i * stride);
    }
    mixer.stopAllAction();
    skeleton.dispose();
    return poses;
  }

  public create(resident: Resident, material: T.Material): DressedModel {
    return this.assemble(this.describe(resident), material);
  }

  public assemble(look: Look, material: T.Material): DressedModel {
    const { rig, skeleton } = this.skeleton(look.appearance.body);
    const outfit = this.acquire(look);
    const mesh = new T.SkinnedMesh(outfit.geometry, material);
    rig.add(mesh);
    mesh.bind(skeleton, new T.Matrix4());
    mesh.castShadow = mesh.receiveShadow = true;
    fit(mesh, outfit);
    const mixer = new T.AnimationMixer(rig);
    const walk = play(skeleton, mixer, outfit.motion, 0, 0);
    return { body: look.appearance.body, rig, mesh, mixer, walk, outfit };
  }

  public dress(model: DressedModel, look: Look): void {
    const next = this.acquire(look);
    const previous = model.outfit;
    this.release(previous);
    if (next === previous) return;
    fit(model.mesh, next);
    model.outfit = next;
    if (next.motion !== previous.motion) {
      const { time, weight } = model.walk;
      model.walk.stop();
      model.mixer.uncacheAction(model.walk.getClip());
      model.walk = play(model.mesh.skeleton, model.mixer, next.motion, time, weight);
      model.rig.updateMatrixWorld(true);
    }
  }

  private release(outfit: Outfit): void {
    if (--outfit.users > 0) return;
    this.unused.add(outfit);
    if (this.unused.size > 16) this.evict(this.unused.values().next().value!);
  }

  private evict(outfit: Outfit): void {
    this.unused.delete(outfit);
    this.outfits.delete(outfit.key);
    outfit.geometry.dispose();
  }

  public dispose(model: DressedModel): void {
    model.mixer.stopAllAction();
    model.mesh.skeleton.dispose();
    this.release(model.outfit);
  }

  public clearUnused(): void {
    for (const outfit of this.unused) this.evict(outfit);
  }

  public stats() {
    let activeBytes = 0, unusedBytes = 0;
    for (const { geometry, users } of this.outfits.values()) {
      let bytes = geometry.index!.array.byteLength;
      for (const attr of Object.values(geometry.attributes)) bytes += attr.array.byteLength;
      if (users) activeBytes += bytes;
      else unusedBytes += bytes;
    }
    return {
      active: this.outfits.size - this.unused.size, unused: this.unused.size,
      activeBytes, unusedBytes, cacheHits: this.cacheHits, assemblies: this.assemblies,
    };
  }
}
