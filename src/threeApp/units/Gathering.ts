import type { Resident, Residents, UnitId } from '../../core/Residents.ts';
import { ResourceManager, type ResourceKind } from '../../core/ResourceManager.ts';
import { sameProp, type PropHit } from '../interaction/PropPicking.ts';
import { clearDeposit, pathsFrom } from '../terrain/Navigation.ts';
import { isTree, obstacleRadius, sourceResource } from '../terrain/Resources.ts';
import { TILE } from '../terrain/Terrain.ts';
import { PROP_KINDS, type Environment, type HeightSampler, type PointXZ } from '../terrain/TerrainTypes.ts';
import { hallPoint } from '../terrain/TownHall.ts';
import type { Unit } from './Unit.ts';

export type WorkMap = Pick<Environment, 'free' | 'size' | 'step' | 'hall' | 'patches'>;
type Route = ReturnType<typeof pathsFrom>;
type Cargo = { kind: ResourceKind; amount: number };
type Job = {
  unit: Unit;
  target: PropHit;
  stage: 'approach' | 'working';
  progress: number;
  rate: number;
} | {
  unit: Unit;
  stage: 'delivery';
  target?: PropHit;
};

export interface WorkInfo {
  stage?: Job['stage'] | 'unreachable' | 'finished';
  resource?: ResourceKind;
  amount: number;
  capacity: number;
  specialist: boolean;
}

export function cargoLimit({ stats }: Pick<Resident, 'stats'>): number {
  return 6 + stats.strength;
}

/** Единиц за игровую секунду. Профессия ускоряет только саму добычу. */
export function gatheringRate(resident: Pick<Resident, 'profession' | 'stats'>, kind: ResourceKind): number {
  const skill = kind === 'food' ? resident.stats.agility : resident.stats.strength;
  return .8 * (1 + .04 * (skill - 5)) * (specializes(resident.profession, kind) ? 1.5 : 1);
}

export function specializes(profession: Resident['profession'], kind: ResourceKind): boolean {
  return profession === (kind === 'food' ? 'farmer' : kind === 'wood' ? 'woodcutter' : 'miner');
}

function center({ patch, kind, index }: PropHit): PointXZ {
  return { x: patch[kind][index * 6], z: patch[kind][index * 6 + 2] };
}

function remaining({ patch, kind, index }: PropHit): number {
  return patch.remaining[kind][index];
}

export function approach(unit: Unit, target: PropHit, route: Route) {
  const { patch, kind, index } = target;
  const { x, z } = center(target);
  // Длина замаха топора почти не зависит от высоты дерева.
  const radius = isTree(kind) ? (unit.body === 'F' ? 1.07 : 1.16) : obstacleRadius(kind, patch[kind][index * 6 + 3]);
  const from = unit.position;
  const angle = Math.atan2(from.z - z, from.x - x);
  // Сначала ближняя сторона, затем попеременно слева и справа.
  for (const distance of [radius + .04, radius + .37]) {
    for (let i = 0; i < 32; i++) {
      const a = angle + (i % 2 ? i + 1 : -i) * Math.PI / 32;
      const path = route({ x: x + distance * Math.cos(a), z: z + distance * Math.sin(a) });
      if (path) return path;
    }
  }
  return null;
}

function nearby(env: WorkMap, target: PropHit): PropHit[] {
  const { x, z } = center(target), span = TILE * env.step;
  const radius = 18, resource = sourceResource[target.kind];
  const options: (PropHit & { distance: number })[] = [];
  for (const patch of env.patches) {
    if (patch.x > x + radius || patch.x + span < x - radius ||
        patch.z > z + radius || patch.z + span < z - radius) continue;
    for (const kind of PROP_KINDS) {
      if (sourceResource[kind] !== resource) continue;
      const items = patch[kind];
      for (let i = 0; i < items.length; i += 6) {
        if (!patch.remaining[kind][i / 6]) continue;
        const distance = Math.hypot(items[i] - x, items[i + 2] - z);
        if (distance <= radius) options.push({ patch, kind, index: i / 6, distance });
      }
    }
  }
  return options.sort((a, b) => a.distance - b.distance);
}

export interface WorkSave {
  cargo?: Cargo;
  stopped?: 'finished' | 'unreachable';
  stage?: Job['stage'];
  progress?: number;
  target?: { patch: number; kind: PropHit['kind']; index: number };
}

/** Поручения и груз живут на карте независимо от выделения, рюкзака и модели. */
export class Gathering {
  public readonly stock = new ResourceManager();
  public onDepleted?: (target: PropHit) => void;
  public stores?: () => { entrance: PointXZ; yaw: number }[];
  public autoTarget?: (unit: Unit, target: PropHit) => boolean;
  public endTrip?: (unit: Unit) => boolean;
  public productivity?: (unit: Unit) => number;
  private readonly jobs = new Map<UnitId, Job>();
  private readonly cargo = new Map<UnitId, Cargo>();
  private readonly stopped = new Map<UnitId, 'unreachable' | 'finished'>();
  private readonly env: WorkMap;
  private readonly at: HeightSampler;
  private readonly residents: Residents;
  private readonly units: Unit[];

