import { centerLevels, inviteCost, mealInterval, plans, recipes, trades,
  type BuildingKind, type Cost, type Profession } from '../../core/Buildings.ts';
import { populationPlan } from '../../core/Population.ts';
import { professions } from '../../core/Residents.ts';
import { startingResidents } from '../../core/StartingResidents.ts';
import type { PropHit } from '../interaction/PropPicking.ts';
import type { Building } from '../terrain/Construction.ts';
import { cargoLimit, gatheringRate } from '../units/Gathering.ts';
import { walkSpeed } from '../units/Unit.ts';
import type { Village } from '../units/Village.ts';
import { add, foodBudget, type Economy, type Policy } from './Economy.ts';
import { distance } from './Sites.ts';

const materials = ['wood', 'stone', 'clay', 'ironOre'] as const;
type Material = typeof materials[number];
const sale = {
  smithy: trades.findIndex(t => t.input.tools && t.output.gold),
  kiln: trades.findIndex(t => t.input.bricks && t.output.gold),
};
const foodDeal = trades.find(t => t.output.food)!;
const foodPerGold = foodDeal.output.food! / foodDeal.input.gold!;
const replacement = (k: 'wood' | 'stone') => {
  const deal = trades.find(t => t.output[k])!;
  return deal.input.gold! * foodPerGold / deal.output[k]!;
};
// Стоимость недостающего сырья в порциях еды. Для глины и руды вычитаем
// стоимость древесины, которая понадобится для выпуска той же партии.
const wood = replacement('wood');
const value = {
  wood, stone: replacement('stone'),
  clay: (trades[sale.kiln].output.gold! * foodPerGold - wood * recipes.kiln.input.wood) / recipes.kiln.input.clay,
  ironOre: (trades[sale.smithy].output.gold! * foodPerGold -
    wood * recipes.smithy.input.boards * recipes.sawmill.input.wood / recipes.sawmill.output.boards) / recipes.smithy.input.ironOre,
};

export interface GrowthReport {
  jobs: number;
  production: number;
  reason: string;
}

// Сравнение длины планирования и ожидания нехватки рук — node tools/growth.ts --train.
export const growthPolicy = { horizon: 40, delay: 8, percent: 80 };

/** У каждого поселения свой обзор доступных месторождений и длительность нехватки рук. */
export class Growth {
  public report: GrowthReport = { jobs: 0, production: 0, reason: 'Проверяем рабочие места' };
  public readonly slots = { wood: 0, stone: 0, clay: 0, ironOre: 0 };
  public policy = growthPolicy;
  private readonly sources = new Map<Material, PropHit[]>();
  private scan = 0;
  private shortage = 0;
  private readonly planned = new Set<'house' | 'field'>();
  private market?: Building;

  private available(k: Material) {
    return (this.sources.get(k) ?? []).filter(h => h.patch.remaining[h.kind][h.index] > 0);
  }

  public orders(v: Village): Cost {
    // Проверяем маршруты порциями. Фактическое назначение ещё раз проверяет подход.
    const hall = v.env.hall!;
    if (this.scan < materials.length || this.scan % 3 === 0) {
      const k = materials[this.scan % materials.length];
      const near = v.units.reduce((a, b) => distance(a.position, hall) < distance(b.position, hall) ? a : b);
      this.sources.set(k, v.nearby(near, hall, [k], 160, k === 'stone' ? 32 : 12));
    }
    this.scan++;
    this.market = !v.nextLevel && v.ai.traded ?
      v.buildings.find(b => b.progress === 1 && b.site.kind === 'market') : undefined;
    const orders: Cost = {};
    if (!this.market || !this.available('wood').length) return orders;
    const active = (kind: BuildingKind) => v.buildings.filter(b => b.site.kind === kind && b.enabled && b.progress === 1).length;
    if (active('sawmill') && this.available('ironOre').length)
      add(orders, recipes.smithy.output, active('smithy') * Math.ceil(mealInterval / recipes.smithy.time));
    if (this.available('clay').length)
      add(orders, recipes.kiln.output, active('kiln') * Math.ceil(mealInterval / recipes.kiln.time));
    return orders;
  }

  public sell(v: Village, kind: BuildingKind) {
    if (this.market && (kind === 'kiln' || kind === 'smithy')) v.trade(this.market, sale[kind]);
  }

