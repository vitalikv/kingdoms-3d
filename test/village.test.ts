import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { builders, centerLevels, inviteCost, kinds, mealInterval, plans, type BuildingKind } from '../src/core/Buildings.ts';
import { Party } from '../src/threeApp/units/Party.ts';
import { Wardrobe } from '../src/threeApp/units/Wardrobe.ts';
import { Village } from '../src/threeApp/units/Village.ts';
import { saveGame, readSave, restoreGame } from '../src/threeApp/units/SaveGame.ts';
import { findPath, walkableGrid } from '../src/threeApp/terrain/Navigation.ts';
import { checkSite, cell, SitePlacement, type Building } from '../src/threeApp/terrain/Construction.ts';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { HallPlacement, formation } from '../src/threeApp/terrain/Placement.ts';
import { sampler } from '../src/threeApp/terrain/Terrain.ts';
import { PROP_KINDS, type HeightSampler, type Patch, type PropKind } from '../src/threeApp/terrain/TerrainTypes.ts';
import { townHallAt } from '../src/threeApp/terrain/TownHall.ts';
import type { PropHit } from '../src/threeApp/interaction/PropPicking.ts';

async function asset(name: string) {
  const file = await readFile(new URL('../src/assets/' + name + '.glb', import.meta.url));
  return new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '');
}
const wardrobe = new Wardrobe(await asset('wardrobe'));
const flat = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < 46 ? 2 : -1;
const settings = { type: 0, size: 512, seed: 24178 };
const markers = () => ({ selection: { value: new T.Vector3() }, destination: { value: new T.Vector3() } });

function setup(at: HeightSampler = flat, deposits: [PropKind, number, number, number][] = [], empty = false) {
  const patch = { x: -32, z: -32, remaining: {} } as Patch;
  for (const kind of PROP_KINDS) {
    const group = deposits.filter(s => s[0] === kind);
    patch[kind] = new Float32Array(group.flatMap(([, x, z]) => [x, 2, z, kind === 'pine' ? 10 : 1, 0, 0]));
    patch.remaining[kind] = new Uint16Array(group.map(s => s[3]));
  }
  const hall = townHallAt({ x: 0, z: -10 }, 0, at);
  const start = formation(hall, at);
  if (empty) start.workers = [];
  const env = { size: 96, step: 1, start, hall, patches: [patch], free: walkableGrid(96, at, [patch], hall) };
  const party = new Party(env, at, wardrobe, new T.MeshBasicMaterial(), markers(), [], true);
  return new Village(env, at, party);
}

function tick(v: Village, seconds: number) {
  for (let i = 0; i < seconds * 60; i++) v.update(1 / 60);
}

function until(v: Village, test: () => boolean, limit = 100) {
  for (let i = 0; i < limit * 60 && !test(); i++) v.update(1 / 60);
  assert.ok(test(), 'превышено игровое время ' + limit);
}

function build(v: Village, kind: BuildingKind, x: number, z: number, index = 0) {
  const draft = new SitePlacement(v, kind, { x, z });
  const site = draft.confirm(0);
  assert.ok(site, draft.current.issue);
  assert.equal(v.build(site, v.units[index].id), undefined);
  return v.buildings.at(-1)!;
}

function finish(v: Village, b: Building) {
  until(v, () => b.progress === 1);
  return b;
}

test('библиотека поселения содержит все проекты и две стадии стройки с цветом и UV', async () => {
  const { scene } = await asset('village');
  const centers = centerLevels.slice(0, -1).map(l => l.model);
  assert.equal(new Set(centers).size, 5);
  for (const kind of [...kinds, 'foundation', 'frame', 'scaffold', ...centers]) {
    const mesh = scene.getObjectByName(kind);
    assert.ok(mesh instanceof T.Mesh, kind);
    for (const attribute of ['position', 'color', 'uv']) assert.ok(mesh.geometry.hasAttribute(attribute));
    const box = new T.Box3().setFromObject(mesh);
    assert.ok(box.min.x < 0 && box.max.x > 0 && box.min.z < 0 && box.max.z > 0);
    if (kind === 'house') assert.ok(box.max.y < 6 && box.max.y > 4);
  }
});

