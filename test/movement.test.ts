import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { ClickAction } from '../src/threeApp/interaction/InputManager.ts';
import { sampler } from '../src/threeApp/terrain/Terrain.ts';
import { terrainHit, walkableGrid, findPath } from '../src/threeApp/terrain/Navigation.ts';
import { Party } from '../src/threeApp/units/Party.ts';
import { Wardrobe } from '../src/threeApp/units/Wardrobe.ts';
import type { UnitName } from '../src/threeApp/units/Roster.ts';

test('picking hits the first hillside, including the split inside a terrain cell', () => {
  const grid = { size: 4, cells: 2, step: 2, values: [0, 0, 0, 0, 4, 0, 0, 0, 0] };
  const at = sampler(grid);
  const hit = terrainHit(new T.Ray(new T.Vector3(-3, 2, 0), new T.Vector3(1, 0, 0)), grid, at);
  assert.deepEqual(hit, { x: -1, z: 0, distance: 2 });
  const down = new T.Ray(new T.Vector3(0.5, 5, 0.25), new T.Vector3(0, -1, 0));
  assert.equal(terrainHit(down, grid, at)?.distance, 5 - at(0.5, 0.25));
  assert.equal(
    terrainHit(down, grid, () => -1),
    null
  );
  assert.equal(terrainHit(new T.Ray(down.origin, new T.Vector3(0, 1, 0)), grid, at), null);
});

const flat = (x: number, z: number) => (Math.max(Math.abs(x), Math.abs(z)) >= 8 ? -1 : 2);
const empty = { pine: [], birch: [], rock: [], berry: [], clay: [], ironOre: [], gold: [] };
test('routes go around obstacles, preserve the exact endpoint and reject disconnected land', () => {
  const from = { x: -3, z: 0.25 },
    to = { x: 3.27, z: 0.25 };
  const map = { size: 16, free: walkableGrid(16, flat, []) };
  assert.deepEqual(findPath(map, from, to), [to]);
  const other = { x: 0, z: 0.25 };
  const detour = findPath(map, from, to, [other]);
  assert.ok(detour && detour.length > 1);
  assert.deepEqual(detour.at(-1), to);
  assert.equal(findPath(map, from, other, [other]), null);
  assert.deepEqual(findPath(map, from, to), [to]);
  for (const kind of Object.keys(empty)) {
    map.free = walkableGrid(16, flat, [{ ...empty, [kind]: [0, 2, 0, 1, 0, 0] }]);
    const path = findPath(map, from, to);
    assert.ok(path && path.length > 1);
    assert.equal(findPath(map, from, other), null);
  }
  map.free = walkableGrid(16, (x, z) => (x === 0 ? -1 : flat(x, z)), []);
  assert.equal(findPath(map, from, to), null);
  assert.equal(findPath(map, from, { x: 9, z: 0 }), null);
});

async function setupParty(names: UnitName[] = ['Archer', 'Woodcutter', 'Farmer', 'Miner', 'Swordsman']) {
  const file = await readFile(new URL('../src/assets/wardrobe.glb', import.meta.url));
  const models = await new GLTFLoader().parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.length),
    ''
  );
  const at = (x: number, z: number) => flat(x, z) + x * 0.05;
  const workers = names.map((name, i) => {
    const x = (i - 2) * 2;
    return { name, x, y: at(x, 0), z: 0 };
  });
  const env = {
    size: 16, step: 1, free: walkableGrid(16, at, []), start: { workers, yaw: 0 }, patches: [],
    hall: { x: 1, y: 2, z: -3.7, yaw: 0, entrance: { x: 1, z: 2 } },
  };
  const uniforms = { selection: { value: new T.Vector3() }, destination: { value: new T.Vector3() } };
  const party = new Party(env, at, new Wardrobe(models), new T.MeshBasicMaterial({ side: T.DoubleSide }), uniforms);
  const click = (x: number, z: number, action: ClickAction = 'tap') => {
    party.root.updateMatrixWorld(true);
    return party.click(new T.Raycaster(new T.Vector3(x, 7, z), new T.Vector3(0, -1, 0)), action);
  };
  return { party, click, uniforms, at, env };
}

