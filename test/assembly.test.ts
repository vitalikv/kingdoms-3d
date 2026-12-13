import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { itemCatalog, type DefinitionId } from '../src/core/ItemCatalog.ts';
import { Residents } from '../src/core/Residents.ts';
import { startingResidents } from '../src/core/StartingResidents.ts';
import { Wardrobe } from '../src/threeApp/units/Wardrobe.ts';

async function load(path: string) {
  const b = await readFile(new URL(path, import.meta.url));
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
}

const library = await load('../src/assets/wardrobe.glb');

test('игровая библиотека покрывает весь каталог и содержит 43 разные иконки', async () => {
  const atlas = JSON.parse(await readFile(new URL('../src/assets/items.json', import.meta.url), 'utf8'));
  const webp = await readFile(new URL('../src/assets/items.webp', import.meta.url));
  assert.equal(webp.toString('ascii', 8, 12), 'WEBP');
  assert.equal(webp.readUIntLE(24, 3) + 1, atlas.columns * 128);
  assert.equal(webp.readUIntLE(27, 3) + 1, atlas.rows * 128);
  assert.deepEqual([...atlas.keys].sort(), Object.values(itemCatalog).map((item) => item.icon).sort());
  assert.equal(new Set(atlas.keys).size, atlas.keys.length);
  const wardrobe = new Wardrobe(library);
  assert.equal(wardrobe.available.size, 88);
  assert.deepEqual(library.animations.map((clip) => clip.name).sort(), ['FemaleWalk', 'SkirtWalk', 'TrousersWalk']);
  for (const item of Object.values(itemCatalog)) {
    for (const parts of Object.values(item.variants)) {
      for (const part of parts) {
        assert.ok(wardrobe.available.has(part.mesh), part.mesh);
        if (part.grip) assert.ok(wardrobe.available.has(part.grip), part.grip);
      }
    }
  }
});

test('пять игровых сборок совпадают с примеркой Blender по треугольникам и походке во всех 24 кадрах', async () => {
  const reference = await load('../docs/units/outfits.glb');
  const wardrobe = new Wardrobe(library);
  const residents = new Residents(wardrobe.available);
  const material = new T.MeshBasicMaterial();
  for (const [name, seed] of Object.entries(startingResidents)) {
    const id = residents.create(seed);
    const model = wardrobe.create(residents.get(id)!, material);
    const expected = reference.scene.getObjectByName(name);
    assert.ok(expected instanceof T.SkinnedMesh);
    const { mesh, rig, mixer, walk } = model;
    assert.equal(rig.children.filter((o) => o instanceof T.Mesh).length, 1);
    assert.equal(mesh.material, material);
    assert.ok(mesh.castShadow && mesh.receiveShadow);
    assert.equal(mesh.geometry.index!.count, expected.geometry.index.count);
    assert.deepEqual(Object.keys(mesh.geometry.attributes).sort(), ['color', 'position', 'skinIndex', 'skinWeight']);
    assert.equal(mesh.geometry.groups.length, 0);
    const refMixer = new T.AnimationMixer(expected.parent!);
    refMixer.clipAction(T.AnimationClip.findByName(reference.animations, name + 'Walk')!).play();
    walk.setEffectiveWeight(1);
    for (let frame = 0; frame < 24; frame++) {
      mixer.setTime(frame / 24);
      refMixer.setTime(frame / 24);
      for (const bone of mesh.skeleton.bones) {
        const joint = expected.skeleton.getBoneByName(bone.name.replace(/^[^_]+/, name))!;
        const label = name + ' ' + bone.name + ' ' + frame;
        assert.ok(joint.position.distanceTo(bone.position) < 0.00001, label);
        const delta = joint.quaternion.clone().normalize().angleTo(bone.quaternion.clone().normalize());
        assert.ok(delta < 0.001, label);
      }
    }
    wardrobe.dispose(model);
  }
  wardrobe.clearUnused();
  material.dispose();
});

test('кеш ограничивает число свободных комплектов и сохраняет используемую геометрию', () => {
  const wardrobe = new Wardrobe(library);
  const residents = new Residents(wardrobe.available);
  const material = new T.MeshBasicMaterial();
  const seed = startingResidents.Boris;
  const first = wardrobe.create(residents.get(residents.create(seed))!, material);
  const second = wardrobe.create(residents.get(residents.create(seed))!, material);
  assert.equal(first.mesh.geometry, second.mesh.geometry);
  let released = 0;
  let activeDisposed = false;
  first.mesh.geometry.addEventListener('dispose', () => { activeDisposed = true; });
  wardrobe.dispose(first);
  let count = 0;
  for (const id of Object.keys(itemCatalog) as DefinitionId[]) {
    if (!itemCatalog[id].variants.M) continue;
    const owner = residents.create({ ...seed, outfit: [id] });
    const model = wardrobe.create(residents.get(owner)!, material);
    model.mesh.geometry.addEventListener('dispose', () => { released++; });
    wardrobe.dispose(model);
    count++;
  }
  assert.equal(count - released, 16);
  wardrobe.clearUnused();
  assert.equal(released, count);
  assert.equal(activeDisposed, false);
  wardrobe.dispose(second);
  wardrobe.clearUnused();
  assert.ok(activeDisposed);
  material.dispose();
});