test('пять улучшений центра на одном участке, цена, подход строителя, жильё и приём жителей', () => {
  const v = setup();
  const free = v.env.free.slice(), hall = v.env.hall;
  const [builder, other, , guard] = v.units;
  try {
    assert.equal(v.centerPlan.title, 'Лагерь');
    assert.equal(v.capacity, 5);
    assert.ok(v.improve(builder.id));
    assert.equal(v.center.upgrade, undefined);
    v.stock.set('wood', 28);
    v.stock.set('stone', 6);
    v.stock.set('food', inviteCost);
    Object.assign(v.products, { boards: 24, bricks: 12, tools: 1 });
    assert.ok(v.improve(guard.id));
    assert.equal(v.stock.get('wood'), 28);
    const grid = v.env.free;
    v.env.free = new Uint8Array(free.length);
    assert.ok(v.improve(builder.id));
    assert.equal(v.stock.get('wood'), 28);
    v.env.free = grid;
    for (let i = 1; i < centerLevels.length; i++) {
      const plan = centerLevels[i];
      assert.equal(v.improve(builder.id), undefined);
      assert.ok(v.improve(other.id));
      assert.equal(v.worker(v.center.upgrade!), builder);
      assert.equal(v.capacity, 4+i);
      tick(v, plan.time / 2);
      assert.equal(v.center.level, i-1);
      until(v, () => !v.center.upgrade);
      assert.equal(v.center.level, i);
      assert.equal(v.capacity, plan.places);
      assert.equal(v.env.hall, hall);
      assert.deepEqual(v.env.free, free);
      assert.ok(v.idle(builder));
      if (i === 1) assert.equal(v.invite('miner'), undefined);
    }
    assert.equal(v.centerPlan.title, 'Ратуша');
    assert.equal(v.capacity, 10);
    assert.equal(v.units.length, 6);
    assert.equal(v.nextLevel, undefined);
    assert.ok(v.improve(builder.id));
    assert.equal(v.buildings.length, 0);
    assert.deepEqual(v.products, { boards: 0, bricks: 0, tools: 0 });
    assert.equal(v.stock.get('wood') + v.stock.get('stone'), 0);
  } finally { v.party.dispose(); }
});

test('улучшение сохраняет строителя, оплаченный прогресс и ручную паузу при автопилоте', () => {
  const v = setup(), restored = setup(flat, [], true), paused = setup(flat, [], true);
  try {
    v.stock.set('wood', 12);
    assert.equal(v.improve(v.units[0].id), undefined);
    until(v, () => v.center.upgrade!.progress > .25);
    restoreGame(restored, readSave(JSON.stringify(saveGame(v, settings))), () => {});
    const upgrade = restored.center.upgrade!;
    assert.equal(restored.worker(upgrade), restored.units[0]);
    assert.equal(upgrade.progress, v.center.upgrade!.progress);
    tick(restored, 1);
    assert.ok(upgrade.progress > v.center.upgrade!.progress);
    restored.pause(upgrade);
    restored.ai.setEnabled(true);
    restoreGame(paused, readSave(JSON.stringify(saveGame(restored, settings))), () => {});
    tick(paused, 12);
    assert.equal(paused.center.upgrade!.progress, upgrade.progress);
    assert.equal(paused.worker(paused.center.upgrade!), undefined);
    assert.equal(paused.improve(paused.units[2].id), undefined);
    assert.equal(paused.stock.get('wood'), 0);
    paused.party.onCommand!(paused.units[2]);
    until(paused, () => paused.center.level === 1);
    assert.equal(paused.capacity, 6);
  } finally { v.party.dispose(); restored.party.dispose(); paused.party.dispose(); }
});

test('прежнее сохранение оставляет ратушу, повреждённое улучшение отклоняется', () => {
  const original = setup(), legacy = setup(flat, [], true), invalid = setup(flat, [], true);
  try {
    const data = saveGame(original, settings);
    delete data.center;
    restoreGame(legacy, data, () => {});
    assert.equal(legacy.centerPlan.title, 'Ратуша');
    assert.equal(legacy.nextLevel, undefined);
    data.center = { level: 0, upgrade: { id: 0, paused: true, progress: 1 } };
    assert.throws(() => restoreGame(invalid, data, () => {}), /улучшение/);
  } finally { original.party.dispose(); legacy.party.dispose(); invalid.party.dispose(); }
});

