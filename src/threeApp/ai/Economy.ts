import { centerLevels, inviteCost, kinds, mealInterval, plans, recipes, type BuildingKind, type Cost } from '../../core/Buildings.ts';
import { resourceKinds, type ResourceKind } from '../../core/ResourceManager.ts';
import type { Village } from '../units/Village.ts';
import type { Growth } from './Growth.ts';

export interface Policy {
  construction: number;
  woodcutters: number;
  foodReserve: number;
}

// Выбран по результатам node tools/autopilot.ts --train на отдельных картах.
export const standardPolicy: Policy = { construction: 3, woodcutters: 3, foodReserve: 1.5 };

export function add(cost: Cost, items: Cost, n = 1) {
  for (const k of Object.keys(items) as (keyof Cost)[]) cost[k] = (cost[k] ?? 0) + items[k]! * n;
}

export function foodBudget(population: number, target: number, fed: boolean, policy: Policy) {
  const reserve = Math.ceil(policy.foodReserve * Math.max(population, target));
  return inviteCost * Math.max(0, target - population) + (fed ? reserve : reserve * 2);
}

export function economy(v: Village, policy: Policy, traded: boolean, growth?: Growth) {
  const started = (k: BuildingKind) => v.buildings.some(b => b.site.kind === k);
  const completed = new Set(v.buildings.filter(b => b.progress === 1).map(b => b.site.kind));
  const missing = kinds.filter(k => !started(k));
  const cost: Cost = {};
  for (const k of missing) add(cost, plans[k].cost);
  // Начатое улучшение оплачено целиком, даже если строитель сменил поручение.
  const first = v.center.level + (v.center.upgrade ? 2 : 1);
  for (let i = first; i < centerLevels.length; i++) add(cost, centerLevels[i].cost);
  const reservedBoards = cost.boards ?? 0;

  // Оплаченные партии уже содержат сырьё. Учитываем их выпуск ровно один раз.
  const projected = { ...v.products };
  for (const b of v.buildings) {
    if (b.cycle && (b.site.kind === 'kiln' || b.site.kind === 'sawmill' || b.site.kind === 'smithy'))
      add(projected, recipes[b.site.kind].output);
  }
  if (!traded) add(cost, { tools: 1 });
  if (growth) add(cost, growth.orders(v));
  const tools = (cost.tools ?? 0) - projected.tools;
  if (tools > 0) add(cost, recipes.smithy.input, Math.ceil(tools / recipes.smithy.output.tools));
  for (const recipe of [recipes.sawmill, recipes.kiln]) {
    const key = 'boards' in recipe.output ? 'boards' : 'bricks';
    const deficit = (cost[key] ?? 0) - projected[key];
    if (deficit > 0) add(cost, recipe.input, Math.ceil(deficit / (recipe.output as Cost)[key]!));
  }
  const population = v.units.length;
  // В режиме роста цель уточняется по смете и числу работающих полей.
  const target = growth ? population : Math.min(8, v.capacity);
  const fed = v.buildings.some(b => b.site.kind === 'field' && b.enabled && v.hasFarm(b) && v.worker(b)?.path.length === 0);
  cost.food = foodBudget(population, target, fed, policy);
  const cargo = Object.fromEntries(resourceKinds.map(k => [k, 0])) as Record<ResourceKind, number>;
  for (const u of v.units) {
    const load = v.party.gathering.info(u.id);
    // Сменивший поручение житель может носить груз до конца работы на поле.
    if (load.resource && v.party.gathering.busy(u.id)) cargo[load.resource] += load.amount;
  }
  const need = (k: ResourceKind) => (cost[k] ?? 0) - v.stock.get(k) - cargo[k];
  // Прогноз рейса не даёт права потратить материалы до разгрузки.
  const unassigned = (k: ResourceKind) => (cost[k] ?? 0) - v.stock.get(k) - v.party.gathering.incoming(k);
  const urgent = population > 5 && (v.hungry || (v.stock.get('food') < population && mealInterval - v.mealTime < 45));
  return { missing, completed, reservedBoards, cost, projected, need, unassigned, target, fed, urgent };
}

export type Economy = ReturnType<typeof economy>;

// Уровень потребности пересчитывается после каждой доставки и постройки.
// При нехватке еды выгоднее пара ферма + поле, при изоляции — ранняя переправа.
export function priority(k: BuildingKind, e: Economy, blocked: boolean) {
  switch (k) {
    case 'house': return e.target === 5 ? 105 : 40;
    case 'farm': return e.urgent || e.completed.has('field') ? 115 : 81;
    case 'field': return e.completed.has('farm') ? 120 : 0;
    case 'bridge': return blocked ? 130 : 43;
    case 'lodge': return e.need('wood') > 80 ? 85 : 46;
    case 'quarry': return e.need('stone') > 25 ? 75 : 45;
    case 'warehouse': return e.need('wood') + e.need('stone') > 160 ? 71 : 32;
    case 'sawmill': return e.need('wood') > 130 ? 62 : 84;
    case 'kiln': return e.need('clay') <= 0 ? 87 : 56;
    case 'road': return 30;
    case 'market': return e.urgent ? 110 : 92;
    case 'smithy': return e.need('ironOre') <= 0 ? 94 : 80;
  }
}
