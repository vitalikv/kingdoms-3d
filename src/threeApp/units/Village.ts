import { builders, centerLevels, goods, hallPlan, inviteCost, mealInterval, plans, recipes, trades,
  type Cost, type Goods, type Profession } from '../../core/Buildings.ts';
import { resourceKinds, type ResourceKind } from '../../core/ResourceManager.ts';
import type { UnitId } from '../../core/Residents.ts';
import { startingResidents } from '../../core/StartingResidents.ts';
import { beardStyles, hairStyles, type Appearance } from '../../core/Appearance.ts';
import type { PropHit } from '../interaction/PropPicking.ts';
import { cell, deckHeight, inside, markBuilding, transport, type Building, type Site, type Terrain } from '../terrain/Construction.ts';
import { findPath, pathsFrom } from '../terrain/Navigation.ts';
import { sourceResource } from '../terrain/Resources.ts';
import { TILE } from '../terrain/Terrain.ts';
import { PROP_KINDS, type HeightSampler, type PointXZ } from '../terrain/TerrainTypes.ts';
import { hallPoint } from '../terrain/TownHall.ts';
import type { Party, Unit } from './Party.ts';
import { approach } from './Gathering.ts';
import { roster } from './Roster.ts';
import { SettlementAI } from '../ai/SettlementAI.ts';
import { byYield } from '../ai/Supply.ts';

const recruits = { woodcutter: 'Woodcutter', farmer: 'Farmer', miner: 'Miner' } as const;
const names = {
  M: ['Мирон', 'Иван', 'Степан', 'Фёдор', 'Лука', 'Тихон', 'Макар', 'Тимофей', 'Василий', 'Глеб'],
  F: ['Алёна', 'Вера', 'Ирина', 'Софья', 'Анна', 'Варвара', 'Мария', 'Ольга', 'Ия', 'Елена'],
};
const distance = (a: PointXZ, b: PointXZ) => Math.hypot(a.x - b.x, a.z - b.z);
const stockKeys = [...resourceKinds, ...Object.keys(goods) as (keyof Goods)[]];
export function recipeFor(site: Site) {
  return Object.hasOwn(recipes, site.kind) ? recipes[site.kind as keyof typeof recipes] : undefined;
}
export function station(site: Site) {
  return site.kind === 'lodge' || site.kind === 'quarry';
}

interface Upgrade {
  id: 0;
  progress: number;
  paused: boolean;
}

export interface CenterState {
  level: number;
  upgrade?: Upgrade;
}

type Job = Building | Upgrade;

export class Village {
  public readonly env: Terrain;
  public readonly ai = new SettlementAI();
  public readonly party: Party;
  public readonly at: HeightSampler;
  public readonly buildings: Building[] = [];
  public readonly products: Goods = { boards: 0, bricks: 0, tools: 0 };
  public readonly center: CenterState = { level: 0 };
  public readonly jobs = new Map<Unit, Job>();
  public readonly stopped = new Set<Unit>();
  public mealTime = 0;
  public hungry = false;
  private dispatchTime = 0;
  private idleIndex = -1;

  constructor(env: Terrain, at: HeightSampler, party: Party) {
    this.env = env;
    this.at = at;
    this.party = party;
    party.onCommand = unit => this.release(unit);
    party.commandBuilding = (unit, id) => {
      const building = this.buildings.find(b => b.id === id);
      if (!building) return false;
      if (building.progress < 1) return !this.resume(building, unit);
      const path = findPath(env, unit.position, building.site.entrance);
      if (!path) return false;
      this.release(unit);
      party.gathering.interrupt(unit);
      unit.path = path;
      return true;
    };
    party.speedFactor = p => this.buildings.some(b =>
      b.site.kind === 'road' && b.progress === 1 && inside(b.site, p)) ? 1.6 : 1;
    party.ground = (x, z) => {
      const bridge = this.buildings.find(b => b.site.kind === 'bridge' && b.progress === 1 && inside(b.site, { x, z }, .25));
      return bridge ? deckHeight(bridge.site, { x, z }, at) : at(x, z);
    };
    party.gathering.stores = () => this.buildings.filter(b => b.progress === 1 && b.site.kind === 'warehouse').map(b => b.site);
    party.gathering.endTrip = u => this.ai.endTrip(u, this.jobs.has(u));
    party.gathering.autoTarget = (unit, hit) => {
      const b = this.jobs.get(unit);
      if (!b || !('site' in b) || !station(b.site)) return true;
      const data = hit.patch[hit.kind], i = hit.index * 6;
      return distance(b.site, { x: data[i], z: data[i + 2] }) <= 40;
    };
    party.gathering.productivity = unit => this.productivity * (this.jobs.has(unit) ? 1.25 : 1);
  }