test('дом и шестой житель за ровно 20 древесины, 5 камня, 10 еды из доставленного груза', () => {
  const v = setup(flat, [['pine', -8, 3, 20], ['rock', 8, 3, 5], ['berry', 0, 6, 10]]);
  const [boris, daria, prokhor] = v.units;
  const g = v.party.gathering, patch = v.env.patches[0];
  for (const [u, kind] of [[boris, 'pine'], [daria, 'berry'], [prokhor, 'rock']] as const)
    assert.ok(g.assign(u, { patch, kind, index: 0 }));
  until(v, () => !!g.info(boris.id).amount);
  assert.ok(!v.available(plans.house.cost));
  until(v, () => v.available(plans.house.cost) && v.stock.get('food') === 10);
  assert.ok(v.invite('miner'));
  assert.equal(v.stock.get('food'), 10);
  const b = build(v, 'house', 10, -5);
  assert.equal(v.capacity, 5);
  until(v, () => b.progress > .35);
  v.pause(b);
  const paused = b.progress;
  tick(v, 3);
  assert.equal(paused, b.progress);
  assert.ok(v.resume(b, v.units[3]));
  assert.equal(v.resume(b, daria), undefined);
  finish(v, b);
  assert.equal(v.capacity, 8);
  assert.equal(v.invite('miner'), undefined);
  assert.equal(v.units.length, 6);
  assert.equal(v.party.residents.get(v.units[5].id)?.profession, 'miner');
  assert.ok(v.invite('farmer'));
  assert.ok(v.party.commandBuilding?.(v.units[5], b.id));
  assert.ok(v.units[5].path.length);
  for (const k of ['food', 'wood', 'stone'] as const) assert.equal(v.stock.get(k), 0);
  tick(v, mealInterval + 1);
  assert.equal(v.productivity, .75);
  v.stock.set('food', 10);
  tick(v, mealInterval);
  assert.equal(v.stock.get('food'), 4);
  assert.equal(v.productivity, 1);
  v.party.dispose();
});

test('поворот, устаревшая команда, занятая площадка, отказ без трат и обход стройки', () => {
  const v = setup(), [builder, walker] = v.units;
  const before = v.env.free.slice();
  const placement = new SitePlacement(v, 'house', { x: 0, z: 8 });
  const entrance = placement.current.site.entrance;
  placement.turn(.41);
  assert.notDeepEqual(entrance, placement.current.site.entrance);
  assert.equal(placement.confirm(0), undefined);
  const saved = walker.position.clone();
  walker.position.set(0, 2, 8);
  assert.equal(placement.confirm(1), undefined);
  assert.equal(placement.current.issue, 'person');
  walker.position.copy(saved);
  const site = placement.confirm(1)!;
  v.stock.set('wood', 20);
  assert.ok(v.build(site, builder.id));
  assert.equal(v.stock.get('wood'), 20);
  assert.deepEqual(v.env.free, before);
  v.stock.set('stone', 5);
  const goal = { x: 0, z: 18 };
  walker.path = [goal];
  assert.equal(v.build(site, builder.id), undefined);
  assert.equal(v.env.free[cell(v.env.size, site)], 0);
  assert.ok(walker.path.length > 1);
  assert.deepEqual(walker.path.at(-1), goal);
  assert.equal(placement.confirm(1), undefined);
  assert.ok(checkSite(v, 'house', v.env.hall!, 0).issue);
  assert.equal(checkSite(v, 'house', { x: -47, z: 0 }, 0).issue, 'border');
  assert.equal(checkSite(v, 'house', { x: 0, z: -2.5 }, 0).issue, 'blocked');
  until(v, () => !walker.path.length);
  assert.equal(walker.position.z, 18);
  v.party.dispose();
});

test('постройки не перекрывают единственную тропу к входу другого здания', () => {
  const v = setup((x, z) => z >= 6 && z <= 13 && Math.abs(x) > 3 ? -1 : flat(x, z));
  v.stock.set('wood', 50);
  v.stock.set('stone', 20);
  finish(v, build(v, 'house', 0, 19));
  const result = checkSite(v, 'house', { x: 0, z: 9 }, Math.PI);
  assert.equal(result.issue, 'blocked');
  v.party.dispose();
});