test('на пустой карте отряд создаётся один раз после выбора стартовых позиций', async () => {
  const { party, click, env, at } = await setupParty([]);
  assert.equal(party.residents.size, 0);
  assert.equal(party.root.children.length, 0);
  const names: UnitName[] = ['Archer', 'Woodcutter', 'Farmer', 'Miner', 'Swordsman'];
  env.start.workers = names.map((name, i) => ({ name, x: i - 2, z: 2, y: at(i - 2, 2) }));
  party.spawnInitialParty();
  party.spawnInitialParty();
  assert.equal(party.residents.size, 5);
  assert.equal(party.units.length, 5);
  click(0, 2, 'select');
  assert.equal(party.selected?.name, 'Farmer');
  party.dispose();
});

test('два лесоруба используют общую геометрию, сохраняя личные вещи, позу и маршрут', async () => {
  const { party, click } = await setupParty(['Woodcutter', 'Woodcutter']);
  const [first, second] = party.units;
  const { residents } = party;
  assert.notEqual(first.id, second.id);
  assert.equal(first.mesh.geometry, second.mesh.geometry);
  assert.equal(first.mesh.material, second.mesh.material);
  assert.notEqual(first.mesh.skeleton, second.mesh.skeleton);
  assert.notEqual(first.mesh.skeleton.bones[0], second.mesh.skeleton.bones[0]);
  const neighbor = residents.get(second.id);
  click(-4, 0, 'select');
  click(-4, 3, 'command');
  party.update(0.08);
  const time = first.walk.time;
  const path = structuredClone(first.path);
  const { mesh, outfit } = first;
  const { geometry, skeleton } = mesh;
  assert.ok(time > 0 && path.length > 0);
  const added = residents.change(first.id, { type: 'add', definitionId: 'workBoots' });
  assert.ok(added.ok);
  assert.equal(first.outfit, outfit);
  assert.ok(residents.change(first.id, { type: 'equip', itemId: added.itemId }).ok);
  assert.notEqual(first.mesh.geometry, geometry);
  assert.equal(first.outfit.portraitKey, outfit.portraitKey);
  assert.equal(second.mesh.geometry, geometry);
  assert.equal(first.mesh, mesh);
  assert.equal(first.mesh.skeleton, skeleton);
  assert.equal(first.walk.time, time);
  assert.deepEqual(first.path, path);
  assert.equal(party.selected, first);
  click(-2, 0, 'select');
  assert.equal(party.selected, second);
  assert.equal(residents.get(second.id), neighbor);
  assert.equal(second.walk.time, 0);
  party.deselect();
  party.update(0.08);
  assert.ok(first.walk.time > time);
  assert.equal(residents.get(first.id)!.inventory.equipment.shoes?.id, added.itemId);
  party.dispose();
});

test('смена позы руки или подола на ходу сохраняет цель, фазу шага и положение ног', async () => {
  const { party, click } = await setupParty(['Woodcutter', 'Farmer']);
  const { residents } = party;
  for (const [index, unit] of party.units.entries()) {
    const x = unit.rig.position.x;
    click(x, 0, 'select');
    click(x, 3, 'command');
    for (let i = 0; i < 6; i++) party.update(0.05);
    const { handL, bottom } = residents.get(unit.id)!.inventory.equipment;
    const item = index === 0 ? handL! : bottom!;
    const { mesh, walk, mixer, path, outfit } = unit;
    const time = walk.time;
    const foot = mesh.skeleton.bones.find((bone) => bone.name.endsWith('Foot_R'))!;
    const rotation = foot.quaternion.clone();
    assert.ok(residents.change(unit.id, { type: 'unequip', itemId: item.id }).ok);
    assert.equal(unit.path, path);
    assert.equal(party.selected, unit);
    assert.equal(unit.mixer, mixer);
    assert.notEqual(unit.walk, walk);
    assert.equal(unit.walk.time, time);
    assert.equal(unit.walk.weight, unit.weight);
    assert.ok(rotation.angleTo(foot.quaternion) < 0.001);
    if (index === 1) assert.equal(unit.walk.getClip().name, 'FemaleWalk');
    assert.ok(residents.change(unit.id, { type: 'equip', itemId: item.id }).ok);
    assert.equal(unit.outfit, outfit);
    assert.equal(unit.walk.time, time);
    assert.ok(rotation.angleTo(foot.quaternion) < 0.001);
    assert.equal(mixer.stats.actions.inUse, 1);
  }
  party.dispose();
});

