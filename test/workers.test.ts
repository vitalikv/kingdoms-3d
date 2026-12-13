import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HallPlacement } from '../src/threeApp/terrain/Placement.ts';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { findPath } from '../src/threeApp/terrain/Navigation.ts';
import { AnimationMixer, Box3, LoopOnce, Mesh, SkinnedMesh, Vector3 } from 'three';
import { SIZES, TYPES } from '../src/core/MapSettings.ts';
import { PROP_KINDS } from '../src/threeApp/terrain/TerrainTypes.ts';
import { sampler } from '../src/threeApp/terrain/Terrain.ts';
import { startingResidents } from '../src/core/StartingResidents.ts';
import { roster, unitNames } from '../src/threeApp/units/Roster.ts';

const names = ['Woodcutter', 'Farmer', 'Miner', 'Archer', 'Swordsman'];

test('у каждого стартового персонажа есть имя, характеристики и портрет', async () => {
  const givenNames = new Set<string>();
  for (const unit of unitNames) {
    const profile = startingResidents[roster[unit].resident];
    assert.ok(profile.givenName.trim() && !givenNames.has(profile.givenName), unit);
    givenNames.add(profile.givenName);
    assert.ok(Number.isInteger(profile.age) && profile.age > 0, unit);
    assert.equal(profile.stats.health, 100, unit);
    assert.equal(profile.stats.maxHealth, 100, unit);
    for (const key of ['strength', 'agility', 'endurance', 'intelligence'] as const) {
      const value = profile.stats[key];
      assert.ok(Number.isInteger(value) && value >= 1 && value <= 10, `${unit}.${key}`);
    }
    const portrait = await readFile(new URL(`../src/assets/portraits/${unit}.webp`, import.meta.url));
    assert.equal(portrait.toString('ascii', 8, 12), 'WEBP', unit);
  }
});

async function loadWorkers(path = '../src/assets/workers.glb') {
  const glb = await readFile(new URL(path, import.meta.url));
  return new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
}

test('в GLB для осмотра только две базы с отдельными головами, волосами и цветами вершин', async () => {
  const { scene, animations } = await loadWorkers('../docs/units/base-bodies.glb');
  assert.equal(animations.length, 0);
  assert.deepEqual(scene.children.map((o) => o.name).sort(), ['Base_Female', 'Base_Male']);
  for (const [body, head] of [['Male', 'Boris'], ['Female', 'Daria']]) {
    const base = scene.getObjectByName('Base_' + body)!;
    const bounds = new Box3().setFromObject(base);
    assert.ok(Math.abs(bounds.min.y) < 0.001 && bounds.max.y > 1.6 && bounds.max.y < 2, base.name);
    const parts = ['Body_' + body, 'Hair_' + head, 'Head_' + head, 'Linen_' + body];
    assert.deepEqual(base.children.map((o) => o.name).sort(), parts);
    for (const part of base.children) {
      assert.ok(part instanceof Mesh);
      const { color, position } = part.geometry.attributes;
      assert.ok(position.count > 0 && color?.count === position.count, part.name);
    }
  }
});