test('склад выбирается по пути, вручную груз всё равно можно сдать в ратуше', () => {
  const v = setup(flat, [['pine', 13, 9, 24]]);
  v.stock.set('wood', 30);
  v.stock.set('stone', 10);
  const store = finish(v, build(v, 'warehouse', 13, 1));
  const g = v.party.gathering, u = v.units[0];
  assert.ok(g.assign(u, { patch: v.env.patches[0], kind: 'pine', index: 0 }));
  until(v, () => g.info(u.id).stage === 'delivery');
  assert.deepEqual(u.path.at(-1), store.site.entrance);
  until(v, () => v.stock.get('wood') === 15);
  until(v, () => g.info(u.id).amount === 2);
  assert.ok(g.deliver(u));
  assert.deepEqual(u.path.at(-1), v.env.hall!.entrance);
  until(v, () => v.stock.get('wood') === 17);
  v.party.dispose();
});

test('два автоматических промысла назначают свободных специалистов и исчерпывают источники', () => {
  const v = setup(flat, [['pine', -12, 12, 24], ['rock', 13, 12, 12]]);
  v.stock.set('wood', 33);
  v.stock.set('stone', 13);
  const a = build(v, 'lodge', -12, 3), b = build(v, 'quarry', 13, 3, 2);
  finish(v, a);
  finish(v, b);
  until(v, () => !!v.worker(a) && !!v.worker(b));
  assert.equal(v.worker(a)?.name, 'Woodcutter');
  assert.equal(v.worker(b)?.name, 'Miner');
  until(v, () => v.stock.get('wood') === 24 && v.stock.get('stone') === 12);
  assert.ok(v.nextIdle());
  v.party.dispose();
});

test('поле требует ферму, регулярно даёт еду и сохраняет незавершённый цикл на паузе', () => {
  const v = setup();
  v.stock.set('wood', 30);
  v.stock.set('stone', 6);
  const field = finish(v, build(v, 'field', -10, 4));
  tick(v, 30);
  assert.equal(v.stock.get('food'), 0);
  finish(v, build(v, 'farm', -10, -6));
  until(v, () => field.cycle > 10);
  assert.equal(v.worker(field)?.name, 'Farmer');
  v.pause(field);
  const before = field.cycle;
  tick(v, 30);
  assert.equal(field.cycle, before);
  field.enabled = true;
  until(v, () => v.stock.get('food') === 12);
  v.party.dispose();
});

test('доски и кирпичи идут на кузницу и рынок, инструменты можно обменять на золото и еду', () => {
  const v = setup();
  v.stock.set('wood', 100);
  v.stock.set('stone', 50);
  v.stock.set('clay', 18);
  v.stock.set('ironOre', 2);
  const saw = build(v, 'sawmill', -10, 5), kiln = build(v, 'kiln', 10, 5, 2);
  finish(v, saw);
  finish(v, kiln);
  until(v, () => v.products.boards >= 16 && v.products.bricks >= 12, 180);
  v.pause(saw);
  v.pause(kiln);
  const smithy = finish(v, build(v, 'smithy', 10, -5));
  const market = finish(v, build(v, 'market', -10, -5, 1));
  until(v, () => v.products.tools > 0);
  assert.equal(v.stock.get('ironOre'), 0);
  assert.ok(v.trade(smithy, 0));
  assert.equal(v.trade(market, 0), undefined);
  assert.ok(v.trade(market, 0));
  assert.equal(v.stock.get('gold'), 4);
  assert.equal(v.trade(market, 2), undefined);
  assert.equal(v.stock.get('food'), 10);
  assert.equal(v.stock.get('gold'), 2);
  v.party.dispose();
});

test('дорога ускоряет движение, мост соединяет берега только после завершения', () => {
  const v = setup((x, z) => z > 7 && z < 17 ? -1 : flat(x, z));
  const bank = { x: 0, z: 22 }, u = v.units[0];
  v.stock.set('wood', 50);
  v.stock.set('stone', 12);
  assert.equal(checkSite(v, 'bridge', { x: 10, z: 0 }, 0).issue, 'river');
  assert.equal(checkSite(v, 'house', { x: 0, z: 12 }, 0).issue, 'water');
  const bridge = build(v, 'bridge', 0, 12);
  assert.equal(findPath(v.env, u.position, bank), null);
  finish(v, bridge);
  const path = findPath(v.env, u.position, bank);
  assert.ok(path);
  u.path = path;
  until(v, () => u.position.z > 11);
  assert.ok(u.position.y > 0);
  until(v, () => !u.path.length);
  const road = finish(v, build(v, 'road', 0, 24));
  assert.equal(v.party.speedFactor!(road.site), 1.6);
  assert.equal(v.party.speedFactor!(v.env.hall!.entrance), 1);
  v.party.dispose();
});

