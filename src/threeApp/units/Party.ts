import * as T from 'three';
import type { Wardrobe } from './Wardrobe.ts';
import { Residents, type ResidentSeed, type UnitId } from '../../core/Residents.ts';
import { startingResidents } from '../../core/StartingResidents.ts';
import type { ClickAction } from '../interaction/InputManager';
import type { PropHit } from '../interaction/PropPicking.ts';
import { Gathering, type WorkMap } from './Gathering.ts';
import { findPath, terrainHit } from '../terrain/Navigation.ts';
import type { HeightSampler, PointXZ, StartingParty } from '../terrain/TerrainTypes.ts';
import { roster, type UnitName } from './Roster.ts';
import { Unit, type UnitScene } from './Unit.ts';
export type { Unit } from './Unit.ts';

type PartyMap = WorkMap & { start: Pick<StartingParty, 'workers' | 'yaw'> };
type ObjectTarget = PropHit | 'hall' | number | null;
type Markers = Record<'selection' | 'destination', T.IUniform<T.Vector3>>;

export interface Spawn extends PointXZ {
  name: UnitName;
  seed: ResidentSeed;
  y: number;
  yaw: number;
}

/** Отряд принадлежит конкретной карте и освобождается вместе с ней. */
export class Party {
  public readonly root = new T.Group();
  public readonly residents: Residents;
  public readonly units: Unit[] = [];
  public readonly gathering: Gathering;
  public rejection: 'blocked' | 'empty' = 'blocked';
  private readonly byId = new Map<UnitId, Unit>();
  private readonly scene: UnitScene;
  private readonly env: PartyMap;
  private readonly at: HeightSampler;
  private readonly uniforms: Markers;
  private readonly feet = new T.Vector3();
  private readonly head = new T.Vector3();
  private current: Unit | null = null;
  public speedFactor?: (p: PointXZ) => number;
  public ground?: HeightSampler;
  public onCommand?: (unit: Unit) => void;
  public commandBuilding?: (unit: Unit, id: number) => boolean;

  constructor(env: PartyMap, at: HeightSampler, wardrobe: Wardrobe, paint: T.Material, uniforms: Markers, extra: Spawn[] = [], lazy = false) {
    this.env = env;
    this.at = at;
    this.scene = { wardrobe, paint, root: this.root, castShadow: true };
    this.uniforms = uniforms;
    this.residents = new Residents(wardrobe.available);
    this.gathering = new Gathering(env, at, this.residents, this.units);
    this.spawnInitialParty(extra, lazy);
    this.residents.onAppearanceChange = (resident) => {
      const unit = this.byId.get(resident.id)!;
      unit.change(wardrobe.describe(resident, unit.work));
    };
  }

  public spawnInitialParty(extra: Spawn[] = [], lazy = false): void {
    if (this.units.length) return;
    const { env } = this;
    const starters = env.start.workers.map(worker => ({
      ...worker, seed: startingResidents[roster[worker.name].resident],
      yaw: env.start.yaw + T.MathUtils.degToRad(roster[worker.name].facing),
    }));
    for (const spawn of [...starters, ...extra]) this.add(spawn, lazy);
  }

  private readonly portraits = new Map<string, string>();

  public add({ name, x, y, z, seed, yaw }: Spawn, lazy = false): Unit {
    const id = this.residents.create(seed);
    const look = this.scene.wardrobe.describe(this.residents.get(id)!);
    if (seed === startingResidents[roster[name].resident])
      this.portraits.set(seed.appearance.face, look.portraitKey);
    const unit = new Unit(this.scene, id, name, look, this.portraits.get(seed.appearance.face) ?? '');
    unit.position.set(x, y - 0.018, z);
    unit.yaw = yaw;
    if (!lazy) unit.detail();
    this.byId.set(id, unit);
    this.units.push(unit);
    return unit;
  }

  public select(unit: Unit): void {
    this.current = unit;
    this.mark();
  }

  public setShadows(enabled: boolean): void {
    this.scene.castShadow = enabled;
    for (const unit of this.units) if (unit.model) unit.model.mesh.castShadow = enabled;
  }

