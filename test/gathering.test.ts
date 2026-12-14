import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { startingResidents } from '../src/core/StartingResidents.ts';
import { resourceKinds } from '../src/core/ResourceManager.ts';
import type { PropHit } from '../src/threeApp/interaction/PropPicking.ts';
import { clearDeposit, walkableGrid } from '../src/threeApp/terrain/Navigation.ts';
import { sourceResource } from '../src/threeApp/terrain/Resources.ts';
import { PROP_KINDS, type Patch, type PropKind } from '../src/threeApp/terrain/TerrainTypes.ts';
import { townHallAt } from '../src/threeApp/terrain/TownHall.ts';
import { cargoLimit, gatheringRate } from '../src/threeApp/units/Gathering.ts';
import { Party } from '../src/threeApp/units/Party.ts';
import { unitNames, type UnitName } from '../src/threeApp/units/Roster.ts';
import { Wardrobe } from '../src/threeApp/units/Wardrobe.ts';
import { GameClock, type GameSpeed } from '../src/threeApp/worker/GameClock.ts';

const file = await readFile(new URL('../src/assets/wardrobe.glb', import.meta.url));
const wardrobe = new Wardrobe(await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, ''));
const flat = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < 24 ? 2 : -1;
type Deposit = [PropKind, number, number?, number?, number?];

function setup(names: UnitName[], deposits: Deposit[], at = flat) {
  const patch = { x: -24, z: -24, remaining: {} } as Patch;
  for (const kind of PROP_KINDS) {
    const group = deposits.filter(s => s[0] === kind);
    patch[kind] = new Float32Array(group.flatMap(([, , x = 0, z = 6, scale = 1]) => [x, 2, z, scale, 0, 0]));
    patch.remaining[kind] = new Uint16Array(group.map(s => s[1]));
  }
  const target = (kind: PropKind, index = 0): PropHit => ({ patch, kind, index });
  const hall = townHallAt({ x: 0, z: -10 }, 0, at);
  const workers = names.map((name, i) => ({ name, x: (i - (names.length - 1) / 2) * 2, z: 0, y: 2 }));
  const env = {
    size: 48, step: 1, start: { workers, yaw: 0 }, hall,
    patches: [patch], free: walkableGrid(48, at, [patch], hall),
  };
  const markers = { selection: { value: new T.Vector3() }, destination: { value: new T.Vector3() } };
  const party = new Party(env, at, wardrobe, new T.MeshBasicMaterial({ side: T.DoubleSide }), markers);
  const { gathering, units } = party;
  const until = (condition: () => boolean) => {
    for (let i = 0; i < 7200 && !condition(); i++) party.update(1 / 60);
    assert.ok(condition(), JSON.stringify(units.map(u => gathering.info(u.id))));
  };
  const ray = (x: number, z: number) => new T.Raycaster(new T.Vector3(x, 8, z), new T.Vector3(0, -1, 0));
  return { party, env, patch, target, ray, units, gathering, stock: gathering.stock, until };
}

test('бонус профессии 50% применяется к скорости добычи, сила и ловкость учитываются отдельно', () => {
  const { Boris, Daria, Prokhor, Yaroslav } = startingResidents;
  for (const kind of resourceKinds) {
    const specialist = kind === 'wood' ? Boris : kind === 'food' ? Daria : Prokhor;
    const base = { stats: specialist.stats, profession: Yaroslav.profession };
    assert.equal(gatheringRate(specialist, kind), 1.5 * gatheringRate(base, kind));
    assert.equal(gatheringRate({ ...base, profession: 'swordsman' }, kind), gatheringRate(base, kind));
  }
  assert.ok(cargoLimit(Boris) > cargoLimit(Daria));
  const stronger = { ...Yaroslav, stats: { ...Yaroslav.stats, strength: 10 } };
  assert.ok(gatheringRate(stronger, 'wood') > gatheringRate(Yaroslav, 'wood'));
  assert.equal(gatheringRate(stronger, 'food'), gatheringRate(Yaroslav, 'food'));
  assert.ok(gatheringRate(Yaroslav, 'food') > gatheringRate({ ...Yaroslav, stats: Boris.stats }, 'food'));
});