test('загрузка возвращает вещи, стройку, остатки, груз и продолжающуюся доставку с новыми ID', () => {
  const deposits: [PropKind, number, number, number][] = [['berry', 18, 12, 14], ['rock', 13, 8, 4]];
  const a = setup(flat, deposits);
  a.stock.set('wood', 20);
  a.stock.set('stone', 5);
  const b = build(a, 'house', -12, -6);
  const [, farmer, miner] = a.units;
  assert.ok(a.party.residents.change(farmer.id, { type: 'add', definitionId: 'greenTunic' }).ok);
  for (const [unit, kind] of [[farmer, 'berry'], [miner, 'rock']] as const)
    assert.ok(a.party.gathering.assign(unit, { kind, index: 0, patch: a.env.patches[0] }));
  until(a, () => a.party.gathering.info(farmer.id).stage === 'delivery');
  assert.ok(b.progress > 0 && b.progress < 1);
  const data = readSave(JSON.stringify(saveGame(a, settings)));
  const restored = setup(flat, deposits, true);
  const gone: string[] = [];
  restoreGame(restored, data, hit => gone.push(hit.kind));
  assert.deepEqual(gone, ['rock']);
  const id = restored.units[1].id;
  assert.notEqual(farmer.id, id);
  assert.equal(restored.party.residents.get(id)!.inventory.backpack[0].definitionId, 'greenTunic');
  assert.equal(restored.party.gathering.info(id).amount, 11);
  assert.equal(restored.buildings[0].progress, b.progress);
  assert.equal(restored.worker(restored.buildings[0]), restored.units[0]);
  assert.deepEqual(a.env.free, restored.env.free);
  tick(restored, 90);
  assert.equal(restored.capacity, 8);
  assert.equal(restored.stock.get('food'), 14);
  assert.equal(restored.stock.get('stone'), 4);
  assert.throws(() => readSave('{"version":0}'));
  a.party.dispose();
  restored.party.dispose();
});

test('поселение вырастает с 5 до 30 жителей за счёт добычи и хозяйства на обычной карте', () => {
  const env = generateEnvironment({ ...settings, size: 1024 });
  assert.ok(new HallPlacement(env).found(0));
  const party = new Party(env, sampler(env), wardrobe, new T.MeshBasicMaterial(), markers(), [], true);
  const v = new Village(env, sampler(env), party);
  const queue: BuildingKind[] = [
    'house', 'farm', 'field', 'house', 'warehouse', 'house', 'lodge', 'house', 'quarry', 'house',
    'field', 'house', 'house', 'house', 'house',
  ];
  const resources = ['wood', 'food', 'stone', 'food', 'wood'] as const;
  const remaining = (hit: PropHit) => Math.min(16, hit.patch.remaining[hit.kind][hit.index]);
  try {
    // Раз в пять игровых секунд даём те же поручения, что доступны игроку.
    for (let t = 0; t < 900 && v.units.length < 30; t += 5) {
      const kind = queue[0];
      if (kind && v.available(plans[kind].cost)) {
        const builder = v.units.find(u => v.builder(u) && v.idle(u)) ??
          v.units.find(u => v.builder(u) && !v.jobs.has(u) && party.gathering.info(u.id).stage !== 'delivery');
        if (builder) {
          const placement = new SitePlacement(v, kind, env.start);
          const site = placement.confirm(0);
          assert.ok(site, kind + ' · ' + placement.current.issue);
          if (!v.build(site, builder.id)) queue.shift();
        }
      }
      if (v.units.length < v.capacity && v.stock.get('food') >= inviteCost)
        assert.equal(v.invite(builders[v.units.length % builders.length]), undefined);
      for (const [i, unit] of v.units.entries()) {
        if (!v.idle(unit) || (i >= 5 && v.units.length > 8)) continue;
        const targets = v.nearby(unit, env.hall!, [resources[i] ?? 'wood'], 90, 10);
        targets.sort((a, b) => remaining(b) - remaining(a)).some(hit => party.gathering.assign(unit, hit));
      }
      tick(v, 5);
    }
    assert.equal(v.units.length, 30);
    assert.equal(v.capacity, 32);
    assert.equal(v.buildings.filter(b => b.progress === 1).length, 15);
    assert.equal(new Set(v.units.map(u => u.id)).size, 30);
    tick(v, 2 * mealInterval);
    assert.equal(v.hungry, false);
    assert.ok(v.stock.get('food') >= v.units.length);
    assert.equal(v.buildings.filter(b => b.site.kind === 'field' && v.worker(b)).length, 2);
  } finally {
    party.dispose();
  }
});

