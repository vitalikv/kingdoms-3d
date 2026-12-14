import { test } from 'node:test';
import assert from 'node:assert/strict';
import { growthPolicy } from '../src/threeApp/ai/Growth.ts';
import { kinds } from '../src/core/Buildings.ts';
import { readSave, restoreGame, saveGame } from '../src/threeApp/units/SaveGame.ts';
import type { Village } from '../src/threeApp/units/Village.ts';
import { simulate, start } from '../tools/autopilot.ts';

const settings = { type: 0, size: 1024, seed: 24178 };

function tick(v: Village, seconds: number, planning = true) {
  for (let i = 0; i < seconds * 60; i++) v.update(1 / 60, planning);
}

test('рост проходит обычную карту без цели в восемь жителей и продолжает торговлю', () => {
  const result = simulate(settings, undefined, 1500, false, growthPolicy);
  assert.ok(result.success);
  assert.equal(result.missed, 0);
  assert.ok(result.population > 8 && result.population <= result.growth!.capacity);
  assert.ok(result.growth!.gold > 4);
  assert.equal(result.sequence.length, kinds.length);
});

test('нехватка жилья и еды приводит к дополнительным домам и полям, каждое приглашение обеспечено', () => {
  const v = start(settings);
  try {
    v.ai.setEnabled(true, true);
    // Уменьшаем расчётный урожай до шести порций на поле, сохраняя игровые рецепты.
    v.ai.growth!.policy = { ...growthPolicy, percent: 20 };
    for (let t = 0; t < 800; t++) {
      const before = v.units.length;
      tick(v, 1);
      if (before === v.units.length) continue;
      const { population, capacity, food, hungry } = v.populationState();
      const { jobs, production } = v.ai.growth!.report;
      assert.equal(population, before + 1);
      assert.ok(population <= Math.min(capacity, production, jobs));
      assert.ok(food >= population && !hungry);
      if (population === 6) assert.equal(v.party.residents.get(v.units[5].id)?.profession, 'farmer');
    }
    assert.ok(v.populationState().workingFields >= 2);
    assert.ok(v.buildings.filter(b => b.site.kind === 'house' && b.progress === 1).length >= 2);
    assert.equal(new Set(v.buildings.filter(b => b.progress === 1).map(b => b.site.kind)).size, kinds.length);
  } finally { v.party.dispose(); }
});

test('режим роста восстанавливается, смена режима сохраняет работу, старый автопилот остаётся отдельным', () => {
  const v = start(settings), restored = start(settings, false, true);
  try {
    v.ai.setEnabled(true, true);
    tick(v, 5, false);
    assert.ok(v.units.every(u => v.idle(u)));
    tick(v, 10);
    const saved = readSave(JSON.stringify(saveGame(v, settings)));
    assert.ok(saved.ai?.enabled && saved.ai.growth);
    restoreGame(restored, saved, () => {});
    assert.ok(restored.ai.enabled && restored.ai.growth);
    assert.deepEqual(restored.ai.save(restored.units), saved.ai);
    const orders = restored.units.map(u => restored.party.gathering.save(u.id));
    restored.ai.setEnabled(true);
    assert.equal(restored.ai.growth, undefined);
    restored.ai.setEnabled(false);
    assert.equal(restored.ai.enabled, false);
    assert.deepEqual(restored.units.map(u => restored.party.gathering.save(u.id)), orders);
    v.ai.restore(v.units, { enabled: true, gathering: [], traded: false });
    assert.ok(v.ai.enabled && !v.ai.growth);
  } finally {
    v.party.dispose();
    restored.party.dispose();
  }
});

test('при избытке жилья и еды свободные жители не вызывают новых приглашений', () => {
  const v = start(settings);
  try {
    v.ai.setEnabled(true, true);
    tick(v, 750);
    const count = v.units.length;
    assert.ok(v.capacity > count && v.stock.get('food') > 10 + count);
    assert.ok(v.units.some(u => v.idle(u)));
    for (const b of v.buildings) if (b.enabled && b.site.kind !== 'field') v.pause(b);
    tick(v, 240);
    assert.equal(v.units.length, count);
    assert.ok(v.ai.growth!.report.jobs < count);
    assert.equal(v.ai.growth!.report.reason, 'Работников достаточно');
    assert.equal(v.hungry, false);
  } finally { v.party.dispose(); }
});