for (const name of unitNames) {
  test(name + ' · каждый источник, временные инструменты и доставка без изменения инвентаря', () => {
    for (const kind of PROP_KINDS) {
      const { party, patch, target, units: [unit], gathering, stock, until } = setup([name], [[kind, 3]]);
      const resource = sourceResource[kind];
      const resident = party.residents.get(unit.id)!;
      const original = unit.look.key;
      const updates: number[] = [];
      stock.onChange = (k, n) => { assert.equal(k, resource); updates.push(n); };
      assert.ok(gathering.assign(unit, target(kind)));
      assert.equal(gathering.info(unit.id).stage, 'approach');
      until(() => unit.work === resource);
      assert.equal(patch.remaining[kind][0], 3);
      assert.equal(unit.look.work, resource === 'food' ? 'pick' : resource === 'wood' ? 'chop' : 'mine');
      const props = unit.look.parts.filter(part => part.includes('_Prop'));
      assert.deepEqual(props, resource === 'food' ? [] : [resource === 'wood' ? 'M_PropL_Boris' : 'M_PropL_Prokhor']);
      const hand = unit.mesh.skeleton.bones.find(b => b.name.endsWith('Hand_L'))!;
      const position = hand.getWorldPosition(new T.Vector3());
      for (let i = 0; i < 25; i++) party.update(1 / 60);
      assert.ok(hand.getWorldPosition(new T.Vector3()).distanceTo(position) > .01);
      until(() => gathering.info(unit.id).amount === 1);
      assert.equal(patch.remaining[kind][0], 2);
      assert.equal(stock.get(resource), 0);
      until(() => gathering.info(unit.id).stage === 'delivery');
      assert.equal(patch.remaining[kind][0], 0);
      assert.equal(gathering.info(unit.id).amount, 3);
      assert.equal(stock.get(resource), 0);
      assert.equal(unit.look.key, original);
      assert.equal(party.residents.get(unit.id), resident);
      until(() => stock.get(resource) > 0);
      assert.equal(gathering.info(unit.id).amount, 0);
      assert.equal(gathering.info(unit.id).stage, 'finished');
      assert.equal(gathering.assign(unit, target(kind)), false);
      assert.deepEqual(updates, [3]);
      party.dispose();
    }
  });
}

test('пятеро у одного дерева делят последние единицы и разгружаются без дублирования', () => {
  const { party, units, target, patch, gathering, stock, until } = setup(unitNames, [['pine', 24, 0, 6, 10]]);
  const depleted: string[] = [];
  gathering.onDepleted = t => depleted.push(t.kind);
  for (const unit of units) assert.ok(gathering.assign(unit, target('pine')), unit.name);
  const places = units.map(unit => unit.path.at(-1)!);
  for (const p of places)
    for (const q of places) if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= .7);
  until(() => {
    const total = units.reduce((sum, u) => sum + gathering.info(u.id).amount, stock.get('wood'));
    assert.equal(total + patch.remaining.pine[0], 24);
    return total === 24;
  });
  assert.deepEqual(depleted, ['pine']);
  until(() => stock.get('wood') === 24);
  for (const unit of units) assert.equal(gathering.info(unit.id).amount, 0);
  party.dispose();
});

test('ожидаемый груз ограничен остатком общей залежи и учитывается только до разгрузки', () => {
  const { party, target, units: [a, b], gathering, stock, until } = setup(['Miner', 'Farmer'], [['clay', 18]]);
  try {
    assert.ok(gathering.assign(a, target('clay')));
    assert.equal(gathering.incoming('clay'), cargoLimit(startingResidents.Prokhor));
    assert.equal(gathering.unload(a), false);
    assert.equal(gathering.info(a.id).stage, 'approach');
    assert.ok(gathering.claimed(target('clay')));
    // Совместная добыча по прямому приказу игрока остаётся доступной.
    assert.ok(gathering.assign(b, target('clay')));
    assert.equal(gathering.incoming('clay'), 18);
    until(() => {
      assert.equal(stock.get('clay') + gathering.incoming('clay'), 18);
      return stock.get('clay') === 18;
    });
    assert.equal(gathering.claimed(target('clay')), false);
  } finally { party.dispose(); }
});

