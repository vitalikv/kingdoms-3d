import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Vector3 } from 'three';
import { CameraManager } from '../src/threeApp/scene/CameraManager.ts';
import { HallPlacement } from '../src/threeApp/terrain/Placement.ts';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { findPath } from '../src/threeApp/terrain/Navigation.ts';
import { sampler } from '../src/threeApp/terrain/Terrain.ts';
import { PROP_KINDS } from '../src/threeApp/terrain/TerrainTypes.ts';
import { hallClearance, townHallPlaces } from '../src/threeApp/terrain/TownHall.ts';

test('ратуша экспортируется одним мешем с атласом внутри GLB и без студии Blender', async () => {
  // Читаем описание GLB без декодирования JPEG в Node.js.
  const file = await readFile(new URL('../src/assets/town-hall.glb', import.meta.url));
  assert.equal(file.toString('ascii', 0, 4), 'glTF');
  assert.equal(file.readUInt32LE(8), file.length);
  const gltf = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  assert.equal(gltf.nodes.length, 1);
  assert.equal(gltf.nodes[0].name, 'TownHall');
  const mesh = gltf.meshes[gltf.nodes[0].mesh];
  assert.equal(mesh.primitives.length, 1);
  const [primitive] = mesh.primitives;
  const { POSITION, COLOR_0, TEXCOORD_0 } = primitive.attributes;
  const positions = gltf.accessors[POSITION];
  assert.equal(gltf.accessors[COLOR_0].count, positions.count);
  assert.equal(gltf.accessors[TEXCOORD_0].count, positions.count);
  assert.ok(positions.min[1] < 0 && positions.max[1] > 12 && positions.max[1] < 13);
  assert.ok(positions.max[2] > 4 && positions.max[2] < 4.2, 'крыльцо со стороны +Z');
  const material = gltf.materials[primitive.material];
  const atlas = gltf.textures[material.pbrMetallicRoughness.baseColorTexture.index];
  const image = gltf.images[atlas.source];
  assert.equal(image.mimeType, 'image/jpeg');
  assert.ok(gltf.bufferViews[image.bufferView].byteLength > 0);
});

test('вход, площадка и обход стен согласованы с рельефом и сеткой проходимости', () => {
  const env = generateEnvironment({ type: 0, seed: 24178, size: 1024 });
  const placement = new HallPlacement(env);
  assert.ok(placement.found(placement.revision));
  const { hall, start } = env;
  assert.ok(hall);
  const at = sampler(env);
  assert.equal(townHallPlaces, start.workers.length);
  const c = Math.cos(hall.yaw), s = Math.sin(hall.yaw);
  const point = (u: number, v: number) => ({ x: hall.x + u * c + v * s, z: hall.z - u * s + v * c });
  for (const u of [-4, 0, 4]) for (const v of [-3, 0, 3]) {
    const p = point(u, v);
    assert.ok(Math.abs(at(p.x, p.z) - hall.y) < .02);
    assert.equal(findPath(env, start, p), null);
  }
  assert.equal(findPath(env, start, point(0, 3.9)), null);
  const behind = point(0, -5);
  const path = findPath(env, hall.entrance, behind);
  assert.ok(path && path.length > 1);
  assert.deepEqual(path.at(-1), behind);
  for (const patch of env.patches) for (const kind of PROP_KINDS) {
    const items = patch[kind];
    for (let i = 0; i < items.length; i += 6)
      assert.ok(hallClearance(hall, items[i], items[i+2]) > 1.5);
  }
});

test('первый игровой ракурс показывает шпиль ратуши и всю пятёрку', () => {
  const env = generateEnvironment({ type: 1, size: 512, seed: 7 });
  const placement = new HallPlacement(env);
  assert.ok(placement.found(placement.revision));
  assert.ok(env.hall);
  const view = new CameraManager();
  for (const [width, height] of [[1440, 900], [390, 844], [342, 712]]) {
    const viewport = { width, height, pixelRatio: 1, menuRight: 0 };
    view.setViewport(viewport, false);
    view.setMap({ env, at: sampler(env) }, 1);
    view.setViewport(viewport, true);
    for (const { x, y, z } of [...env.start.workers, { ...env.hall, y: env.hall.y + 12.51 }]) {
      const p = new Vector3(x, y, z).project(view.camera);
      assert.ok(Math.abs(p.x) < 1 && p.y > -.9 && p.y < .8);
    }
    view.update(true);
    for (const { x, y, z } of env.start.workers) {
      const p = new Vector3(x, y, z).project(view.camera);
      assert.ok(p.y > -.35, 'отряд остаётся выше карточки жителя');
    }
  }
});