test('причёска и борода меняются независимо от экипировки и восстанавливаются после снятия шлема', async () => {
  const { party } = await setupParty(['Miner', 'Farmer']);
  const { residents } = party;
  const [miner, farmer] = party.units;
  const original = residents.get(miner.id)!;
  const { outfit, walk } = miner;
  assert.ok(residents.restyle(miner.id, { hair: 'Boris', beard: null }, original.version).ok);
  assert.equal(miner.walk, walk);
  assert.notEqual(miner.outfit.portraitKey, outfit.portraitKey);
  assert.ok(miner.outfit.key.includes('M_UnderHat_Boris'));
  assert.ok(!miner.outfit.key.includes('M_Beard_'));
  const changed = residents.get(miner.id)!;
  assert.equal(changed.inventory, original.inventory);
  assert.equal(changed.stats, original.stats);
  assert.deepEqual(residents.restyle(miner.id, original.appearance, original.version), {
    ok: false, reason: 'staleVersion',
  });
  const hat = original.inventory.equipment.head!;
  assert.ok(residents.change(miner.id, { type: 'unequip', itemId: hat.id }).ok);
  assert.ok(miner.outfit.key.includes('M_Hair_Boris'));
  assert.ok(residents.change(miner.id, { type: 'equip', itemId: hat.id }).ok);
  assert.ok(residents.restyle(miner.id, original.appearance, residents.get(miner.id)!.version).ok);
  assert.equal(miner.outfit, outfit);
  assert.deepEqual(residents.restyle(farmer.id, { hair: 'Daria', beard: 'Ratmir' }, 0), {
    ok: false, reason: 'invalidStyle',
  });
  assert.equal(residents.get(farmer.id)!.version, 0);
  party.dispose();
});

test('приказ по видимой ратуше ведёт ко входу, рельеф перед зданием перекрывает его', async () => {
  const { party, click } = await setupParty();
  click(0, 0, 'select');
  const ray = new T.Raycaster(new T.Vector3(0, 7, 4), new T.Vector3(0, -1, 0));
  const hall = (distance: number) => (limit: number) => distance <= limit ? 'hall' as const : null;
  party.click(ray, 'command', hall(3));
  assert.deepEqual(party.selected!.path.at(-1), { x: 1, z: 2 });
  party.click(ray, 'command', hall(6));
  assert.deepEqual(party.selected!.path.at(-1), { x: 0, z: 4 });
  party.dispose();
});

test('ЛКМ по земле снимает выделение и сохраняет маршрут, заданный ПКМ', async () => {
  const { party, click, uniforms } = await setupParty();
  const farmer = party.units[2];
  click(0, 0, 'command');
  assert.equal(party.selected, null);
  click(0, 0, 'select');
  assert.equal(party.selected, farmer);
  click(0, 3, 'command');
  assert.deepEqual(farmer.path.at(-1), { x: 0, z: 3 });
  party.update(0.05);
  click(1, 2, 'command');
  assert.equal(click(2, 0, 'command'), false, 'точка занята другим персонажем');
  assert.equal(party.selected, farmer);
  assert.deepEqual(farmer.path.at(-1), { x: 1, z: 2 });
  assert.equal(uniforms.destination.value.z, 1);

  click(0, -3, 'select');
  assert.equal(party.selected, null);
  assert.equal(uniforms.selection.value.z, 0);
  assert.equal(uniforms.destination.value.z, 0);
  click(0, -3, 'command');
  for (let n = 0; n < 100; n++) party.update(0.03);
  assert.equal(farmer.rig.position.x, 1);
  assert.equal(farmer.rig.position.z, 2);
  party.dispose();
});