  constructor(env: WorkMap, at: HeightSampler, residents: Residents, units: Unit[]) {
    this.env = env;
    this.at = at;
    this.residents = residents;
    this.units = units;
  }

  public save(id: UnitId): WorkSave {
    const job = this.jobs.get(id), target = job?.target;
    return {
      cargo: this.cargo.get(id), stopped: this.stopped.get(id), stage: job?.stage,
      progress: job?.stage === 'working' ? job.progress : undefined,
      target: target && { ...target, patch: this.env.patches.indexOf(target.patch) },
    };
  }

  public restore(unit: Unit, data: WorkSave): void {
    const { cargo, stopped, target, stage, progress } = data;
    if (cargo) this.cargo.set(unit.id, cargo);
    if (stopped) this.stopped.set(unit.id, stopped);
    const source = target && { ...target, patch: this.env.patches[target.patch] };
    if (source && source.patch.remaining[source.kind][source.index] === undefined) throw new Error('Источник отсутствует');
    if (stage === 'delivery' && cargo) this.jobs.set(unit.id, { unit, target: source, stage });
    else if (stage && stage !== 'delivery' && source) {
      const resident = this.residents.get(unit.id)!;
      const resource = sourceResource[source.kind];
      this.jobs.set(unit.id, { unit, target: source, stage, progress: progress ?? 0, rate: gatheringRate(resident, resource) });
      if (stage === 'working') unit.setWork(resident, resource);
    }
  }

  public busy(id: UnitId): boolean { return this.jobs.has(id); }
  public loaded(id: UnitId): boolean { return this.cargo.has(id); }
  public stoppedWork(id: UnitId): boolean { return this.stopped.has(id); }

  public claimed(hit: PropHit) {
    for (const job of this.jobs.values())
      if (job.stage !== 'delivery' && sameProp(job.target, hit)) return true;
    return false;
  }

  // Для планирования следующего рейса учитываем и груз, и то, что ещё
  // поместится у идущих к источнику. Ручные приказы могут делить одну залежь.
  public incoming(kind: ResourceKind) {
    let amount = 0;
    const pickups: { target: PropHit; space: number }[] = [];
    for (const job of this.jobs.values()) {
      const { id } = job.unit;
      const load = this.cargo.get(id);
      if (load?.kind === kind) amount += load.amount;
      if (job.stage === 'delivery' || sourceResource[job.target.kind] !== kind) continue;
      const space = cargoLimit(this.residents.get(id)!) - (load?.amount ?? 0);
      const pickup = pickups.find(p => sameProp(p.target, job.target));
      if (pickup) pickup.space += space;
      else pickups.push({ target: job.target, space });
    }
    for (const { target, space } of pickups) amount += Math.min(remaining(target), space);
    return amount;
  }

  public info(id: UnitId): WorkInfo {
    const job = this.jobs.get(id), load = this.cargo.get(id);
    const resident = this.residents.get(id)!;
    const resource = load?.kind ?? (job?.target && sourceResource[job.target.kind]);
    return {
      stage: job?.stage ?? this.stopped.get(id),
      resource,
      amount: load?.amount ?? 0,
      capacity: cargoLimit(resident),
      specialist: !!resource && specializes(resident.profession, resource),
    };
  }

  private route(unit: Unit) {
    const occupied = this.units.filter(other => other !== unit).map(other => other.path.at(-1) ?? other.position);
    const detour = pathsFrom(this.env, unit.position, occupied);
    const terrain = occupied.length ? pathsFrom(this.env, unit.position, []) : undefined;
    // У каждого своё место. Чужой будущий пункт назначения не закрывает
    // единственный проход к соседней точке на узкой тропе или у крыльца.
    return (to: PointXZ) => {
      if (occupied.some(p => Math.hypot(p.x - to.x, p.z - to.z) < .7)) return null;
      return detour(to) ?? terrain?.(to) ?? null;
    };
  }

  public interrupt(unit: Unit): void {
    this.jobs.delete(unit.id);
    this.stopped.delete(unit.id);
    if (unit.work) unit.setWork(this.residents.get(unit.id)!);
  }

  public assign(unit: Unit, target: PropHit): boolean {
    if (!this.env.hall || !remaining(target)) return false;
    if (sameProp(this.jobs.get(unit.id)?.target, target)) return true;
    const path = approach(unit, target, this.route(unit));
    if (!path) return false;
    const load = this.cargo.get(unit.id);
    if (load && (load.kind !== sourceResource[target.kind] || load.amount >= cargoLimit(this.residents.get(unit.id)!)))
      return this.deliver(unit, target);
    this.begin(unit, target, path);
    return true;
  }

