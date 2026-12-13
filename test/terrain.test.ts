import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, SIZES } from '../src/core/MapSettings.ts';
import { clearPitch, createMap, sampler, TILE, tileIndices } from '../src/threeApp/terrain/Terrain.ts';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { walkableGrid } from '../src/threeApp/terrain/Navigation.ts';

test('seed reproduces the terrain, natural cover and instance positions', () => {
  const settings = { seed: 24178, size: SIZES[0], type: 1 };
  const a = generateEnvironment(settings);
  assert.deepEqual(a, generateEnvironment(settings));
  assert.notDeepEqual(a.values, generateEnvironment({ ...settings, seed: 34589 }).values);
  assert.ok(a.patches.some((p) => p.pine.length && p.birch.length && p.rock.length));
});

for (const [type, label] of TYPES.entries()) {
  test(label + ' · coast, open land and waterways at all sizes', () => {
    for (const size of SIZES)
      for (const seed of [0, 1, 7, 931, 24178, 52861, 314159, 99999999]) {
        const map = createMap({ seed, size, type });
        const half = size / 2;
        assert.equal((size / map.step) % TILE, 0);
        assert.ok(size / map.step <= 1024);
        for (let p = -half; p <= half; p += map.step) {
          for (const edge of [-half, half]) {
            assert.ok(map.height(p, edge) < 0);
            assert.ok(map.height(edge, p) < 0);
          }
          if (type === 0) assert.ok(map.height(map.river(p), p) < 0);
        }
        if (type === 1) assert.ok(map.height(0, 0) < 0);
        if (type === 2) assert.ok(map.height(0, 0) > 0);
        let dry = 0,
          open = 0,
          peaks = 0;
        for (let i = 0; i < 64; i++)
          for (let j = 0; j < 64; j++) {
            const x = (i * size) / 64 - half,
              z = (j * size) / 64 - half;
            const h = map.height(x, z);
            assert.ok(Number.isFinite(h));
            if (h <= 0) continue;
            dry++;
            if (h > 18) peaks++;
            if (Math.hypot(map.height(x + 1, z) - h, map.height(x, z + 1) - h) < 0.32) open++;
          }
        assert.ok(dry > 4096 * 0.5, 'land must occupy most of the map');
        assert.ok(open > dry * (type === 2 ? 0.6 : 0.7), 'most dry land should have gentle slopes');
        assert.ok(peaks < dry * (type === 2 ? 0.25 : 0.15), 'mountains should stay compact');
      }
  });
}

test('the 2048 map uses bounded tiles and puts the forest on dry ground', () => {
  const env = generateEnvironment({ seed: 24178, size: 2048, type: 0 });
  assert.equal(env.values.length, 1025 ** 2);
  assert.equal(env.field.length, env.values.length * 4);
  assert.equal(env.patches.length, 256);
  const at = sampler(env);
  assert.deepEqual(env.free, walkableGrid(env.size, at, env.patches, env.hall));
  for (const p of env.patches) {
    for (const trees of [p.pine, p.birch])
      for (let i = 0; i < trees.length; i += 6) {
        const x = trees[i],
          y = trees[i + 1],
          z = trees[i + 2];
        assert.ok(x >= p.x && z >= p.z && x < p.x + env.step * TILE && z < p.z + env.step * TILE);
        assert.ok(y > 0 && Math.abs(y + 0.24 - at(x, z)) < 0.001);
      }
  }
});

test('the height query follows the diagonal of the two rendered triangles', () => {
  const at = sampler({ size: 2, cells: 1, values: [0, 1, 2, 7] });
  assert.equal(at(-0.5, -0.5), 0.75);
  assert.equal(at(0.5, 0.5), 4.25);
  assert.equal(at(0, 0), 1.5);
  assert.equal(at(5, 5), 7);
});

test('every tile resolution is watertight and shares the same outside edges', () => {
  const cols = TILE + 1;
  for (const step of [1, 2, 4, 8]) {
    const indices = tileIndices(step);
    const edges = new Map<number, number>();
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.slice(i, i + 3);
      const ax = a % cols,
        az = Math.floor(a / cols);
      const twiceArea =
        (Math.floor(b / cols) - az) * ((c % cols) - ax) - (Math.floor(c / cols) - az) * ((b % cols) - ax);
      assert.ok(twiceArea > 0);
      area += twiceArea / 2;
      for (const [u, v] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        const key = Math.min(u, v) * cols * cols + Math.max(u, v);
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    assert.equal(area, TILE * TILE);
    let border = 0;
    for (const [key, n] of edges) {
      if (n === 2) continue;
      assert.equal(n, 1);
      const a = Math.floor(key / (cols * cols)),
        b = key % (cols * cols);
      const horizontal = b - a === 1 && (a < cols || a >= TILE * cols);
      const vertical = b - a === cols && (a % cols === 0 || a % cols === TILE);
      assert.ok(horizontal || vertical);
      border++;
    }
    assert.equal(border, TILE * 4);
  }
});

test('camera can see over an intervening ridge and returns to the chosen pitch', () => {
  const focus = { x: 0, y: 1, z: 0 };
  const ridge = (_x: number, z: number) => (z >= 12 && z <= 15 ? 14 : 0);
  assert.ok(clearPitch(ridge, focus, 0, 0.32, 48) > Math.atan(13 / 12));
  assert.ok(Math.abs(clearPitch(ridge, focus, Math.PI, 0.32, 48) - 0.32) < 1e-8);
});