test('ЛКМ сразу выбирает другого персонажа, повторный клик снимает выделение', async () => {
  const { party, click, uniforms } = await setupParty();
  const [, , farmer, miner] = party.units;
  click(0, 0, 'select');
  click(0, 3, 'command');
  click(2, 0, 'select');
  assert.equal(party.selected, miner);
  assert.equal(uniforms.selection.value.x, miner.rig.position.x);
  assert.equal(uniforms.destination.value.z, 0);
  click(2, 3, 'command');
  assert.deepEqual(miner.path.at(-1), { x: 2, z: 3 });
  assert.deepEqual(farmer.path.at(-1), { x: 0, z: 3 });
  click(2, 0, 'select');
  assert.equal(party.selected, null);
  party.dispose();
});

test('one selected worker can be redirected, walks on the terrain and returns to idle', async () => {
  const { party, click, uniforms, at } = await setupParty();
  const [, wood, farmer, miner] = party.units;
  click(-2, 0);
  assert.equal(party.selected, wood);
  click(0, 0);
  assert.equal(party.selected, farmer);
  click(0, 3);
  party.update(0.05);
  assert.ok(farmer.weight > 0 && farmer.rig.position.z > 0 && farmer.rig.position.z < 3);
  click(0.92, 2.1);
  assert.equal(click(7.5, 2), false);
  assert.equal(farmer.path.at(-1)?.x, 0.92);
  click(2, 0);
  assert.equal(party.selected, miner);
  for (let n = 0; n < 100; n++) {
    party.update(0.03);
    const p = farmer.rig.position;
    assert.equal(p.y, at(p.x, p.z) - 0.018);
  }
  assert.equal(farmer.rig.position.x, 0.92);
  assert.equal(farmer.rig.position.z, 2.1);
  assert.equal(farmer.weight, 0);
  assert.equal(wood.rig.position.x, -2);
  assert.equal(miner.rig.position.x, 2);
  click(2, 0);
  assert.equal(party.selected, null);
  assert.equal(uniforms.selection.value.z, 0);
  party.dispose();
});

test('ЛКМ открывает осмотр без отмены маршрута, касание без выделения тоже открывает осмотр', async () => {
  const { party, click, uniforms } = await setupParty();
  const ray = new T.Raycaster(new T.Vector3(2, 7, 0), new T.Vector3(0, -1, 0));
  for (const action of ['select', 'tap'] as const) {
    click(0, 0, action);
    const worker = party.selected!;
    click(0, 3, action === 'select' ? 'command' : 'tap');
    if (action === 'tap') party.deselect();
    let inspected = false;
    party.click(ray, action, (limit) => {
      assert.ok(limit > 0 && limit < 4, 'луч ограничен персонажем перед точкой на земле');
      return 'hall';
    }, target => { inspected = target === 'hall'; });
    assert.ok(inspected);
    assert.equal(party.selected, null);
    assert.deepEqual(worker.path.at(-1), { x: 0, z: 3 });
    assert.equal(uniforms.selection.value.z, 0);
  }
  party.dispose();
});

test('the archer and swordsman follow independent orders while the workers stay still', async () => {
  const { party, click } = await setupParty();
  const [archer, wood, farmer, miner, swordsman] = party.units;
  for (const [unit, x] of [
    [archer, -4],
    [swordsman, 4],
  ] as const) {
    click(x, 0);
    assert.equal(party.selected, unit);
    assert.ok(click(x, 3));
  }
  for (let i = 0; i < 20; i++) party.update(0.03);
  for (const unit of [archer, swordsman]) {
    assert.ok(unit.rig.position.z > 0 && unit.rig.position.z < 3);
    assert.ok(unit.walk.time > 0 && unit.weight > 0);
  }
  assert.equal(party.selected, swordsman);
  for (let i = 0; i < 60; i++) party.update(0.03);
  for (const unit of [archer, swordsman]) {
    assert.equal(unit.rig.position.z, 3);
    assert.equal(unit.weight, 0);
  }
  for (const unit of [wood, farmer, miner]) assert.equal(unit.rig.position.z, 0);
  party.dispose();
});
