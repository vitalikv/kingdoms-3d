import * as T from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { Residents, type UnitId } from '../../core/Residents.ts';
import { startingResidents } from '../../core/StartingResidents.ts';
import type { ClickAction } from '../interaction/InputManager';
import { findPath, terrainHit } from '../terrain/Navigation.ts';
import type { HeightSampler, NavigationGrid, PointXZ, StartingParty } from '../terrain/TerrainTypes.ts';
import { roster, type UnitName } from './Roster.ts';

const speed = 1.65,
  stride = 1.26;

type PartyMap = NavigationGrid & { step: number; start: Pick<StartingParty, 'workers' | 'yaw'> };
type Markers = Record<'selection' | 'destination', T.IUniform<T.Vector3>>;

export interface Unit {
  readonly id: UnitId;
  name: UnitName;
  mesh: T.SkinnedMesh;
  rig: T.Object3D;
  mixer: T.AnimationMixer;
  walk: T.AnimationAction;
  restYaw: number;
  weight: number;
  path: PointXZ[];
}

function advance(unit: Unit, dt: number, at: HeightSampler): boolean {
  const { rig, path, walk, mixer } = unit;
  const p = rig.position;
  if (!path.length && !unit.weight) return false;
  let step = 0;
  if (path.length) {
    const dx = path[0].x - p.x,
      dz = path[0].z - p.z;
    const length = Math.hypot(dx, dz);
    const angle = Math.atan2(dx, dz) - unit.restYaw - rig.rotation.y;
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
    rig.rotation.y += T.MathUtils.clamp(turn, -dt * 10, dt * 10);
    step = Math.min(length, speed * dt * Math.max(0, Math.cos(turn)));
    if (step >= length) {
      p.x = path[0].x;
      p.z = path[0].z;
      path.shift();
    } else {
      p.x += (dx * step) / length;
      p.z += (dz * step) / length;
    }
    p.y = at(p.x, p.z) - 0.018;
  }
  // Fade back to the original standing pose. Phase follows distance, not fps.
  unit.weight = T.MathUtils.clamp(unit.weight + (step > 0 ? 1 : -1) * dt * 7, 0, 1);
  walk.setEffectiveWeight(unit.weight);
  mixer.update(step / stride);
  return true;
}

/** Отряд принадлежит конкретной карте и освобождается вместе с ней. */
export class Party {
  public readonly root = new T.Group();
  public readonly residents = new Residents();
  public readonly units: Unit[];
  private readonly env: PartyMap;
  private readonly at: HeightSampler;
  private readonly paint: T.Material;
  private readonly uniforms: Markers;
  private readonly feet = new T.Vector3();
  private readonly head = new T.Vector3();
  private current: Unit | null = null;

  constructor(env: PartyMap, at: HeightSampler, models: GLTF, paint: T.Material, uniforms: Markers) {
    this.env = env;
    this.at = at;
    this.paint = paint;
    this.uniforms = uniforms;
    this.units = env.start.workers.map(({ name, x, y, z }) => {
      const template = models.scene.getObjectByName(name + 'Rig');
      if (!template) throw new Error('Не найден скелет ' + name);
      // У жителей с одной моделью общая геометрия, но разные скелеты и фазы шага.
      const rig = clone(template);
      const mesh = rig.getObjectByName(name);
      if (!(mesh instanceof T.SkinnedMesh)) throw new Error('Не найдена модель ' + name);
      this.root.add(rig);
      rig.position.set(x, y - 0.018, z);
      rig.rotation.y = env.start.yaw;
      mesh.material = paint;
      mesh.castShadow = mesh.receiveShadow = true;
      const mixer = new T.AnimationMixer(rig);
      const clip = T.AnimationClip.findByName(models.animations, name + 'Walk');
      if (!clip) throw new Error('Не найдена анимация ' + name + 'Walk');
      const walk = mixer.clipAction(clip).setEffectiveWeight(0).play();
      return {
        id: this.residents.create(startingResidents[roster[name].resident]),
        name,
        mesh,
        rig,
        mixer,
        walk,
        restYaw: T.MathUtils.degToRad(roster[name].facing),
        weight: 0,
        path: [],
      };
    });
  }

  public get selected(): Unit | null {
    return this.current;
  }

  private pick(caster: T.Raycaster, limit: number) {
    const { units, feet, head } = this;
    const [hit] = caster.intersectObjects(
      units.map((u) => u.mesh),
      false
    );
    if (hit && hit.distance <= limit) {
      return { unit: units.find((u) => u.mesh === hit.object)!, distance: hit.distance };
    }
    // Keep the gaps between legs and small, distant figures easy to tap.
    let closest = null,
      best = Infinity;
    for (const unit of units) {
      feet.copy(unit.rig.position);
      feet.y += 0.16;
      head.copy(feet);
      head.y += 1.38;
      const distance = caster.ray.origin.distanceTo(feet);
      const miss = caster.ray.distanceSqToSegment(feet, head);
      if (distance <= limit + 0.15 && miss < best && miss < Math.max(0.19, distance * 0.006) ** 2) {
        closest = { unit, distance };
        best = miss;
      }
    }
    return closest;
  }

  private mark(): void {
    const p = this.selected?.rig.position,
      goal = this.selected?.path.at(-1);
    this.uniforms.selection.value.set(p?.x ?? 0, p?.z ?? 0, p ? 1 : 0);
    this.uniforms.destination.value.set(goal?.x ?? 0, goal?.z ?? 0, goal ? 1 : 0);
  }

  public deselect(): void {
    this.current = null;
    this.mark();
  }

  public click(caster: T.Raycaster, action: ClickAction, inspect?: (limit: number) => boolean): boolean {
    const hit = terrainHit(caster.ray, this.env, this.at);
    if (action === 'command') return this.moveTo(hit);

    const { origin, direction } = caster.ray;
    const limit = hit?.distance ?? (direction.y < 0 ? -origin.y / direction.y : Infinity);
    const picked = this.pick(caster, limit + 0.02);
    if (inspect?.(Math.min(limit, picked?.distance ?? Infinity))) {
      this.current = null;
    } else if (!picked && action === 'tap') {
      return this.moveTo(hit);
    } else {
      this.current = picked && picked.unit !== this.selected ? picked.unit : null;
    }
    this.mark();
    return true;
  }

  private moveTo(hit: PointXZ | null): boolean {
    const unit = this.selected;
    if (!unit) return true;
    if (!hit) return false;
    const others = this.units.filter((u) => u !== unit).map((u) => u.path.at(-1) ?? u.rig.position);
    const path = findPath(this.env, unit.rig.position, { x: hit.x, z: hit.z }, others);
    if (!path) return false;
    unit.path = path;
    this.mark();
    return true;
  }

  public update(dt: number): boolean {
    let changed = false;
    for (const unit of this.units) if (advance(unit, dt, this.at)) changed = true;
    if (changed) this.mark();
    return changed;
  }

  public dispose(): void {
    for (const { mesh, mixer } of this.units) {
      mixer.stopAllAction();
      mesh.skeleton.dispose();
    }
    this.paint.dispose();
  }
}
