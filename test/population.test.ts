import { test } from 'node:test';
import assert from 'node:assert/strict';
import { populationPlan } from '../src/core/Population.ts';
import { forecastPopulation } from '../tools/population.ts';

const state = { population: 24, capacity: 31, food: 90, workingFields: 2, hungry: false };

test('запас на приём пищи включает каждого нового жителя', () => {
  assert.deepEqual(populationPlan(state), { production: 48, supported: 31, invitations: 6 });
  assert.equal(populationPlan({ ...state, food: 89 }).invitations, 5);
  assert.equal(populationPlan({ ...state, capacity: 25 }).invitations, 1);
  assert.equal(populationPlan({ ...state, hungry: true }).invitations, 0);
  const camp = { ...state, population: 5, capacity: 8, workingFields: 1 };
  assert.equal(populationPlan({ ...camp, food: 15 }).invitations, 0);
  assert.equal(populationPlan({ ...camp, food: 16 }).invitations, 1);
});

test('исчерпаемые запасы не заменяют работающие поля в долгосрочном плане', () => {
  const full = { ...state, food: 1000, workingFields: 1 };
  assert.deepEqual(populationPlan(full, 100), { production: 30, supported: 30, invitations: 6 });
  assert.deepEqual(populationPlan(full, 80), { production: 24, supported: 24, invitations: 0 });
  assert.deepEqual(populationPlan({ ...full, workingFields: 0 }), { production: 0, supported: 5, invitations: 0 });
  assert.throws(() => populationPlan(full, 101), RangeError);
});

test('первый приём пищи наступает через 120 секунд после прихода шестого жителя', () => {
  const camp = { ...state, population: 5, capacity: 8, workingFields: 1, food: 0 };
  const steps = [...forecastPopulation(camp, { goal: 30, seconds: 240 })];
  assert.deepEqual(steps.filter(s => s.invited).map(s => s.seconds), [72, 120, 168]);
  assert.deepEqual(steps.filter(s => s.meal).map(s => [s.seconds, s.meal, s.food]), [[192, 8, 10]]);
  assert.equal(steps.at(-1)?.population, 8);
  assert.equal(camp.population, 5);
});

test('прогноз учитывает цену, каждый урожай и питание до и после достижения цели', () => {
  const village = { ...state, population: 8, food: 8 };
  const steps = [...forecastPopulation(village, { goal: 30, seconds: 1800 })];
  let stock = village.food;
  for (const step of steps) {
    stock += step.harvest - step.meal - (step.invited ? 10 : 0);
    assert.equal(step.food, stock);
    assert.equal(step.hungry, false);
    if (step.invited) assert.ok(step.food >= step.population);
  }
  assert.equal(steps.find(s => s.population === 30)?.seconds, 696);
  assert.equal(steps.at(-1)?.population, 30);
  const single = [...forecastPopulation({ ...village, workingFields: 1 }, { goal: 30, seconds: 1800 })];
  assert.equal(single.at(-1)?.population, 24);
});

test('занятое крыльцо задерживает приход без списания еды, за одно решение приходит один житель', () => {
  const steps = [...forecastPopulation(state, { goal: 30, seconds: 16, entranceFree: t => t >= 6 })];
  assert.equal(steps.find(s => s.seconds === 4)?.food, 90);
  assert.deepEqual(steps.filter(s => s.invited).map(s => s.seconds), [6, 8, 10, 12, 14, 16]);
  assert.equal(steps.at(-1)?.food, 30);
});

test('при голоде поле работает медленнее, урожай на границе интервала приходит после питания', () => {
  const village = { ...state, population: 25, workingFields: 1, food: 0 };
  const steps = [...forecastPopulation(village, { goal: 30, seconds: 152 })];
  const meal = steps.find(s => s.meal)!;
  assert.equal(meal.hungry, true);
  assert.equal(meal.food, 6);
  assert.equal(steps.find(s => s.seconds > meal.seconds && s.harvest)?.seconds, 152);
  const recovery = [...forecastPopulation({ ...state, hungry: true }, { goal: 30, seconds: 120 })];
  assert.equal(recovery.find(s => s.invited)?.seconds, 120);
});
