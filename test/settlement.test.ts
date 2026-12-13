import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readSettlement } from '../src/core/Benchmark.ts';
import { Residents } from '../src/core/Residents.ts';
import { startingResidents } from '../src/core/StartingResidents.ts';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { sampler } from '../src/threeApp/terrain/Terrain.ts';
import { counters, FrameWindow } from '../src/threeApp/benchmark/Metrics.ts';
import { Patrols, settlement } from '../src/threeApp/benchmark/SettlementScenario.ts';
import { Party } from '../src/threeApp/units/Party.ts';
import { DistantUnits } from '../src/threeApp/units/DistantUnits.ts';
import { sharedUniforms, type Textures } from '../src/threeApp/scene/Materials.ts';
import { detailLevel, poseRows } from '../src/threeApp/units/UnitLOD.ts';
import { Wardrobe } from '../src/threeApp/units/Wardrobe.ts';

async function load(suffix = '') {
  const b = await readFile(new URL('../src/assets/wardrobe' + suffix + '.glb', import.meta.url));
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
}

const library = await load();
const variants = await Promise.all([load('-lod1'), load('-lod2')]);
const seed = 24178;
const env = generateEnvironment({ seed, size: 1024, type: 0 }, 'benchmark');
const at = sampler(env);
const cell = ({ x, z }: { x: number; z: number }) =>
  env.free[(Math.floor(z) + env.size / 2) * env.size + Math.floor(x) + env.size / 2];

test('параметр bench только для заданных размеров, без изменения пятёрки и проходимости', () => {
  for (const search of ['', '?bench', '?bench=1001', '?bench=-5', '?bench=1e3']) {
    assert.equal(readSettlement(search), undefined);
  }
  const start = structuredClone(env.start), free = env.free.slice();
  assert.equal(start.workers.length, 5);
  for (const n of [5, 100, 500, 1000]) {
    const options = readSettlement('?bench=' + n)!;
    const spawns = settlement(env, options, seed);
    assert.equal(spawns.length, n - 5);
    assert.deepEqual(spawns, settlement(env, options, seed));
    assert.equal(new Set(spawns.map(p => p.x + '/' + p.z)).size, spawns.length);
    for (const p of spawns) {
      assert.ok(cell(p));
      assert.equal(p.y, at(p.x, p.z));
      assert.ok(Math.hypot(p.x - start.x, p.z - start.z) <= 50);
    }
  }
  const spread = settlement(env, readSettlement('?bench=500&placement=spread')!, seed);
  assert.ok(spread.every(p => cell(p)));
  assert.ok(spread.some(p => Math.hypot(p.x - start.x, p.z - start.z) > 250));
  assert.deepEqual(env.start, start);
  assert.deepEqual(env.free, free);
});

test('три сценария дают 5, 80 или 1000 совместимых сборок с личным имуществом', () => {
  const wardrobe = new Wardrobe(library);
  for (const [variety, count] of [['repeat', 5], ['mixed', 80], ['unique', 1000]] as const) {
    const residents = new Residents(wardrobe.available);
    const options = readSettlement('?bench=1000&variety=' + variety)!;
    const spawns = settlement(env, options, seed);
    const seeds = [...Object.values(startingResidents), ...spawns.map(s => s.seed)];
    const ids = seeds.map(s => residents.create(s));
    const people = ids.map(id => residents.get(id)!);
    assert.equal(new Set(ids).size, 1000);
    assert.equal(new Set(people.map(u => u.inventory.equipment.top!.id)).size, 1000);
    assert.equal(new Set(people.map(u => wardrobe.describe(u).key)).size, count);
    assert.equal(wardrobe.stats().active, 0);
  }
});

test('оба LOD сохраняют все детали, цвета, маски, веса и порядок 25 костей', () => {
  const wardrobe = new Wardrobe(library);
  const counts = [0, 0, 0];
  const residents = new Residents();
  for (const [i, gltf] of [library, ...variants].entries()) {
    const meshes = new Map<string, T.SkinnedMesh>();
    gltf.scene.traverse(obj => {
      if (obj instanceof T.SkinnedMesh) meshes.set(obj.name, obj);
    });
    assert.equal(meshes.size, 88);
    for (const key of wardrobe.available) {
      const source = library.scene.getObjectByName(key) as T.SkinnedMesh;
      const mesh = meshes.get(key)!;
      const a = mesh.geometry.attributes;
      assert.ok(a.position.count && a.color && a.skinIndex && a.skinWeight && mesh.geometry.index?.count, key);
      assert.equal(!!a._skin, !!source.geometry.attributes._skin, key);
      assert.equal(mesh.skeleton.bones.length, 25);
      assert.deepEqual(mesh.skeleton.bones.map(b => b.name), source.skeleton.bones.map(b => b.name));
      mesh.skeleton.boneInverses.forEach((inv, j) => {
        assert.ok(inv.elements.every((v, k) => Math.abs(v - source.skeleton.boneInverses[j].elements[k]) < 0.00001), key);
      });
      const w = new T.Vector4();
      for (let k = 0; k < a.position.count; k++) {
        w.fromBufferAttribute(a.skinWeight as T.BufferAttribute, k);
        assert.ok(Math.abs(w.x + w.y + w.z + w.w - 1) < 0.0001, key);
      }
    }
    for (const template of Object.values(startingResidents)) {
      const look = wardrobe.describe(residents.get(residents.create(template))!);
      for (const key of look.parts) counts[i] += meshes.get(key)!.geometry.index!.count / 3;
    }
  }
  assert.deepEqual(counts, [62942, 19730, 4038]);
});