test('занятый вход не блокирует доставку, путь всё равно проходит по суше', () => {
  const at = (x: number, z: number) => z === -2 && x !== 0 && x !== 1 ? -1 : flat(x, z);
  const { party, env, units: [carrier, other, guard], target, gathering, stock, until } =
    setup(['Farmer', 'Archer', 'Miner'], [['berry', 5]], at);
  assert.ok(gathering.assign(carrier, target('berry')));
  until(() => !!carrier.work);
  // Между кустом и крыльцом остаётся единственная сухая клетка в ширину.
  other.path = [{ x: .5, z: -2 }];
  guard.path = [env.hall.entrance];
  until(() => gathering.info(carrier.id).stage === 'delivery');
  assert.notDeepEqual(carrier.path.at(-1), env.hall.entrance);
  until(() => {
    const { x, z } = carrier.position;
    if (z >= -3 && z < -1) assert.ok(x >= 0 && x < 1);
    return stock.get('food') === 5;
  });
  party.dispose();
});

test('повторный приказ не сбрасывает замах, пустая цель не отменяет доставку', () => {
  const { party, units: [unit], target, gathering, stock, ray, until } = setup(['Archer'], [['birch', 1]]);
  party.root.updateMatrixWorld(true);
  party.click(ray(0, 0), 'select');
  const tree = () => target('birch');
  assert.ok(party.click(ray(0, 6), 'command', tree));
  until(() => !!unit.work);
  party.update(.4);
  const phase = unit.walk.time;
  assert.ok(phase > 0);
  assert.ok(party.click(ray(0, 6), 'command', tree));
  assert.equal(unit.walk.time, phase);
  until(() => gathering.info(unit.id).stage === 'delivery');
  const path = unit.path;
  assert.equal(party.click(ray(0, 6), 'command', tree), false);
  assert.equal(party.rejection, 'empty');
  assert.equal(unit.path, path);
  until(() => stock.get('wood') === 1);
  party.dispose();
});

test('после полного груза житель возвращается, затем ищет доступное дерево другого вида', () => {
  const bank = (x: number, z: number) => x === 3 ? -1 : flat(x, z);
  const { party, units: [unit], target, patch, gathering, stock, until } =
    setup(['Farmer'], [['pine', 13], ['pine', 4, 6, 6], ['birch', 2, -8, 6], ['birch', 2, -21, -11]], bank);
  const loads: number[] = [];
  stock.onChange = (_, n) => loads.push(n);
  assert.ok(gathering.assign(unit, target('pine')));
  until(() => gathering.info(unit.id).stage === 'finished' || gathering.info(unit.id).stage === 'unreachable');
  assert.deepEqual(loads, [11, 13, 15]);
  assert.deepEqual([...patch.remaining.pine], [0, 4]);
  assert.deepEqual([...patch.remaining.birch], [0, 2]);
  party.dispose();
});

test('касание, осмотр, смена одежды, прерывание и ручная разгрузка у ратуши', () => {
  const { party, units: [unit], ray, target, patch, gathering, stock, until } = setup(['Archer'], [['berry', 13]]);
  const select = () => {
    party.root.updateMatrixWorld(true);
    assert.ok(party.click(ray(unit.position.x, unit.position.z), 'tap'));
    assert.equal(party.selected, unit);
  };
  select();
  assert.ok(party.click(ray(0, 6), 'tap', () => target('berry')));
  assert.equal(party.selected, unit);
  assert.ok(party.click(ray(0, 6), 'select', () => target('berry')));
  assert.equal(party.selected, null);
  until(() => gathering.info(unit.id).amount === 2);
  const bow = party.residents.get(unit.id)!.inventory.equipment.handR!;
  assert.ok(party.residents.change(unit.id, { type: 'unequip', itemId: bow.id }).ok);
  unit.release();
  until(() => gathering.info(unit.id).amount === 3);
  assert.equal(unit.model, undefined);
  select();
  assert.equal(party.click(ray(4, 4), 'command'), true);
  assert.equal(unit.work, undefined);
  assert.ok(!unit.look.parts.includes('M_PropR_Yaroslav'));
  until(() => !unit.path.length);
  assert.equal(gathering.info(unit.id).amount, 3);
  assert.equal(patch.remaining.berry[0], 10);
  assert.equal(stock.get('food'), 0);
  assert.ok(party.click(ray(0, -10), 'command', () => 'hall'));
  until(() => stock.get('food') === 3);
  assert.equal(gathering.info(unit.id).stage, undefined);
  assert.equal(gathering.info(unit.id).amount, 0);
  party.dispose();
});

