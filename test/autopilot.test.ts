import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { kinds, mealInterval, plans, recipes } from '../src/core/Buildings.ts';
import { economy, standardPolicy } from '../src/threeApp/ai/Economy.ts';
import { readSave, restoreGame, saveGame } from '../src/threeApp/units/SaveGame.ts';
import type { Village } from '../src/threeApp/units/Village.ts';
import { GameClock } from '../src/threeApp/worker/GameClock.ts';
import { simulate, start } from '../tools/autopilot.ts';

const settings = { type: 0, size: 1024, seed: 24178 };

function tick(v: Village, seconds: number) {
  for (let i = 0; i < seconds * 60; i++) v.update(1 / 60);
}

test('автопилот без подсказок строит все типы, торгует и обеспечивает ещё два приёма пищи', () => {
  const result = simulate(settings);
  assert.deepEqual(result.missing, []);
  assert.ok(result.sixth >= result.finished.house!);
  assert.ok(result.full > 0 && result.full <= 1500);
  assert.equal(result.sequence.length, kinds.length);
  assert.equal(result.missed, 0);
  assert.equal(result.seconds, result.full + 2 * mealInterval);
  assert.ok(result.harvest > 0 && result.passable && result.traded && result.success);
});

test('выбор проектов зависит от карты, поддерживается перенос и поворот ратуши', () => {
  const lake = simulate({ type: 1, size: 512, seed: 69041 }, standardPolicy, 1500, true);
  const hills = simulate({ type: 2, size: 512, seed: 0 });
  assert.ok(lake.success && hills.success);
  assert.notDeepEqual(lake.sequence, hills.sequence);
});

test('смета включает доски для инструмента и защищает доски рынка от кузницы', () => {
  const v = start({ ...settings, size: 512 });
  try {
    const e = economy(v, standardPolicy, false);
    assert.equal(e.reservedBoards, plans.smithy.cost.boards! + plans.market.cost.boards!);
    assert.equal(e.cost.boards, e.reservedBoards + recipes.smithy.input.boards);
    assert.equal(e.cost.wood, 228);
    assert.equal(e.cost.clay, 12);
    assert.equal(e.cost.stone, 66);
    assert.equal(e.cost.ironOre, 2);
    assert.equal(economy(v, standardPolicy, true).cost.wood, 225);
  } finally { v.party.dispose(); }
});

test('ручной приказ имеет приоритет, отключение оставляет груз и поручения, макет приостанавливает решения', () => {
  const v = start({ ...settings, size: 512 });
  try {
    tick(v, 3);
    assert.equal(v.ticking, false);
    assert.ok(v.units.every(u => v.idle(u)));
    v.ai.setEnabled(true);
    assert.ok(v.ticking);
    for (let i = 0; i < 180; i++) v.update(1 / 60, false);
    assert.ok(v.units.every(u => v.idle(u)));
    tick(v, 1);
    const u = v.units[0];
    const g = v.party.gathering;
    assert.ok(g.busy(u.id));
    const target = v.nearby(u, v.env.hall!, ['gold'], 160, 1)[0];
    assert.ok(target);
    v.party.select(u);
    const ray = new T.Raycaster(new T.Vector3(u.position.x, 40, u.position.z), new T.Vector3(0, -1, 0));
    assert.ok(v.party.click(ray, 'command', () => target));
    tick(v, 8);
    assert.equal(g.info(u.id).resource, 'gold');
    assert.ok(!v.ai.save(v.units).gathering.includes(0));
    const work = v.units.map(unit => g.save(unit.id));
    v.ai.setEnabled(false);
    assert.deepEqual(v.units.map(unit => g.save(unit.id)), work);
    tick(v, 90);
    assert.equal(v.buildings.length, 0);
    assert.equal(v.units.length, 5);
  } finally { v.party.dispose(); }
});

test('загрузка в середине стройки возобновляет развитие с новыми ID, старый формат остаётся ручным', () => {
  const original = start(settings);
  const restored = start(settings, false, true);
  try {
    original.ai.setEnabled(true);
    tick(original, 50);
    const saved = readSave(JSON.stringify(saveGame(original, settings, 8)));
    assert.ok(saved.buildings.some(b => b.progress < 1));
    assert.equal(new GameClock(saved.speed).speed, 8);
    const manual = readSave(JSON.stringify({ ...saved, ai: undefined, speed: undefined }));
    assert.equal(new GameClock(manual.speed).speed, 1);
    const invalid = readSave(JSON.stringify({ ...saved, speed: 5000 }));
    assert.equal(new GameClock(invalid.speed).speed, 1);
    restored.ai.restore([], manual.ai);
    assert.equal(restored.ai.enabled, false);
    restoreGame(restored, saved, () => {});
    assert.ok(restored.ai.enabled);
    assert.notEqual(restored.units[0].id, original.units[0].id);
    assert.deepEqual(restored.ai.save(restored.units), original.ai.save(original.units));
    for (let t = 0; t < 1400 && (restored.buildings.some(b => b.progress < 1) ||
      restored.buildings.length < kinds.length || !restored.ai.traded); t++) {
      tick(restored, 1);
      for (const u of restored.units) if (u.model) u.release();
    }
    assert.equal(new Set(restored.buildings.filter(b => b.progress === 1).map(b => b.site.kind)).size, kinds.length);
    assert.ok(restored.ai.traded);
  } finally { original.party.dispose(); restored.party.dispose(); }
});
