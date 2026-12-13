import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { CameraManager } from '../src/threeApp/scene/CameraManager.ts';
import { BuildingPlacement } from '../src/threeApp/terrain/BuildingPlacement.ts';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { HallPlacement } from '../src/threeApp/terrain/Placement.ts';
import { hallPoint, townHallAt } from '../src/threeApp/terrain/TownHall.ts';
import { elevation, createMap, sampler } from '../src/threeApp/terrain/Terrain.ts';
import { findPath, walkableGrid } from '../src/threeApp/terrain/Navigation.ts';
import { PROP_KINDS, type Environment, type PointXZ } from '../src/threeApp/terrain/TerrainTypes.ts';

function meadow(): Environment {
  const size = 64;
  const site = townHallAt({ x: 0, z: 0 }, 0, () => 2);
  return {
    size, cells: size, step: 1, startX: 0, suggestion: site, start: { x: 0, z: 7, yaw: 0, workers: [] },
    patches: [], values: new Float32Array((size + 1) ** 2).fill(2),
    field: new Uint8ClampedArray((size + 1) ** 2 * 4), free: new Uint8Array(size ** 2).fill(1),
  };
}

function cell({ x, z }: PointXZ, size: number) {
  return (Math.floor(z) + size / 2) * size + Math.floor(x) + size / 2;
}

test('генерация оставляет исходный рельеф, свободное основание и пустой отряд до подтверждения', () => {
  const settings = { type: 1, size: 512, seed: 24178 };
  const env = generateEnvironment(settings);
  assert.deepEqual(env.values, elevation(createMap(settings)).values);
  assert.deepEqual(env.free, walkableGrid(env.size, sampler(env), env.patches));
  assert.equal(env.free[cell(env.suggestion, env.size)], 1);
  assert.equal(env.hall, undefined);
  assert.deepEqual(env.start.workers, []);
  const before = structuredClone(env);
  const draft = new HallPlacement(env);
  draft.move({ x: 252, z: -254 });
  assert.equal(draft.found(draft.revision), false);
  draft.turn();
  draft.reset();
  assert.ok(draft.suggested);
  assert.deepEqual(env, before);
});

test('выбранные место, поворот и пять меток совпадают с итоговым поселением', () => {
  const env = meadow(), draft = new HallPlacement(env);
  draft.move({ x: 13.25, z: -13.1 });
  const first = draft.current.site;
  draft.turn();
  const { site, start } = draft.current;
  assert.equal(site.x, first.x);
  assert.equal(site.z, first.z);
  assert.equal(site.yaw, first.yaw - Math.PI / 2);
  assert.notDeepEqual(site.entrance, first.entrance);
  assert.ok(draft.found(draft.revision));
  assert.deepEqual(env.hall, site);
  assert.deepEqual(env.start, start);
  assert.equal(new Set(start.workers.map(w => cell(w, env.size))).size, 5);
  assert.equal(env.free[cell(site, env.size)], 0);
  assert.equal(env.free[cell(hallPoint(site, 0, 3.8), env.size)], 0);
  assert.equal(env.free[cell(env.suggestion, env.size)], 1);
  assert.deepEqual(env.free, walkableGrid(env.size, sampler(env), env.patches, site));
  for (const w of start.workers)
    assert.ok(findPath(env, w, site.entrance, start.workers.filter(p => p !== w)));
  assert.equal(draft.found(draft.revision), false);
  assert.equal(env.start.workers.length, 5);
});

test('общий поворот поддерживает произвольное здание с собственным правилом размещения', () => {
  class Shed extends BuildingPlacement<{ site: PointXZ & { yaw: number }; issue?: string }> {
    constructor() {
      super({ site: { x: 2, z: 7, yaw: .45 } });
    }

    protected evaluate({ x, z }: PointXZ, yaw: number) {
      return { site: { x, z, yaw }, issue: Math.sin(yaw) < 0 ? 'entry' : undefined };
    }
  }
  const draft = new Shed();
  draft.turn(-.83);
  assert.equal(draft.current.issue, 'entry');
  assert.equal(draft.suggested, false);
  draft.turn(.83);
  assert.ok(draft.suggested);
  assert.equal(draft.current.issue, undefined);
  draft.turn(4 * Math.PI + .32);
  const yaw = draft.current.site.yaw;
  assert.ok(Math.abs(yaw - .77) < 1e-10);
  draft.move({ x: 4, z: 6 });
  assert.deepEqual(draft.current.site, { x: 4, z: 6, yaw });
  draft.turn();
  assert.ok(Math.abs(draft.current.site.yaw - (yaw - Math.PI / 2)) < 1e-10);
  draft.reset();
  assert.ok(draft.suggested);
});

test('свободный поворот меняет вход и позиции отряда без сдвига основания и сохраняется при постройке', () => {
  const env = meadow(), draft = new HallPlacement(env);
  const original = structuredClone(env), originalFormation = draft.current.start;
  const angle = 37 * Math.PI / 180;
  const old = draft.revision;
  draft.turn(angle);
  assert.equal(draft.found(old), false);
  assert.deepEqual(env, original);
  const { site, start } = draft.current;
  assert.deepEqual(site, townHallAt(env.suggestion, angle, sampler(env)));
  assert.equal(start.yaw, angle);
  for (const [i, worker] of start.workers.entries()) {
    const before = original.suggestion;
    const previous = originalFormation.workers[i];
    const point = hallPoint(site, previous.x - before.x, previous.z - before.z);
    assert.ok(Math.hypot(point.x - worker.x, point.z - worker.z) < 1e-10);
  }
  assert.ok(draft.found(draft.revision));
  assert.deepEqual(env.hall, site);
  assert.deepEqual(env.start, start);
  assert.equal(env.free[cell(hallPoint(site, 0, 3.8), env.size)], 0);
  for (const worker of start.workers)
    assert.ok(findPath(env, worker, site.entrance, start.workers.filter(p => p !== worker)));
  const revision = draft.revision;
  draft.turn(-angle);
  assert.equal(draft.revision, revision);
  assert.deepEqual(env.hall, site);
});