  public get units() { return this.party.units; }
  public get stock() { return this.party.gathering.stock; }
  public get centerPlan() { return centerLevels[this.center.level]; }
  public get nextLevel() { return centerLevels.at(this.center.level + 1); }
  public get capacity() {
    return this.buildings.reduce((n, b) => n + (b.progress === 1 ? plans[b.site.kind].places : 0), this.centerPlan.places);
  }

  public populationState() {
    const workingFields = this.buildings.filter(b => b.site.kind === 'field' && b.progress === 1 &&
      b.enabled && this.hasFarm(b) && this.worker(b)?.path.length === 0).length;
    return { population: this.units.length, capacity: this.capacity, food: this.stock.get('food'), workingFields, hungry: this.hungry };
  }
  public get productivity() { return this.hungry ? .75 : 1; }
  public get ticking() { return this.ai.enabled || this.units.length > hallPlan.places || this.buildings.some(b => b.enabled); }

  public available(cost: Cost) {
    return stockKeys.every(k => (cost[k] ?? 0) <= (k in goods ? this.products[k as keyof Goods] : this.stock.get(k as ResourceKind)));
  }

  private transfer(cost: Cost, sign: 1 | -1) {
    for (const k of stockKeys) {
      const amount = sign * (cost[k] ?? 0);
      if (!amount) continue;
      if (k in goods) this.products[k as keyof Goods] += amount;
      else this.stock.set(k as ResourceKind, this.stock.get(k as ResourceKind) + amount);
    }
  }

  public trade(b: Building, index: number) {
    const deal = trades[index];
    if (!deal || b.progress !== 1 || b.site.kind !== 'market') return 'Рынок недоступен';
    if (!this.available(deal.input)) return 'Недостаточно товара для обмена';
    this.transfer(deal.input, -1);
    this.transfer(deal.output, 1);
  }

  public invite(role: Profession) {
    const { hall } = this.env;
    if (!hall || !builders.includes(role)) return 'Выберите профессию';
    if (this.units.length >= this.capacity) return 'Нет свободного жилья';
    if (this.stock.get('food') < inviteCost) return 'Недостаточно еды';
    for (let row = 1; row <= 5; row++) for (const side of [0, -1, 1, -2, 2, -3, 3]) {
      const p = hallPoint({ ...hall.entrance, yaw: hall.yaw }, side * 1.15, row * 1.2);
      if (this.units.some(u => distance(u.position, p) < 1 || distance(u.path.at(-1) ?? u.position, p) < 1)) continue;
      if (!findPath(this.env, hall.entrance, p)) continue;
      const name = recruits[role];
      const base = startingResidents[roster[name].resident];
      const list = names[base.appearance.body];
      const i = this.units.filter(u => u.body === base.appearance.body).length - (base.appearance.body === 'F' ? 1 : 4);
      const givenName = list[i % list.length] + (i >= list.length ? ' ' + (1 + Math.floor(i / list.length)) : '');
      const tone = [[1, .95, .9], [.69, .54, .45], [1.2, 1.1, 1.04], [.81, .82, .87]] as const;
      const hairTone = tone[i % tone.length];
      const appearance: Appearance = base.appearance.body === 'F' ? { ...base.appearance, hairTone } : {
        ...base.appearance, hairTone, hair: hairStyles.M[(i + 2) % hairStyles.M.length],
        beard: i % 4 === 0 ? null : beardStyles[(i - 1) % beardStyles.length],
      };
      const seed = { ...base, appearance, givenName, age: 20 + (this.units.length * 7) % 29 };
      this.party.add({ ...p, name, seed, yaw: hall.yaw, y: this.at(p.x, p.z) });
      this.transfer({ food: inviteCost }, -1);
      return;
    }
    return 'У крыльца нет места для нового жителя';
  }

  public worker(b: Job) {
    for (const [unit, job] of this.jobs) if (b === job) return unit;
  }
  public idle(unit: Unit) {
    return !this.jobs.has(unit) && !unit.path.length && !this.party.gathering.busy(unit.id);
  }
  public nextIdle() {
    for (let i = 0; i < this.units.length; i++) {
      this.idleIndex = (this.idleIndex + 1) % this.units.length;
      const u = this.units[this.idleIndex];
      if (this.idle(u)) return u;
    }
  }
  public builder(unit: Unit) {
    return builders.some(p => p === this.party.residents.get(unit.id)!.profession);
  }