  private begin(unit: Unit, target: PropHit, path: PointXZ[]): void {
    this.interrupt(unit);
    unit.path = path;
    const rate = gatheringRate(this.residents.get(unit.id)!, sourceResource[target.kind]);
    this.jobs.set(unit.id, { unit, target, stage: 'approach', progress: 0, rate });
  }

  public storePath(unit: Unit, includeWarehouses = false) {
    const { hall } = this.env;
    if (!hall) return;
    const route = this.route(unit);
    // При ручной разгрузке и улучшении нужен свободный подход именно к центру.
    let best: PointXZ[] | undefined, shortest = Infinity;
    for (const store of [hall, ...(includeWarehouses ? this.stores?.() ?? [] : [])]) {
      slots: for (const row of [0, .85]) {
        for (const side of [0, -.85, .85, -1.7, 1.7]) {
          const path = route(hallPoint({ ...store.entrance, yaw: store.yaw }, side, row));
          if (!path) continue;
          let distance = 0, previous: PointXZ = unit.position;
          for (const p of path) {
            distance += Math.hypot(p.x - previous.x, p.z - previous.z);
            previous = p;
          }
          if (distance < shortest) { best = path; shortest = distance; }
          break slots;
        }
      }
    }
    return best;
  }

  public deliver(unit: Unit, target?: PropHit): boolean {
    return this.goToStore(unit, !!target, target);
  }

  /** Для автопилота берём ближайший пункт и завершаем рейс после сдачи груза. */
  public unload(unit: Unit): boolean {
    return this.loaded(unit.id) && this.goToStore(unit, true);
  }

  private goToStore(unit: Unit, includeWarehouses: boolean, target?: PropHit): boolean {
    const best = this.storePath(unit, includeWarehouses);
    if (!best) return false;
    this.interrupt(unit);
    unit.path = best;
    if (this.cargo.has(unit.id)) this.jobs.set(unit.id, { unit, stage: 'delivery', target });
    return true;
  }

  private resume(unit: Unit, target: PropHit): void {
    if (this.endTrip?.(unit)) return;
    const route = this.route(unit);
    const options = remaining(target) ? [target] : nearby(this.env, target);
    for (const next of options) {
      if (this.autoTarget && !this.autoTarget(unit, next)) continue;
      const path = approach(unit, next, route);
      if (path) return this.begin(unit, next, path);
    }
    this.stopped.set(unit.id, options.length ? 'unreachable' : 'finished');
  }

  private returnLoad(unit: Unit, target: PropHit): void {
    this.interrupt(unit);
    unit.path = [];
    if (!this.cargo.has(unit.id)) this.resume(unit, target);
    else if (!this.deliver(unit, target)) this.stopped.set(unit.id, 'unreachable');
  }

  private step(job: Job, dt: number): void {
    const { unit } = job, { id } = unit;
    if (job.stage === 'delivery') {
      if (unit.path.length) return;
      const { kind, amount } = this.cargo.get(id)!;
      this.cargo.delete(id);
      this.stock.set(kind, this.stock.get(kind) + amount);
      this.jobs.delete(id);
      if (job.target) this.resume(unit, job.target);
      return;
    }

    const { target } = job;
    if (!remaining(target)) return this.returnLoad(unit, target);
    if (unit.path.length) return;
    const resident = this.residents.get(id)!;
    const kind = sourceResource[target.kind];
    if (job.stage === 'approach') {
      const { x, z } = center(target);
      unit.yaw = Math.atan2(x - unit.position.x, z - unit.position.z);
      unit.setWork(resident, kind);
      job.stage = 'working';
      return;
    }

    job.progress += job.rate * dt * (this.productivity?.(unit) ?? 1);
    if (job.progress >= 1) {
      const load = this.cargo.get(id) ?? { kind, amount: 0 };
      const count = Math.min(Math.floor(job.progress), remaining(target), cargoLimit(resident) - load.amount);
      target.patch.remaining[target.kind][target.index] -= count;
      load.amount += count;
      this.cargo.set(id, load);
      job.progress -= count;
      if (!remaining(target)) {
        clearDeposit(this.env, this.at, target.patch, target.kind, target.index);
        this.onDepleted?.(target);
      }
      if (!remaining(target) || load.amount === cargoLimit(resident)) return this.returnLoad(unit, target);
    }
    unit.workPhase = job.progress;
  }

  public update(dt: number): boolean {
    if (!this.jobs.size) return false;
    // Новое поручение после разгрузки начнёт выполняться со следующего шага.
    for (const job of [...this.jobs.values()]) this.step(job, dt);
    return true;
  }
}