test('переходы LOD имеют запас, а интерполяция шага замыкается и учитывает остановку', () => {
  assert.equal(detailLevel(99, 0), 0);
  assert.equal(detailLevel(99, 1), 1);
  assert.equal(detailLevel(29, 1), 1);
  assert.equal(detailLevel(29, 2), 2);
  assert.equal(detailLevel(150, 2), 0);
  assert.equal(detailLevel(8, 0), 2);
  const rows = new Float32Array(3);
  poseRows(25, 23.5 / 24, 1, rows, 0);
  assert.deepEqual([...rows], [49, 26, 0.5]);
  poseRows(25, 0.25, 0.5, rows, 0);
  assert.deepEqual([...rows], [25, 32, 0.5]);
});

test('матрицы дальних поз совпадают с индивидуальными скелетами в покое и на 24 кадрах', () => {
  const wardrobe = new Wardrobe(library), residents = new Residents();
  const paint = new T.MeshBasicMaterial();
  for (const seed of Object.values(startingResidents)) {
    const model = wardrobe.create(residents.get(residents.create(seed))!, paint);
    const poses = wardrobe.bake(model.outfit);
    assert.equal(poses.length, 25 * 25 * 16);
    for (let i = 0; i <= 24; i++) {
      model.walk.setEffectiveWeight(i ? 1 : 0);
      model.mixer.setTime(i ? (i - 1) / 24 : 0);
      model.rig.updateMatrixWorld(true);
      model.mesh.skeleton.update();
      const matrices = model.mesh.skeleton.boneMatrices!;
      assert.ok(matrices.every((n, k) => Math.abs(n - poses[i * 400 + k]) < 0.00001));
    }
    wardrobe.dispose(model);
  }
  wardrobe.clearUnused();
  paint.dispose();
});

test('автоматические маршруты воспроизводимы, ручной приказ сохраняется при освобождении модели', () => {
  const wardrobe = new Wardrobe(library);
  const uniforms = { selection: { value: new T.Vector3() }, destination: { value: new T.Vector3() } };
  const party = new Party(env, at, wardrobe, new T.MeshBasicMaterial(), uniforms,
    settlement(env, readSettlement('?bench=100')!, seed), true);
  const patrols = new Patrols(party, env, seed);
  const [first, , , , , custom] = party.units;
  assert.equal(first.initialPortrait, first.look.portraitKey);
  assert.notEqual(custom.initialPortrait, custom.look.portraitKey);
  for (const fraction of [0, 'one', 25, 50, 100] as const) {
    patrols.reset(fraction);
    assert.equal(party.units.filter(u => u.path.length).length, fraction === 'one' ? 1 : fraction);
  }
  const initial = party.units.map(u => u.phase);
  const manual = first.path = [{ ...first.path[0] }];
  for (let i = 0; i < 250; i++) {
    patrols.update();
    party.update(0.05);
    assert.ok(party.units.every(u => cell(u.position)));
  }
  assert.equal(first.path, manual);
  assert.equal(first.path.length, 0);
  assert.ok(party.units.every(u => !u.model));
  const { phase, path, position } = custom;
  const detail = custom.detail();
  assert.equal(detail.walk.time, phase);
  assert.ok(detail.rig.position.equals(position));
  custom.release();
  const resident = party.residents.get(custom.id)!;
  assert.ok(party.residents.change(custom.id, { type: 'unequip', itemId: resident.inventory.equipment.top!.id }).ok);
  assert.equal(custom.model, undefined);
  assert.equal(custom.detail().walk.time, phase);
  assert.equal(custom.path, path);
  assert.notEqual(detail.outfit.key, custom.outfit.key);
  patrols.reset(100);
  assert.deepEqual(party.units.map(u => u.phase), initial);
  party.dispose();
  assert.equal(wardrobe.stats().activeBytes + wardrobe.stats().unusedBytes, 0);
});

test('статистика суммирует проходы, не подменяет время GPU нулём и считает FPS по интервалам', () => {
  const window = new FrameWindow(), passes = counters();
  passes.main.calls = 11;
  passes.shadow.calls = 9;
  passes.reflection.calls = 7;
  passes.shadow.unitTriangles = 40;
  window.add(10, 5, 1, passes);
  passes.shadow.calls = 0;
  window.add(30, 7, 2, passes);
  const stats = window.summary();
  assert.equal(stats.fps, 50);
  assert.equal(stats.total.calls, 22.5);
  assert.equal(stats.total.unitTriangles, 40);
  assert.equal(stats.frame.p95, 30);
  assert.equal(stats.cpu.mean, 6);
  assert.equal(stats.gpu, null);
});