  private release(unit: Unit, done = false) {
    this.ai.release(unit);
    const b = this.jobs.get(unit);
    if (b && (!('site' in b) || !station(b.site)) && unit.work) unit.setWork(this.party.residents.get(unit.id)!);
    this.jobs.delete(unit);
    if (done) this.stopped.add(unit);
    else this.stopped.delete(unit);
  }

  private start(b: Job, unit: Unit, path: PointXZ[]) {
    this.release(unit);
    this.party.gathering.interrupt(unit);
    unit.path = path;
    this.jobs.set(unit, b);
  }

  public resume(b: Building, unit: Unit) {
    if (b.progress === 1 || this.worker(b) || !this.builder(unit)) return 'Выберите строителя для свободной стройки';
    const path = findPath(this.env, unit.position, b.site.entrance);
    if (!path) return 'Строитель не может подойти';
    b.paused = false;
    this.start(b, unit, path);
  }

  public improve(id: UnitId) {
    const plan = this.nextLevel;
    if (!plan) return 'Достигнут последний уровень';
    const job = this.center.upgrade;
    if (job && this.worker(job)) return 'Улучшение уже идёт';
    const unit = this.units.find(u => u.id === id);
    if (!unit || !this.builder(unit)) return 'Укажите строителя';
    if (!job && !this.available(plan.cost)) return 'Не хватает материалов';
    const path = this.party.gathering.storePath(unit);
    if (!path) return 'Строитель не может подойти';
    if (!job) this.transfer(plan.cost, -1);
    this.center.upgrade ??= { id: 0, progress: 0, paused: false };
    this.center.upgrade.paused = false;
    this.start(this.center.upgrade, unit, path);
  }

  public pause(b: Job) {
    const u = this.worker(b);
    if (u) {
      this.release(u, true);
      this.party.gathering.interrupt(u);
      u.path = [];
    }
    if ('site' in b) b.enabled = false;
    if (b.progress < 1) b.paused = true;
  }

  // Вызывается после повторной проверки макета. Сначала готовим пути на копии,
  // потом одновременно меняем запасы, сетку и задания.
  public build(site: Site, id: UnitId) {
    const unit = this.units.find(u => u.id === id);
    if (!unit || !this.builder(unit)) return 'Укажите строителя';
    if (!this.available(plans[site.kind].cost)) return 'Не хватает материалов';
    const grid = { size: this.env.size, free: this.env.free.slice() };
    markBuilding(grid, site, false);
    const path = findPath(grid, unit.position, site.entrance);
    if (!path) return 'Строитель не может подойти';
    const routes = new Map<Unit, PointXZ[]>();
    if (!transport(site)) for (const other of this.units) {
      if (!grid.free[cell(grid.size, other.position)]) return 'На участке находится житель';
      if (other === unit || !other.path.length) continue;
      const next = findPath(grid, other.position, other.path.at(-1)!);
      if (!next) return 'Здание перекроет маршрут';
      routes.set(other, next);
    }
    this.transfer(plans[site.kind].cost, -1);
    this.env.free = grid.free;
    for (const [u, route] of routes) u.path = route;
    const b = { id: this.buildings.length + 1, site, progress: 0, cycle: 0, enabled: false };
    this.buildings.push(b);
    this.start(b, unit, path);
  }

  public nearby(unit: Unit, origin: PointXZ, resources: ResourceKind[], radius: number, count: number) {
    const options: (PropHit & { d: number })[] = [];
    const span = TILE * this.env.step;
    for (const patch of this.env.patches) {
      if (patch.x > origin.x + radius || patch.x + span < origin.x - radius ||
          patch.z > origin.z + radius || patch.z + span < origin.z - radius) continue;
      for (const kind of PROP_KINDS) {
        if (!resources.includes(sourceResource[kind])) continue;
        const data = patch[kind];
        for (let i = 0; i < data.length; i += 6) {
          if (!patch.remaining[kind][i / 6] || data[i + 1] < -.25) continue;
          const d = Math.hypot(data[i] - origin.x, data[i + 2] - origin.z);
          if (d <= radius) options.push({ patch, kind, index: i / 6, d });
        }
      }
    }
    const route = pathsFrom(this.env, unit.position, []);
    const found: PropHit[] = [];
    for (const hit of options.sort((a, b) => a.d - b.d)) {
      if (approach(unit, hit, route)) found.push(hit);
      if (found.length === count) break;
    }
    return found;
  }

