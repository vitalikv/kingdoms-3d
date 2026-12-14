import { builders, hallPlan, inviteCost, mealInterval, plans, recipes, type BuildingKind } from '../src/core/Buildings.ts';
import { populationPlan, type PopulationState } from '../src/core/Population.ts';
import type { PropHit } from '../src/threeApp/interaction/PropPicking.ts';
import { SitePlacement } from '../src/threeApp/terrain/Construction.ts';
import { formation } from '../src/threeApp/terrain/Placement.ts';
import type { PointXZ } from '../src/threeApp/terrain/TerrainTypes.ts';
import type { Village } from '../src/threeApp/units/Village.ts';

const decisionInterval = 2;

interface ForecastOptions {
  goal: number;
  seconds: number;
  percent?: number;
  entranceFree?: (seconds: number) => boolean;
}

/** Первое решение при t=0. Поля начинают работу вместе, таймер питания обнулён. */
export function* forecastPopulation(initial: PopulationState, options: ForecastOptions) {
  const { goal, seconds, percent = 80, entranceFree = () => true } = options;
  if (!Number.isSafeInteger(seconds) || seconds < 0 || !Number.isSafeInteger(goal) || goal < 0)
    throw new RangeError('Цель и длительность должны быть целыми неотрицательными числами');
  const state = { ...initial };
  let mealTime = 0, work = 0;
  for (let t = 0; t <= seconds; t += decisionInterval) {
    let meal = 0, harvest = 0;
    if (t > 0) {
      work += decisionInterval * (state.hungry ? .75 : 1);
      if (state.population > hallPlan.places) mealTime += decisionInterval;
      // При совпадении событий Village сначала списывает еду, затем выдаёт урожай.
      if (mealTime >= mealInterval) {
        mealTime -= mealInterval;
        meal = state.population;
        state.hungry = state.food < meal;
        state.food = Math.max(0, state.food - meal);
      }
      if (work >= recipes.field.time) {
        work -= recipes.field.time;
        harvest = state.workingFields * recipes.field.output.food;
        state.food += harvest;
      }
    }
    const plan = populationPlan(state, percent);
    const invited = state.population < goal && plan.invitations > 0 && entranceFree(t);
    if (invited) {
      state.population++;
      state.food -= inviteCost;
    }
    yield { seconds: t, population: state.population, food: state.food, hungry: state.hungry,
      supported: plan.supported, meal, harvest, invited };
  }
}

// Очередь строек и распределение добычи взяты из сценария роста в test/village.test.ts.
function construct(v: Village, queue: BuildingKind[], origin: PointXZ) {
  const kind = queue[0];
  if (!kind || !v.available(plans[kind].cost)) return;
  const builder = v.units.find(u => v.builder(u) && v.idle(u)) ??
    v.units.find(u => v.builder(u) && !v.jobs.has(u) && v.party.gathering.info(u.id).stage !== 'delivery');
  if (!builder) return;
  const site = new SitePlacement(v, kind, origin).confirm(0);
  if (site && !v.build(site, builder.id)) queue.shift();
}

function gather(v: Village) {
  const resources = ['wood', 'food', 'stone', 'food', 'wood'] as const;
  const remaining = (hit: PropHit) => Math.min(16, hit.patch.remaining[hit.kind][hit.index]);
  for (const [i, unit] of v.units.entries()) {
    if (!v.idle(unit) || (i >= resources.length && v.units.length > 8)) continue;
    const targets = v.nearby(unit, v.env.hall!, [resources[i] ?? 'wood'], 90, 10);
    targets.sort((a, b) => remaining(b) - remaining(a)).some(hit => v.party.gathering.assign(unit, hit));
  }
}

function experiment(v: Village, fields: 1 | 2, percent: number, layout: 'start' | 'hall') {
  const goal = 30;
  const hall = v.env.hall!;
  const origin = layout === 'start' ? formation(hall, v.at) : hall;
  const queue: BuildingKind[] = ['house', 'farm', 'field', 'house', 'warehouse', 'house', 'lodge',
    'house', 'quarry', 'house'];
  if (fields === 2) queue.push('field');
  queue.push('house', 'house', 'house', 'house');
  let seconds = 0, reached = 0, missed = 0, rejected = 0;
  let lastError: string | undefined;
  while (seconds < (reached ? reached + 2 * mealInterval : 1200)) {
    if (!reached && seconds % 5 === 0) construct(v, queue, origin);
    if (!reached && seconds % decisionInterval === 0 && populationPlan(v.populationState(), percent).invitations > 0) {
      const role = builders[v.units.length % builders.length];
      lastError = v.invite(role);
      if (lastError) rejected++;
      else if (v.units.length === goal) reached = seconds;
    }
    if (!reached && seconds % 5 === 0) gather(v);
    const before = v.mealTime;
    for (let frame = 0; frame < 60; frame++) v.update(1 / 60);
    if (v.mealTime < before && v.hungry) missed++;
    for (const unit of v.units) if (unit.model) unit.release();
    seconds++;
  }
  return { layout, fields, percent, ...v.populationState(), seconds, reached: reached || null, missed, rejected, lastError };
}

if (import.meta.main && process.argv.includes('--forecast')) {
  const goal = 30;
  for (const workingFields of [1, 2]) {
    const initial = { population: 8, capacity: 31, food: 8, workingFields, hungry: false };
    const steps = [...forecastPopulation(initial, { goal, seconds: 1800 })];
    console.log(JSON.stringify({
      initial, goal, supported: steps[0].supported,
      next: steps.find(s => s.invited)?.seconds ?? null,
      reached: steps.find(s => s.population >= goal)?.seconds ?? null,
      history: steps.filter(s => !s.seconds || s.meal).map(({ seconds, population, food }) => ({ seconds, population, food })),
    }));
  }
} else if (import.meta.main) {
  const { start } = await import('./autopilot.ts');
  for (const [fields, percent, layout] of [[1, 100, 'start'], [1, 80, 'start'], [2, 80, 'start'], [2, 80, 'hall']] as const) {
    const v = start({ type: 0, size: 1024, seed: 24178 });
    try { console.log(JSON.stringify(experiment(v, fields, percent, layout))); }
    finally { v.party.dispose(); }
  }
}