test('занятый вход после поворота запрещает строительство до смены угла', () => {
  const env = meadow(), draft = new HallPlacement(env);
  const angle = Math.PI / 4;
  const entrance = hallPoint({ ...env.suggestion, yaw: angle }, 0, 5.7);
  env.free[cell(entrance, env.size)] = 0;
  draft.turn(angle);
  assert.equal(draft.current.issue, 'entry');
  assert.equal(draft.found(draft.revision), false);
  draft.turn(-angle);
  assert.equal(draft.current.issue, undefined);
  assert.ok(draft.suggested);
});

test('вода, склон, край, препятствие и закрытый вход запрещают основание', () => {
  const env = meadow(), draft = new HallPlacement(env);
  draft.move({ x: 30, z: 1 });
  assert.equal(draft.current.issue, 'border');
  const k = 32 * 65 + 32;
  env.values[k] = -1;
  draft.reset();
  assert.equal(draft.current.issue, 'water');
  env.values[k] = 4;
  draft.reset();
  assert.equal(draft.current.issue, 'slope');
  env.values[k] = 2;
  env.free[cell(env.suggestion, env.size)] = 0;
  draft.reset();
  assert.equal(draft.current.issue, 'occupied');
  env.free.fill(1);
  env.free[cell(env.suggestion.entrance, env.size)] = 0;
  draft.reset();
  assert.equal(draft.current.issue, 'entry');
  assert.equal(draft.found(draft.revision), false);
  assert.equal(env.hall, undefined);
  assert.equal(env.start.workers.length, 0);
});

test('воркер повторно проверяет места жителей и отклоняет устаревшее подтверждение', () => {
  const env = meadow(), draft = new HallPlacement(env);
  const old = draft.revision;
  env.free[cell(draft.current.start.workers[1], env.size)] = 0;
  const before = structuredClone(env);
  assert.equal(draft.found(old), false);
  assert.equal(draft.current.issue, 'crowd');
  assert.equal(draft.current.blocked[1], true);
  assert.deepEqual(env, before);
  draft.turn();
  assert.equal(draft.current.issue, undefined);
  assert.equal(draft.found(old), false);
  assert.deepEqual(env, before);
  assert.ok(draft.found(draft.revision));
});

test('свободная клетка за препятствиями не подходит для появления жителя', () => {
  const env = meadow(), draft = new HallPlacement(env);
  const index = cell(draft.current.start.workers[3], env.size);
  for (const delta of [-1, 1, -env.size, env.size]) env.free[index + delta] = 0;
  draft.reset();
  assert.equal(env.free[index], 1);
  assert.equal(draft.current.issue, 'crowd');
  assert.equal(draft.current.blocked[3], true);
});

test('четыре поворота и возврат на поляну не меняют источники, подтверждение сохраняет запасы', () => {
  const env = generateEnvironment({ type: 0, size: 512, seed: 0 });
  const draft = new HallPlacement(env);
  const before = structuredClone(env.patches);
  for (let i = 0; i < 4; i++) draft.turn();
  assert.ok(draft.suggested);
  assert.deepEqual(draft.current.site, env.suggestion);
  assert.deepEqual(env.patches, before);
  assert.ok(draft.found(draft.revision));
  for (const [i, patch] of env.patches.entries()) {
    assert.deepEqual(patch.remaining, before[i].remaining);
    for (const kind of PROP_KINDS) {
      const props = patch[kind];
      assert.equal(props.length, before[i][kind].length);
      for (let j = 0; j < props.length; j += 6) {
        assert.equal(props[j], before[i][kind][j]);
        assert.equal(props[j + 2], before[i][kind][j + 2]);
      }
    }
  }
});

test('камера, мини-карта и возврат из меню сохраняют выбранную точку и поворот', () => {
  const env = generateEnvironment({ type: 1, size: 512, seed: 7 });
  const placement = new HallPlacement(env), at = sampler(env);
  const view = new CameraManager();
  for (const [width, height] of [[1440, 900], [390, 844], [320, 568]]) {
    const viewport = { width, height, pixelRatio: 1, menuRight: 0 };
    placement.reset();
    view.setViewport(viewport, false);
    view.setMap({ env, at, placement }, 1);
    view.setViewport(viewport, true);
    assert.ok(view.siteVisible);
    const { x, y, z } = env.suggestion;
    const tip = new Vector3(x, y + 12.51, z).project(view.camera);
    assert.ok((1 - tip.y) * height / 2 > 130);
    view.chooseSite(width / 2, height * .6);
    placement.turn();
    const spot = structuredClone(placement.current.site);
    assert.notEqual(spot.x, x);
    view.locate(.95, .95);
    view.update();
    assert.equal(view.siteVisible, false);
    view.setViewport(viewport, false);
    view.setViewport(viewport, true);
    assert.ok(view.siteVisible);
    assert.deepEqual(placement.current.site, spot);
  }
});
