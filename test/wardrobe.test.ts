import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AnimationMixer, Box3, LoopOnce, SkinnedMesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { visibleParts } from '../src/core/Appearance.ts';
import { itemCatalog } from '../src/core/ItemCatalog.ts';
import { Residents } from '../src/core/Residents.ts';
import { startingResidents } from '../src/core/StartingResidents.ts';

const names = ['Boris', 'Daria', 'Prokhor', 'Yaroslav', 'Ratmir'] as const;
const regions = ['ArmL', 'ArmR', 'Feet', 'Legs', 'Neck', 'PalmL', 'PalmR', 'Torso'];

async function load(file: string) {
  const b = await readFile(new URL('../docs/units/' + file + '.glb', import.meta.url));
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
}

test('библиотека деталей совпадает с базами по костям и исходной позе', async () => {
  const { scene, animations } = await load('wardrobe');
  const bases = await load('base-walk');
  assert.deepEqual(scene.children.map((o) => o.name).sort(), ['PartsFemale', 'PartsMale']);
  assert.deepEqual(animations.map((c) => c.name).sort(), ['SkirtWalk', 'TrousersWalk']);
  for (const kind of ['Male', 'Female']) {
    const body = kind[0];
    const ref = bases.scene.getObjectByName('Body_' + kind);
    assert.ok(ref instanceof SkinnedMesh);
    const rig = scene.getObjectByName('Parts' + kind)!;
    const pieces = rig.children.filter((o) => o instanceof SkinnedMesh);
    const skeleton = pieces[0].skeleton;
    assert.equal(skeleton.bones.length, ref.skeleton.bones.length);
    for (const bone of skeleton.bones) {
      const expected = ref.skeleton.getBoneByName(bone.name);
      assert.ok(expected && bone.position.distanceTo(expected.position) < 0.00001, bone.name);
      assert.ok(bone.quaternion.angleTo(expected.quaternion) < 0.001, bone.name);
      if (expected.name === kind + '_Root') assert.equal(bone.parent, rig);
      else assert.equal(bone.parent?.name, expected.parent?.name);
    }
    const defaults = pieces.filter((o) => o.userData.base).map((o) => o.userData.slot);
    assert.deepEqual(defaults.sort(), regions);
    for (const piece of pieces) {
      const { name, userData, geometry } = piece;
      assert.equal(userData.body, body, name);
      assert.equal(userData.slot, name.split('_')[1]);
      assert.equal(piece.skeleton, skeleton, name);
      const { position, color, skinIndex, skinWeight } = geometry.attributes;
      assert.ok(position.count > 0 && geometry.index && geometry.index.count > 0, name);
      for (const attr of [color, skinIndex, skinWeight]) assert.equal(attr.count, position.count, name);
      for (const zone of userData.covers?.split(' ') ?? []) assert.ok(regions.includes(zone), name);
      if (userData.slot === 'Hair') assert.ok(scene.getObjectByName(name.replace('_Hair_', '_UnderHat_')));
      if (userData.slot.startsWith('Grip')) {
        const joint = kind + '_Hand_' + userData.slot.at(-1);
        assert.equal(userData.covers, 'Palm' + userData.slot.at(-1));
        for (let i = 0; i < skinIndex.count; i++) {
          assert.equal(skeleton.bones[skinIndex.getX(i)].name, joint);
          assert.equal(skinWeight.getX(i), 1);
        }
      }
    }
    for (const slot of ['Top', 'Bottom', 'Shoes', 'Belt', 'Collar']) {
      assert.ok(rig.getObjectByName(body + '_' + slot + '_Boris'));
    }
  }
});

test('варианты предметов, закрытые участки и позы кистей совпадают с библиотекой Blender', async () => {
  const { scene } = await load('wardrobe');
  const used = new Set<string>();
  for (const [id, definition] of Object.entries(itemCatalog)) {
    assert.ok(definition.name.trim() && definition.icon.trim(), id);
    for (const [body, parts] of Object.entries(definition.variants)) {
      assert.ok(parts.length > 0, id);
      assert.equal(new Set(parts.map((part) => part.slot)).size, parts.length, id);
      for (const { mesh, grip, covers } of parts) {
        const piece = scene.getObjectByName(mesh);
        assert.ok(piece instanceof SkinnedMesh && piece.userData.body === body, mesh);
        used.add(mesh);
        const data = piece.userData;
        const expected = data.grip && `${body}_Grip${data.slot.at(-1)}_${data.grip}`;
        assert.equal(grip, expected, mesh);
        const hidden = data.covers?.split(' ') ?? [];
        if (grip) {
          const hand = scene.getObjectByName(grip);
          assert.ok(hand instanceof SkinnedMesh && hand.userData.body === body, grip);
          used.add(grip);
          hidden.push(...hand.userData.covers.split(' '));
        }
        assert.deepEqual([...covers].sort(), hidden.sort(), mesh);
      }
    }
  }
  scene.traverse((part) => {
    if (!(part instanceof SkinnedMesh) || part.userData.base) return;
    if (['Face', 'Hair', 'UnderHat', 'Beard'].includes(part.userData.slot)) return;
    assert.ok(used.has(part.name), part.name);
  });
});

