import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { SkinnedMesh } from 'three';
import { SIZES, TYPES } from '../src/core/MapSettings.ts';
import { PROP_KINDS } from '../src/threeApp/terrain/TerrainTypes.ts';
import { sampler } from '../src/threeApp/terrain/Terrain.ts';

const names = ['Woodcutter', 'Farmer', 'Miner', 'Archer', 'Swordsman'];

test('all five units have individual rigs, walk cycles and colours at human scale', async () => {
  const glb = await readFile(new URL('../src/assets/workers.glb', import.meta.url));
  const { scene, animations } = await new GLTFLoader().parseAsync(
    glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength),
    ''
  );
  for (const name of names) {
    const unit = scene.getObjectByName(name);
    assert.ok(unit instanceof SkinnedMesh && unit.parent);
    assert.equal(unit.parent.name, name + 'Rig');
    const clip = animations.find((a) => a.name === name + 'Walk');
    assert.ok(clip && clip.duration > 0 && clip.tracks.length > 0);
    const { attributes, boundingBox } = unit.geometry;
    assert.ok(boundingBox);
    assert.equal(attributes.color.count, attributes.position.count);
    assert.ok(Math.abs(boundingBox.min.y) < 0.01);
    assert.ok(boundingBox.max.y > 1.6 && boundingBox.max.y < 2);
  }
});

for (const [type, label] of TYPES.entries()) {
  test(label + ' · three workers, an archer and a swordsman on clear, walkable ground', () => {
    for (const [index, size] of SIZES.entries()) {
      const env = generateEnvironment({ type, size, seed: [0, 24178, 99999999][index] });
      const { start } = env,
        at = sampler(env);
      assert.deepEqual(
        start.workers.map((w) => w.name),
        names
      );
      for (const [i, w] of start.workers.entries()) {
        assert.ok(w.y > 0);
        assert.equal(w.y, at(w.x, w.z));
        assert.ok(Math.hypot(w.x - start.x, w.z - start.z) < 3.2);
        const cell = (Math.floor(w.z) + size / 2) * size + Math.floor(w.x) + size / 2;
        assert.equal(env.free[cell], 1, w.name);
        for (const other of start.workers.slice(0, i)) assert.ok(Math.hypot(w.x - other.x, w.z - other.z) > 1.25);
      }
      for (const tile of env.patches)
        for (const kind of PROP_KINDS) {
          const items = tile[kind];
          for (let i = 0; i < items.length; i += 6)
            assert.ok(Math.hypot(items[i] - start.x, items[i + 2] - start.z) > (kind === 'rock' ? 3.99 : 6.99));
        }
    }
  });
}