const supplies: [PropKind, number, number, number][] = [
  ['pine', -15, -12, 300], ['rock', 14, -10, 90], ['berry', 13, -2, 100],
  ['clay', -13, -3, 25], ['ironOre', 18, -6, 12],
];

test('автопилот не засчитывает несуществующую переправу и выполняет остальные проекты', () => {
  const v = setup(flat, supplies);
  try {
    v.ai.setEnabled(true);
    until(v, () => v.buildings.filter(b => b.progress === 1).length === kinds.length - 1, 1500);
    tick(v, 20);
    assert.ok(!v.buildings.some(b => b.site.kind === 'bridge'));
    assert.equal(new Set(v.buildings.map(b => b.site.kind)).size, 11);
    assert.match(v.ai.goal, /переправ/);
  } finally { v.party.dispose(); }
});

test('автопилот получает глину для кирпича с другого берега только после завершения моста', () => {
  const river = (x: number, z: number) => z > 6 && z < 17 ? -1 : flat(x, z);
  const v = setup(river, supplies.map(item => item[0] === 'clay' ? ['clay', -6, 21, 25] : item));
  try {
    v.ai.setEnabled(true);
    until(v, () => v.buildings.some(b => b.site.kind === 'bridge' && b.progress === 1), 900);
    assert.equal(v.stock.get('clay'), 0);
    assert.equal(v.env.patches[0].remaining.clay[0], 25);
    until(v, () => v.buildings.some(b => b.site.kind === 'market' && b.progress === 1), 1000);
    assert.ok(v.env.patches[0].remaining.clay[0] <= 25 - 12);
    assert.equal(v.ai.enabled, true);
  } finally { v.party.dispose(); }
});

test('автопилот уважает ручную паузу и возобновляет стройку после смены поручения', () => {
  const v = setup();
  try {
    v.stock.set('wood', 20);
    v.stock.set('stone', 5);
    const b = build(v, 'house', 10, -5);
    v.pause(b);
    v.ai.setEnabled(true);
    tick(v, 8);
    assert.equal(b.progress, 0);
    assert.equal(v.worker(b), undefined);
    assert.equal(v.resume(b, v.units[0]), undefined);
    until(v, () => b.progress > .15);
    v.party.onCommand!(v.units[0]);
    finish(v, b);
    assert.equal(v.capacity, 8);
    assert.equal(v.stock.get('wood'), 0);
    assert.equal(v.stock.get('stone'), 0);
  } finally { v.party.dispose(); }
});

test('на стартовой поляне хватает места для дома и доступны материалы и еда на каждом типе карты', () => {
  for (const type of [0, 1, 2]) {
    const env = generateEnvironment({ ...settings, type });
    const at = sampler(env);
    assert.ok(new HallPlacement(env).found(0));
    const party = new Party(env, at, wardrobe, new T.MeshBasicMaterial(), markers(), [], true);
    const v = new Village(env, at, party);
    const placement = new SitePlacement(v, 'house', env.start);
    assert.ok(placement.confirm(0));
    for (const [i, res, target] of [[0, 'wood', 20], [1, 'food', 10], [2, 'stone', 5]] as const) {
      const options = v.nearby(v.units[i], env.start, [res], 80, 30);
      assert.ok(options.reduce((n, hit) => n + hit.patch.remaining[hit.kind][hit.index], 0) >= target, res);
    }
    party.dispose();
  }
});
