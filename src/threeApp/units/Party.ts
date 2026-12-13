import * as T from 'three';
import type { DressedModel, Wardrobe } from './Wardrobe.ts';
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

export interface Unit extends DressedModel {
  readonly id: UnitId;
  readonly initialPortrait: string;
  name: UnitName;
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
    const angle = Math.atan2(dx, dz) - rig.rotation.y;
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
  public readonly residents: Residents;
  public readonly units: Unit[];
  private readonly wardrobe: Wardrobe;
  private readonly env: PartyMap;
  private readonly at: HeightSampler;
  private readonly paint: T.Material;
  private readonly uniforms: Markers;
  private readonly feet = new T.Vector3();
  private readonly head = new T.Vector3();
  private current: Unit | null = null;

  constructor(env: PartyMap, at: HeightSampler, wardrobe: Wardrobe, paint: T.Material, uniforms: Markers) {
    this.env = env;
    this.at = at;
    this.paint = paint;
    this.uniforms = uniforms;
    this.wardrobe = wardrobe;
    this.residents = new Residents(wardrobe.available);
    const byId = new Map<UnitId, Unit>();
    this.units = env.start.workers.map(({ name, x, y, z }) => {
      const id = this.residents.create(startingResidents[roster[name].resident]);
      const model = wardrobe.create(this.residents.get(id)!, paint);
      model.rig.position.set(x, y - 0.018, z);
      model.rig.rotation.y = env.start.yaw + T.MathUtils.degToRad(roster[name].facing);
      this.root.add(model.rig);
      const unit: Unit = { id, name, ...model, initialPortrait: model.outfit.portraitKey, weight: 0, path: [] };
      byId.set(id, unit);
      return unit;
    });
    this.residents.onAppearanceChange = (resident) => wardrobe.dress(byId.get(resident.id)!, resident);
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
    this.residents.onAppearanceChange = undefined;
    for (const unit of this.units) this.wardrobe.dispose(unit);
    this.wardrobe.clearUnused();
    this.paint.dispose();
  }
}