  public get selected(): Unit | null {
    return this.current;
  }

  private pick(caster: T.Raycaster, limit: number) {
    const { units, feet, head } = this;
    // Сначала дешёвая проверка заведомо большей сферы. Точный raycast
    // выполняем в текущей позе, включая предметы в руках, пока луч не перекрыт.
    const candidates: { unit: Unit; distance: number }[] = [];
    for (const unit of units) {
      head.copy(unit.position);
      head.y += 0.95;
      if (caster.ray.distanceSqToPoint(head) > 4) continue;
      const distance = caster.ray.origin.distanceTo(head);
      if (distance <= limit + 2) candidates.push({ unit, distance });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    let exact = null;
    for (const { unit, distance } of candidates) {
      if (distance > limit + 2) break;
      const temporary = !unit.model;
      const [hit] = caster.intersectObject(unit.mesh, false);
      if (temporary) unit.release();
      if (hit && hit.distance <= limit) {
        limit = hit.distance;
        exact = { unit, distance: limit };
      }
    }
    if (exact) return exact;
    // Keep the gaps between legs and small, distant figures easy to tap.
    let closest = null,
      best = Infinity;
    for (const unit of units) {
      feet.copy(unit.position);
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
    const p = this.selected?.position,
      goal = this.selected?.path.at(-1);
    this.uniforms.selection.value.set(p?.x ?? 0, p?.z ?? 0, p ? 1 : 0);
    this.uniforms.destination.value.set(goal?.x ?? 0, goal?.z ?? 0, goal ? 1 : 0);
  }

  public deselect(): void {
    this.current = null;
    this.mark();
  }

  public click(
    caster: T.Raycaster, action: ClickAction,
    pickObject?: (limit: number) => ObjectTarget, inspect?: (target: ObjectTarget) => void
  ): boolean {
    this.rejection = 'blocked';
    if (action === 'command' && !this.selected) return true;
    const hit = terrainHit(caster.ray, this.env, this.at);
    const { origin, direction } = caster.ray;
    const limit = hit?.distance ?? (direction.y < 0 ? -origin.y / direction.y : Infinity);
    const picked = action === 'command' ? null : this.pick(caster, limit + 0.02);
    const object = pickObject?.(Math.min(limit, picked?.distance ?? Infinity)) ?? null;
    if (this.selected && action !== 'select') {
      if (object) {
        if (typeof object === 'number') {
          const accepted = this.commandBuilding?.(this.selected, object) ?? false;
          this.mark();
          return accepted;
        }
        if (object !== 'hall' && !object.patch.remaining[object.kind][object.index]) {
          this.rejection = 'empty';
          return false;
        }
        const accepted = object === 'hall' ? this.gathering.deliver(this.selected) : this.gathering.assign(this.selected, object);
        if (accepted) this.onCommand?.(this.selected);
        this.mark();
        return accepted;
      }
      if (!picked) return this.moveTo(hit);
    }
    inspect?.(object);
    this.current = !object && picked && picked.unit !== this.selected ? picked.unit : null;
    this.mark();
    return true;
  }

  private moveTo(hit: PointXZ | null): boolean {
    const unit = this.selected;
    if (!unit) return true;
    if (!hit) return false;
    const others = this.units.filter((u) => u !== unit).map((u) => u.path.at(-1) ?? u.position);
    const path = findPath(this.env, unit.position, { x: hit.x, z: hit.z }, others);
    if (!path) return false;
    this.onCommand?.(unit);
    this.gathering.interrupt(unit);
    unit.path = path;
    this.mark();
    return true;
  }

  public update(dt: number, animate = true): boolean {
    let changed = false;
    for (const unit of this.units)
      if (unit.advance(dt, this.ground ?? this.at, animate, unit.path.length ? this.speedFactor?.(unit.position) : 1)) changed = true;
    if (this.gathering.update(dt)) changed = true;
    if (changed) this.mark();
    return changed;
  }

  public dispose(): void {
    this.residents.onAppearanceChange = undefined;
    for (const unit of this.units) unit.release();
    this.scene.wardrobe.clearUnused();
    this.scene.paint.dispose();
  }
}