test('каждый стартовый комплект собирается в один меш с нужными частями тела', async () => {
  const { scene: wardrobe } = await load('wardrobe');
  const { scene, animations } = await load('outfits');
  assert.equal(scene.children.length, names.length);
  assert.equal(animations.length, names.length);
  const materials = new Set();
  const residents = new Residents();
  for (const name of names) {
    const rig = scene.getObjectByName(name + 'Rig')!;
    const mesh = rig.getObjectByName(name);
    assert.ok(mesh instanceof SkinnedMesh && mesh.geometry.index);
    assert.equal(rig.children.filter((o) => o instanceof SkinnedMesh).length, 1);
    materials.add(mesh.material);
    const body = name === 'Daria' ? 'F' : 'M';
    const resident = residents.get(residents.create(startingResidents[name]))!;
    const { appearance, inventory } = resident;
    assert.deepEqual(visibleParts(appearance, inventory.equipment), rig.userData.parts.split(' ').sort(), name);
    const face = wardrobe.getObjectByName(body + '_Face_' + name)!;
    assert.deepEqual(appearance.skinTone, face.userData.skinTone ?? [1, 1, 1], name);
    const slots = new Map<string, string>();
    const hidden = new Set<string>();
    let count = 0;
    for (const key of rig.userData.parts.split(' ')) {
      const piece = wardrobe.getObjectByName(key);
      assert.ok(piece instanceof SkinnedMesh && piece.geometry.index, key);
      const { slot, covers } = piece.userData;
      assert.equal(piece.userData.body, body, key);
      assert.ok(!slots.has(slot), key);
      slots.set(slot, key);
      for (const zone of covers?.split(' ') ?? []) hidden.add(zone);
      count += piece.geometry.index.count;
    }
    assert.equal(mesh.geometry.index.count, count);
    for (const slot of ['Face', 'Top', 'Bottom', 'Shoes', 'Belt']) {
      assert.equal(slots.get(slot), body + '_' + slot + '_' + name);
    }
    for (const zone of regions) assert.equal(slots.has(zone), !hidden.has(zone), name + ' ' + zone);
    assert.equal(slots.has('Hair'), !slots.has('Hat'));
    assert.equal(slots.has('UnderHat'), slots.has('Hat'));
    for (const side of ['L', 'R']) {
      const prop = slots.get('Prop' + side);
      if (prop) {
        const grip = wardrobe.getObjectByName(prop)!.userData.grip;
        assert.equal(slots.get('Grip' + side), body + '_Grip' + side + '_' + grip);
      }
    }
    const portrait = await readFile(new URL(`../docs/units/outfit-portraits/${name}.webp`, import.meta.url));
    assert.equal(portrait.toString('ascii', 8, 12), 'WEBP');

    const clip = animations.find((a) => a.name === name + 'Walk');
    assert.ok(clip && clip.duration === 1 && clip.tracks.length > 0);
    const mixer = new AnimationMixer(rig);
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
    action.clampWhenFinished = true;
    const bounds = new Box3();
    const foot = mesh.skeleton.getBoneByName(name + '_Foot_R')!;
    const steps: Vector3[] = [];
    for (let frame = 0; frame <= 24; frame++) {
      mixer.setTime(frame / 24);
      scene.updateMatrixWorld(true);
      steps.push(foot.getWorldPosition(new Vector3()));
      assert.ok(Math.abs(bounds.setFromObject(mesh, true).min.y) < 0.002, `${name} ${frame}`);
    }
    assert.ok(Math.abs(steps[0].z - steps[12].z) > 0.45, name);
    assert.ok(steps[0].distanceTo(steps[24]) < 0.0001, name);
  }
  assert.equal(materials.size, 1);
});