test('обе базы имеют одинаковую иерархию костей и отдельные анимации', async () => {
  const { scene, animations } = await loadWorkers('../docs/units/base-walk.glb');
  assert.deepEqual(scene.children.map((o) => o.name).sort(), ['Base_Female', 'Base_Male']);
  assert.deepEqual(animations.map((clip) => clip.name).sort(), ['FemaleWalk', 'MaleWalk']);

  const layouts = ['Male', 'Female'].map((name) => {
    const rig = scene.getObjectByName(name + 'Rig');
    const body = scene.getObjectByName('Body_' + name);
    assert.ok(rig && rig.parent?.name === 'Base_' + name && body instanceof SkinnedMesh);
    const parts = rig.children.filter((o) => o instanceof SkinnedMesh);
    assert.equal(parts.length, 4);
    for (const mesh of parts) {
      assert.equal(mesh.skeleton, body.skeleton, mesh.name);
      const { color, position, skinIndex, skinWeight } = mesh.geometry.attributes;
      for (const attribute of [color, skinIndex, skinWeight]) assert.equal(attribute.count, position.count);
    }

    const bones = body.skeleton.bones;
    const prefix = name + '_';
    const clip = animations.find((a) => a.name === name + 'Walk')!;
    assert.equal(clip.duration, 1);
    assert.equal(bones.length, 25);
    for (const track of clip.tracks) {
      const target = track.name.split('.')[0];
      assert.ok(target.startsWith(prefix) && body.skeleton.getBoneByName(target), track.name);
    }
    return bones.map((bone) => {
      assert.ok(bone.name.startsWith(prefix) && bone.parent);
      return [bone.name.slice(prefix.length), bone.parent === rig ? null : bone.parent.name.slice(prefix.length)];
    }).sort();
  });
  assert.deepEqual(layouts[0], layouts[1]);
});

test('ходьба баз замыкается, стопы опираются на землю, кисти движутся в противофазе с ногами', async () => {
  const { scene, animations } = await loadWorkers('../docs/units/base-walk.glb');
  for (const name of ['Male', 'Female']) {
    const mesh = scene.getObjectByName('Body_' + name);
    const clip = animations.find((a) => a.name === name + 'Walk');
    assert.ok(mesh instanceof SkinnedMesh && mesh.parent && clip);
    const mixer = new AnimationMixer(mesh.parent);
    const action = mixer.clipAction(clip).setLoop(LoopOnce, 1).play();
    action.clampWhenFinished = true;
    // Проверяем поверхность стоп после деформации, в том числе между ключами.
    const bounds = new Box3();
    const poses: Vector3[][] = [];
    for (let frame = 0; frame <= 24; frame += 0.5) {
      mixer.setTime(frame / 24);
      scene.updateMatrixWorld(true);
      assert.ok(Math.abs(bounds.setFromObject(mesh, true).min.y) < 0.002, `${name} ${frame}`);
      if (Number.isInteger(frame)) poses.push(mesh.skeleton.bones.map((b) => b.getWorldPosition(new Vector3())));
    }
    for (const [i, bone] of mesh.skeleton.bones.entries()) {
      assert.ok(poses[0][i].distanceTo(poses[24][i]) < 0.001, bone.name);
    }

    for (const side of ['R', 'L']) {
      const index = (part: string) => mesh.skeleton.bones.findIndex((b) => b.name === name + '_' + part + '_' + side);
      const hand = index('Hand');
      const foot = index('Foot');
      const toe = index('Toe');
      assert.ok(hand >= 0 && foot >= 0 && toe >= 0);
      const swing = poses[12][hand].z - poses[0][hand].z;
      assert.ok(Math.abs(swing) > 0.2 && swing * (poses[12][foot].z - poses[0][foot].z) < 0, name + side);

      // Пока носок опирается на землю, движение по карте компенсирует его смещение в клипе.
      const offset = side === 'R' ? 0 : 12;
      const contact = poses[offset + 2][toe];
      for (let frame = 3; frame <= 14; frame++) {
        const point = poses[(offset + frame) % 24][toe].clone();
        point.z += (frame - 2) * 1.26 / 24;
        assert.ok(point.distanceTo(contact) < 0.001, `${name} ${side} ${frame}`);
      }
    }
  }
});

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
      assert.equal(env.start.workers.length, 0);
      assert.equal(!!env.hall, false);
      const placement = new HallPlacement(env);
      assert.equal(placement.current.issue, undefined);
      assert.ok(placement.found(placement.revision));
      assert.ok(env.hall);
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
        const path = findPath(env, w, env.hall.entrance, start.workers.filter(other => other !== w));
        assert.deepEqual(path?.at(-1), env.hall.entrance, w.name + ' может подойти к крыльцу');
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
