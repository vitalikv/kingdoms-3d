import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TYPES } from '../src/core/MapSettings.ts';
import { pickProp, type PropBatch } from '../src/threeApp/interaction/PropPicking.ts';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { findPath } from '../src/threeApp/terrain/Navigation.ts';
import { sourceInfo, sourceResource } from '../src/threeApp/terrain/Resources.ts';
import { sampler, TILE } from '../src/threeApp/terrain/Terrain.ts';
import { PROP_KINDS } from '../src/threeApp/terrain/TerrainTypes.ts';

for (const [type, name] of TYPES.entries()) {
  test(name + ' · запасы объектов, сухие месторождения и доступ к ягодам со старта', () => {
    const map = generateEnvironment({ seed: 24178, type, size: 512 });
    const { size, start } = map;
    const at = sampler(map);
    let berries = false;
    for (const kind of PROP_KINDS) {
      let total = 0;
      for (const patch of map.patches) {
        const items = patch[kind];
        assert.equal(patch.remaining[kind].length, items.length / 6);
        for (let i = 0; i < items.length; i += 6) {
          const { capacity, remaining } = sourceInfo(patch, kind, i / 6);
          assert.ok(capacity > 0);
          assert.equal(remaining, capacity);
          total += remaining;
          if (kind === 'pine' || kind === 'birch' || kind === 'rock') continue;
          const x = items[i], z = items[i + 2];
          assert.ok(x >= patch.x && x < patch.x + TILE * map.step);
          assert.ok(z >= patch.z && z < patch.z + TILE * map.step);
          assert.ok(at(x, z) > 0 && Math.abs(items[i + 1] - at(x, z)) < 0.001);
          const cell = (Math.floor(z) + size / 2) * size + Math.floor(x) + size / 2;
          assert.equal(map.free[cell], 0);
          if (kind === 'berry' && remaining >= 10 && Math.hypot(x - start.x, z - start.z) < 30) {
            berries ||= [2, -2].some((d) =>
              findPath(map, start, { x: x + d, z }) || findPath(map, start, { x, z: z + d })
            );
          }
        }
      }
      assert.ok(total > 0, kind);
    }
    assert.ok(berries);
  });
}

test('выбор учитывает экземпляр, перекрытие, прозрачность листвы и границу видимости', () => {
  const map = generateEnvironment({ seed: 7, type: 0, size: 512 });
  const patch = map.patches.find((p) => p.remaining.berry.length >= 2)!;
  const original = sourceInfo(patch, 'berry', 1);
  patch.remaining.berry[1] -= 3;
  assert.equal(sourceResource.berry, 'food');
  assert.deepEqual(sourceInfo(patch, 'berry', 1), { ...original, remaining: original.capacity - 3 });
  assert.equal(sourceInfo(patch, 'berry', 0).remaining, sourceInfo(patch, 'berry', 0).capacity);

  const plane = new T.PlaneGeometry(2, 2);
  const make = (kind: PropBatch['kind'], z: number): PropBatch => {
    const mesh = new T.InstancedMesh(plane, new T.MeshBasicMaterial(), 2);
    mesh.setMatrixAt(0, new T.Matrix4().makeTranslation(3, 0, z));
    mesh.setMatrixAt(1, new T.Matrix4().makeTranslation(0, 0, z));
    mesh.computeBoundingSphere();
    return { mesh, kind, patch };
  };
  const front = make('pine', 3), back = make('berry', 1);
  const ray = new T.Raycaster(new T.Vector3(0, 0, 5), new T.Vector3(0, 0, -1));
  assert.equal(pickProp(ray, [back, front], 5)?.kind, 'pine');
  assert.equal(pickProp(ray, [front, back], 5)?.kind, 'pine');
  assert.equal(pickProp(ray, [back, front], 1), null);
  front.mask = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as ImageData;
  assert.deepEqual(pickProp(ray, [front, back], 5), { kind: 'berry', index: 1, patch });
  back.mesh.visible = false;
  assert.equal(pickProp(ray, [front, back], 5), null);
  assert.equal(ray.far, Infinity);
});

test('в scenery.glb у каждого источника есть цветная модель и облегчённая версия', async () => {
  const file = await readFile(new URL('../src/assets/scenery.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), ''
  );
  for (const name of ['BerryBush', 'ClayDeposit', 'IronDeposit', 'GoldDeposit']) {
    const vertices = ['', 'Low'].map((suffix) => {
      const mesh = scene.getObjectByName(name + suffix);
      assert.ok(mesh instanceof T.Mesh);
      const { color, position } = mesh.geometry.attributes;
      assert.equal(color.count, position.count);
      return position.count;
    });
    assert.ok(vertices[0] > vertices[1] && vertices[1] > 0);
  }
});