  public hasFarm(b: Building) {
    return this.buildings.some(f => f.site.kind === 'farm' && f.progress === 1 && distance(f.site, b.site) <= 30);
  }

  public dispatch(fieldsOnly = false) {
    for (const b of this.buildings) {
      const { site } = b;
      if (fieldsOnly && site.kind !== 'field') continue;
      if (!b.enabled || this.worker(b) || !this.ai.permits(b)) continue;
      const role = site.kind === 'field' ? 'farmer' : site.kind === 'lodge' ? 'woodcutter' :
        site.kind === 'quarry' ? 'miner' : undefined;
      if (site.kind === 'field' && !this.hasFarm(b)) continue;
      const recipe = recipeFor(site);
      if (recipe && !b.cycle && !this.available(recipe.input)) continue;
      const { gathering, residents } = this.party;
      const workers = this.units.filter(u => this.idle(u) && this.builder(u) &&
        (!this.ai.enabled || !gathering.loaded(u.id)) && (!role || residents.get(u.id)!.profession === role));
      if (this.ai.enabled) workers.sort((a, b) => distance(a.position, site.entrance) - distance(b.position, site.entrance));
      for (const u of workers) {
        if (station(site)) {
          const targets = this.nearby(u, site, [site.kind === 'lodge' ? 'wood' : 'stone'], 40, this.ai.enabled ? 14 : 6);
          if (this.ai.enabled) byYield(this, u, targets);
          if (!targets.some(t => (!this.ai.enabled || !gathering.claimed(t)) && gathering.assign(u, t))) continue;
          this.jobs.set(u, b);
          this.stopped.delete(u);
        } else if (recipe) {
          const path = findPath(this.env, u.position, site.entrance);
          if (!path) continue;
          this.start(b, u, path);
        }
        break;
      }
    }
  }

  private work(unit: Unit, b: Job, dt: number, planning: boolean) {
    const building = 'site' in b ? b : undefined;
    if (building?.progress === 1 && station(building.site)) {
      if (!this.party.gathering.busy(unit.id)) this.release(unit, true);
      return;
    }
    if (unit.path.length) return;
    const site = building?.site ?? this.env.hall!;
    const recipe = building && recipeFor(building.site);
    if (building?.progress === 1 && (!recipe || !building.cycle && (!this.available(recipe.input) || !this.ai.permits(building)))) {
      this.release(unit, true);
      return;
    }
    if (!unit.work) {
      unit.yaw = Math.atan2(site.x - unit.position.x, site.z - unit.position.z);
      unit.setWork(this.party.residents.get(unit.id)!, building?.progress === 1 && building.site.kind === 'field' ? 'food' : 'stone');
    }
    if (b.progress < 1) {
      const time = building ? plans[building.site.kind].time : this.nextLevel!.time;
      unit.workPhase = b.progress * time % 1;
      b.progress = Math.min(1, b.progress + dt / time);
      if (b.progress < 1) return;
      this.release(unit, true);
      if (!building) {
        this.center.level++;
        this.center.upgrade = undefined;
        return;
      }
      markBuilding(this.env, building.site, true);
      building.enabled = !!recipe || station(building.site);
      this.dispatchTime = 0;
    } else if (building && recipe) {
      // Сырьё резервируется один раз на всю партию, даже при смене исполнителя.
      unit.workPhase = building.cycle % 1;
      if (!building.cycle) this.transfer(recipe.input, -1);
      building.cycle += dt;
      if (building.cycle >= recipe.time) {
        this.transfer(recipe.output, 1);
        if (planning) this.ai.growth?.sell(this, building.site.kind);
        building.cycle = 0;
      }
    }
  }

  public update(dt: number, planning = true) {
    let changed = this.party.update(dt);
    if (this.units.length > hallPlan.places) {
      this.mealTime += dt;
      if (this.mealTime >= mealInterval) {
        this.mealTime -= mealInterval;
        const food = this.stock.get('food');
        this.hungry = food < this.units.length;
        this.stock.set('food', Math.max(0, food - this.units.length));
        changed = true;
      }
    }
    if (planning && this.ai.update(this, dt)) changed = true;
    this.dispatchTime -= dt;
    if (this.dispatchTime <= 0) {
      this.dispatchTime = 3;
      this.dispatch();
    }
    for (const [unit, b] of this.jobs) {
      this.work(unit, b, dt * this.productivity, planning);
      changed = true;
    }
    return changed;
  }
}