  private labor(v: Village, e: Economy, k: Material) {
    const hits = this.available(k);
    if (!hits.length || e.need(k) <= 0) return 0;
    const worker = k === 'wood' ? startingResidents.Boris : startingResidents.Prokhor;
    let remaining = 0, travel = 0;
    for (const { patch, kind, index } of hits) {
      const data = patch[kind], i = index * 6;
      const count = patch.remaining[kind][index];
      remaining += count;
      // Исчерпанный источник отправляет работника на разгрузку даже с одной единицей.
      travel += Math.ceil(count / cargoLimit(worker)) * distance(v.env.hall!.entrance, { x: data[i], z: data[i + 2] });
    }
    const amount = Math.min(e.need(k), remaining);
    const seconds = 1 / gatheringRate(worker, k) + 2 * travel / remaining / walkSpeed;
    // Один добытчик на источник. Дополнительный рейс должен окупить приход жителя.
    return Math.min(hits.length, Math.ceil(amount * seconds / this.policy.horizon),
      Math.floor(amount * value[k] / (inviteCost + 1)));
  }

  public plan(v: Village, e: Economy, policy: Policy, interval: number): Profession | undefined {
    const state = v.populationState();
    const { capacity, population, workingFields, food } = state;
    const { production, supported, invitations } = populationPlan(state, this.policy.percent);
    const ready = v.buildings.filter(b => b.enabled && b.progress === 1);
    const fields = ready.filter(b => b.site.kind === 'field' && v.hasFarm(b)).length;
    let work = e.missing.reduce((sum, k) => sum + plans[k].time, 0);
    for (const b of v.buildings) if (!b.paused && b.progress < 1) work += (1 - b.progress) * plans[b.site.kind].time;
    if (!v.center.upgrade?.paused) for (let i = v.center.level + 1; i < centerLevels.length; i++) {
      const progress = i === v.center.level + 1 ? v.center.upgrade?.progress ?? 0 : 0;
      work += centerLevels[i].time * (1 - progress);
    }
    const builders = Math.min(policy.construction, Math.ceil(work / this.policy.horizon));
    const shops = ready.filter(b => {
      const k = b.site.kind;
      const goods = k === 'kiln' ? 'bricks' : k === 'smithy' ? 'tools' : k === 'sawmill' ? 'boards' : undefined;
      return goods && (b.cycle || e.projected[goods] < (e.cost[goods] ?? 0));
    }).length;
    for (const k of materials) this.slots[k] = this.labor(v, e, k);
    const miners = this.slots.stone + this.slots.clay + this.slots.ironOre;
    const jobs = fields + shops + builders + this.slots.wood + miners;
    const staff = { woodcutter: 0, farmer: 0, miner: 0 };
    for (const u of v.units) if (v.builder(u)) staff[v.party.residents.get(u.id)!.profession as Profession]++;
    const idle = v.units.some(u => v.idle(u));
    const vacant = jobs > population && !idle;
    this.shortage = vacant ? this.shortage + interval : 0;
    const hire = this.shortage >= this.policy.delay;
    // В момент подтверждения нехватки рук все заняты. Сохраняем проект
    // до освобождения строителя, пока жильё или поле действительно нужны.
    const extra = (kind: 'house' | 'field', needed: boolean, confirmed: boolean) => {
      if (!needed || e.missing.includes(kind) || v.buildings.some(b => b.site.kind === kind && b.progress < 1)) {
        this.planned.delete(kind);
        return;
      }
      if (confirmed) this.planned.add(kind);
      if (!this.planned.has(kind)) return;
      e.missing.push(kind);
      add(e.cost, plans[kind].cost);
    };
    extra('house', jobs > population && population >= capacity && (!v.center.upgrade || v.center.upgrade.paused) &&
      production > population, hire);
    extra('field', (jobs > population || population > production) && population + 1 >= production && workingFields > 0 &&
      workingFields === fields && !v.buildings.some(b => b.site.kind === 'field' && b.progress === 1 && !b.enabled),
      hire || population > production);

    e.target = Math.max(population, Math.min(jobs, supported, population + 1));
    e.cost.food = foodBudget(population, e.target, e.fed, policy);
    const role = staff.farmer < fields || population + 1 >= production && staff.farmer <= fields ? 'farmer' :
      miners - staff.miner > this.slots.wood - staff.woodcutter ? 'miner' : 'woodcutter';
    const reason = state.hungry ? 'Голод · сначала питание' :
      !workingFields ? 'Ждём работающего поля' :
      jobs <= population ? 'Работников достаточно' : idle ? 'Назначаем свободных жителей' :
      production <= population ? 'Нужно ещё одно поле' :
      capacity <= population ? 'Нужно свободное жильё' :
      !invitations ? 'Копим еду · ' + food + '/' + (population + inviteCost + 1) :
      'Нехватка рук · ' + professions[role];
    this.report = { jobs, production, reason };
    if (!hire || !invitations) return;
    this.shortage = 0;
    return role;
  }
}