test('недоступная цель сохраняет приказ, перед сменой ресурса житель сдаёт прежний груз', () => {
  const bank = (x: number, z: number) => x === 8 ? -1 : flat(x, z);
  const { party, units: [unit], target, patch, gathering, stock, until } =
    setup(['Swordsman'], [['gold', 13], ['clay', 5, 13, 1], ['ironOre', 3, -6, 2]], bank);
  assert.ok(gathering.assign(unit, target('gold')));
  until(() => gathering.info(unit.id).amount === 2);
  assert.equal(gathering.assign(unit, target('clay')), false);
  assert.equal(unit.work, 'gold');
  assert.ok(gathering.assign(unit, target('ironOre')));
  assert.equal(gathering.info(unit.id).stage, 'delivery');
  until(() => stock.get('gold') === 2);
  assert.equal(patch.remaining.gold[0], 11);
  assert.equal(patch.remaining.ironOre[0], 3);
  until(() => stock.get('ironOre') === 3);
  assert.equal(stock.get('gold'), 2);
  party.dispose();
});

test('исчезновение залежи учитывает берег, соседний валун и площадку ратуши', () => {
  const at = (x: number, z: number) => x === 2 ? -1 : flat(x, z);
  const { party, env, patch } = setup([], [['rock', 3, 0, -6, 3], ['rock', 2, -2, -5]], at);
  const before = env.free.slice();
  patch.remaining.rock[0] = 0;
  clearDeposit(env, at, patch, 'rock', 0);
  assert.notDeepEqual(env.free, before);
  assert.deepEqual(env.free, walkableGrid(env.size, at, env.patches, env.hall));
  party.dispose();
});

test('ускорение меняет число шагов, сохраняя их длительность и накопленную долю', () => {
  const clock = new GameClock();
  let steps = 0;
  const step = (dt: number) => {
    assert.equal(dt, 1 / 60);
    steps++;
    return true;
  };
  clock.start(0);
  clock.advance(10, step);
  assert.equal(steps, 0);
  clock.cycleSpeed();
  clock.advance(15, step);
  assert.equal(steps, 1);
  let now = 15, expected = 1;
  for (const speed of [2, 4, 8, 1]) {
    assert.equal(clock.speed, speed);
    now += 1000;
    expected += speed * 60;
    clock.advance(now, step);
    assert.equal(steps, expected);
    clock.cycleSpeed();
  }
});

test('одинаковая добыча при разных FPS, ускорении и паузе в меню, в том числе без скелета', () => {
  function run(fps: number, pause: boolean, speed: GameSpeed = 1) {
    const { party, units: [unit], gathering, target, patch, stock } = setup(['Miner'], [['clay', 90]]);
    assert.ok(gathering.assign(unit, target('clay')));
    if (pause) unit.release();
    const clock = new GameClock(speed);
    const step = (dt: number) => party.update(dt);
    clock.start(0);
    let offset = 0;
    for (let i = 1; i <= 60 * fps / speed; i++) {
      const now = i * 1000 / fps;
      clock.advance(now + offset, step);
      if (pause && i === 6 * fps) {
        clock.pause();
        offset = 25000;
        assert.equal(clock.advance(now + offset, step), false);
        clock.start(now + offset);
      }
    }
    const result = [unit.position.clone(), patch.remaining.clay[0], gathering.info(unit.id), stock.get('clay')];
    assert.ok(stock.get('clay') >= 14);
    party.dispose();
    return result;
  }
  const reference = run(60, false);
  assert.deepEqual(run(30, true), reference);
  assert.deepEqual(run(4, true), reference);
  assert.deepEqual(run(4, true, 8), reference);
});
