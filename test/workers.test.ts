import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { AnimationMixer, LoopOnce, SkinnedMesh, Vector3 } from 'three';
import { SIZES, TYPES } from '../src/core/MapSettings.ts';
import { PROP_KINDS } from '../src/threeApp/terrain/TerrainTypes.ts';
import { sampler } from '../src/threeApp/terrain/Terrain.ts';
import { maxHealth, profiles, unitNames } from '../src/threeApp/units/Roster.ts';

const names = ['Woodcutter', 'Farmer', 'Miner', 'Archer', 'Swordsman'];

test('у каждого стартового персонажа есть имя, характеристики и портрет', async () => {
  const givenNames = new Set<string>();
  for (const unit of unitNames) {
    const profile = profiles[unit];
    assert.ok(profile.givenName.trim() && !givenNames.has(profile.givenName), unit);
    givenNames.add(profile.givenName);
    assert.ok(Number.isInteger(profile.age) && profile.age > 0, unit);
    assert.equal(profile.health, maxHealth, unit);
    for (const key of ['strength', 'agility', 'endurance', 'intelligence'] as const) {
      const value = profile[key];
      assert.ok(Number.isInteger(value) && value >= 1 && value <= 10, `${unit}.${key}`);
    }
    const portrait = await readFile(new URL(`../src/assets/portraits/${unit}.webp`, import.meta.url));
    assert.equal(portrait.toString('ascii', 8, 12), 'WEBP', unit);
  }
});

async function loadWorkers() {
  const glb = await readFile(new URL('../src/assets/workers.glb', import.meta.url));
  return new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
}

test('all five units have individual rigs, walk cycles and colours at human scale', async () => {
  const { scene, animations } = await loadWorkers();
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

test('цикл ходьбы рабочих замыкается, свободная рука и нога с той же стороны движутся в противофазе', async () => {
  const { scene, animations } = await loadWorkers();
  for (const name of ['Woodcutter', 'Farmer', 'Miner']) {
    const mesh = scene.getObjectByName(name);
    const clip = animations.find((a) => a.name === name + 'Walk');
    assert.ok(mesh instanceof SkinnedMesh && mesh.parent && clip);
    const mixer = new AnimationMixer(mesh.parent);
    for (const side of name === 'Farmer' ? ['L', 'R'] : ['L']) {
      const arm = mesh.skeleton.getBoneByName(name + 'Forearm' + side);
      const foot = mesh.skeleton.getBoneByName(name + 'Foot' + side);
      assert.ok(arm && foot);
      // Берём нижнюю точку кисти, чтобы проверить и привязку вершин к скелету.
      const { position, skinIndex } = mesh.geometry.attributes;
      const joint = mesh.skeleton.bones.indexOf(arm);
      let tip = -1;
      for (let i = 0; i < position.count; i++) {
        if (skinIndex.getX(i) === joint && (tip < 0 || position.getY(i) < position.getY(tip))) tip = i;
      }
      assert.ok(tip >= 0 && position.getY(tip) < 0.9, arm.name);
      const action = mixer.clipAction(clip).reset().setLoop(LoopOnce, 1).play();
      action.clampWhenFinished = true;
      const sample = (phase: number) => {
        mixer.setTime(phase * clip.duration);
        scene.updateMatrixWorld(true);
        const hand = mesh.getVertexPosition(tip, new Vector3()).applyMatrix4(mesh.matrixWorld);
        return { hand, foot: foot.getWorldPosition(new Vector3()) };
      };
      const start = sample(0);
      const mid = sample(0.5);
      const end = sample(1);
      assert.ok(start.hand.distanceTo(mid.hand) > 0.2, arm.name);
      assert.ok(mid.hand.sub(start.hand).dot(mid.foot.sub(start.foot)) < 0, arm.name);
      assert.ok(start.hand.distanceTo(end.hand) < 0.001, arm.name);
    }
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