test('группы деталей разделяют три прохода, выбор возвращает скелет без дублирования', () => {
  const wardrobe = new Wardrobe(library);
  const uniforms = sharedUniforms(env, {} as Textures, new T.Texture());
  const party = new Party(env, at, wardrobe, new T.MeshBasicMaterial(), uniforms,
    settlement(env, readSettlement('?bench=100&variety=unique')!, seed), true);
  const distant = new DistantUnits(party, wardrobe, uniforms, variants.map(v => v.scene));
  const groups = party.root.children.filter(o => o.userData.unitPart) as T.Mesh<T.InstancedBufferGeometry>[];
  assert.equal(groups.length, 176);
  assert.ok(distant.batchBytes > 0 && distant.geometryBytes > 0);

  const camera = new T.PerspectiveCamera(44, 1.6, 0.3, 500);
  const center = new T.Vector3(env.start.x, at(env.start.x, env.start.z), env.start.z);
  function view(x: number, y: number) {
    camera.position.copy(center);
    camera.position.x += x;
    camera.position.y += y;
    camera.up.set(0, 0, -1);
    camera.lookAt(camera.position.x, center.y, camera.position.z);
    camera.updateMatrixWorld();
  }
  view(0, 150);
  const mirror = camera.clone();
  mirror.position.y *= -1;
  mirror.lookAt(center);
  mirror.updateMatrixWorld();
  const sun = new T.DirectionalLight();
  sun.position.copy(center).y += 100;
  sun.target.position.copy(center);
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60 });
  sun.shadow.camera.updateProjectionMatrix();

  // Проверяем списки, которые Three.js получает непосредственно перед отрисовкой.
  function visible(pass: 'main' | 'reflection' | 'shadow') {
    const instances: string[] = [];
    for (const mesh of groups) {
      if (!mesh.visible || (pass === 'shadow' && !mesh.castShadow)) continue;
      const { geometry } = mesh;
      const indices = geometry.getAttribute('rows');
      if (pass === 'shadow') Reflect.apply(mesh.onBeforeShadow, mesh, []);
      else Reflect.apply(mesh.onBeforeRender, mesh, [null, null, pass === 'main' ? camera : mirror]);
      for (let i = 0; i < geometry.instanceCount; i++) {
        const index = pass === 'main' ? indices.getX(i) : pass === 'reflection' ? indices.getY(i) : indices.getZ(i);
        instances.push(index + '/' + mesh.name);
      }
    }
    return instances.sort();
  }
  const parts = () => party.units.flatMap((u, i) => u.model ? [] : u.look.parts.map(name => i + '/' + name)).sort();
  distant.update(party, camera, 900, null, null, true);
  assert.ok(party.units.every(u => u.lod === 2 && !u.model));
  const all = parts();
  assert.deepEqual(visible('main'), all);
  assert.deepEqual(visible('reflection'), []);
  assert.deepEqual(visible('shadow'), []);
  view(300, 150);
  distant.update(party, camera, 900, mirror, sun, true);
  assert.deepEqual(visible('main'), []);
  assert.deepEqual(visible('reflection'), all);
  assert.deepEqual(visible('shadow'), all);
  distant.update(party, camera, 900, null, null, true);
  assert.ok(!groups.some(m => m.visible));
  assert.ok(party.units.every(u => u.lod === null && !u.model));

  view(0, 36);
  distant.update(party, camera, 900, null, null, true);
  const unit = party.units[1];
  assert.equal(unit.lod, 1);
  const origin = unit.position.clone();
  origin.y += 30;
  party.click(new T.Raycaster(origin, new T.Vector3(0, -1, 0)), 'select');
  assert.equal(party.selected, unit);
  view(0, 150);
  distant.update(party, camera, 900, null, null, true);
  assert.equal(unit.lod, 0);
  assert.ok(unit.model);
  assert.deepEqual(visible('main'), parts());
  const top = party.residents.get(unit.id)!.inventory.equipment.top!;
  assert.ok(party.residents.change(unit.id, { type: 'unequip', itemId: top.id }).ok);
  party.deselect();
  distant.update(party, camera, 900, null, null, true);
  assert.equal(unit.model, undefined);
  assert.deepEqual(visible('main'), parts());
  assert.notDeepEqual(visible('main'), all);
  view(0, 7.5);
  distant.update(party, camera, 900, null, null, true);
  assert.ok(party.units.slice(0, 5).every(u => u.lod === 0 && u.model));
  assert.equal(wardrobe.stats().active, party.units.filter(u => u.model).length);
  party.dispose();
  distant.dispose();
  assert.equal(wardrobe.stats().activeBytes, 0);
});
