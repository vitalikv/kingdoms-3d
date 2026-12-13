import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleParts } from '../src/core/Appearance.ts';
import { bodyZones, itemCatalog, type DefinitionId } from '../src/core/ItemCatalog.ts';
import type { InventoryCommand, ItemId } from '../src/core/Inventory.ts';
import { Residents, type Resident, type UnitId } from '../src/core/Residents.ts';
import { startingResidents } from '../src/core/StartingResidents.ts';

const { Boris, Daria, Prokhor } = startingResidents;

function parts({ appearance, inventory }: Resident) {
  return visibleParts(appearance, inventory.equipment);
}

function change(residents: Residents, id: UnitId, command: InventoryCommand) {
  const before = residents.get(id)!;
  const result = residents.change(id, command, before.version);
  assert.ok(result.ok, JSON.stringify(result));
  assert.equal(result.version, before.version + 1);
  assert.equal(result.equipmentChanged, command.type === 'equip' || command.type === 'unequip');
  const current = residents.get(id)!;
  assert.equal(current.version, result.version);
  assert.deepEqual(current.stats, before.stats);
  assert.deepEqual(current.appearance, before.appearance);
  assert.equal(current.profession, before.profession);
  return result.itemId;
}

test('двум лесорубам принадлежат разные экземпляры одних и тех же вещей', () => {
  const residents = new Residents();
  const first = residents.create(Boris);
  const second = residents.create({ ...Prokhor, profession: Boris.profession, outfit: Boris.outfit });
  const neighbor = residents.get(second)!;
  assert.notEqual(first, second);
  assert.equal(residents.size, 2);
  assert.equal(residents.info(first).profession, residents.info(second).profession);
  assert.notEqual(residents.info(first).portrait, residents.info(second).portrait);
  const boots = residents.get(first)!.inventory.equipment.shoes!;
  assert.notEqual(boots.id, neighbor.inventory.equipment.shoes!.id);
  const extra = change(residents, first, { type: 'add', definitionId: 'leatherBoots' });
  assert.notEqual(extra, boots.id);
  change(residents, first, { type: 'equip', itemId: extra, slot: 'shoes' });
  const swapped = residents.get(first)!.inventory;
  assert.equal(swapped.equipment.shoes!.id, extra);
  assert.deepEqual(swapped.backpack, [boots]);
  change(residents, first, { type: 'unequip', itemId: extra });
  assert.deepEqual(residents.get(first)!.inventory.backpack.map((i) => i.id), [boots.id, extra]);
  change(residents, first, { type: 'remove', itemId: extra });
  assert.deepEqual(residents.get(first)!.inventory.backpack, [boots]);
  assert.equal(residents.get(first)!.inventory.equipment.shoes, undefined);
  assert.notEqual(change(residents, first, { type: 'add', definitionId: 'leatherBoots' }), extra);
  assert.equal(residents.get(second), neighbor);
});

test('недопустимые команды оставляют рюкзак, слоты и версию без изменений', () => {
  const residents = new Residents();
  const id = residents.create({ ...Daria, backpack: ['workBoots', 'leatherBoots'] });
  const other = residents.create({ ...Boris, backpack: ['leatherBoots'] });
  const before = residents.get(id)!;
  const saved = structuredClone(before);
  const [wrongBody, own] = before.inventory.backpack;
  const foreign = residents.get(other)!.inventory;
  const worn = before.inventory.equipment.shoes!;
  const cases: [InventoryCommand, string][] = [
    [{ type: 'unknown', itemId: own.id } as unknown as InventoryCommand, 'invalidCommand'],
    [{ type: 'add', definitionId: 'constructor' as DefinitionId }, 'unknownDefinition'],
    [{ type: 'equip', itemId: wrongBody.id }, 'incompatibleBody'],
    [{ type: 'equip', itemId: own.id, slot: 'head' }, 'invalidSlot'],
    [{ type: 'equip', itemId: worn.id }, 'notInBackpack'],
    [{ type: 'remove', itemId: worn.id }, 'notInBackpack'],
    [{ type: 'unequip', itemId: own.id }, 'notEquipped'],
    [{ type: 'equip', itemId: foreign.backpack[0].id }, 'notInBackpack'],
    [{ type: 'remove', itemId: foreign.backpack[0].id }, 'notInBackpack'],
    [{ type: 'unequip', itemId: foreign.equipment.shoes!.id }, 'notEquipped'],
  ];
  for (const [command, reason] of cases) {
    assert.deepEqual(residents.change(id, command), { ok: false, reason });
    assert.deepEqual(residents.get(id), saved);
  }
  assert.equal(residents.get(other)!.inventory, foreign);
  change(residents, id, { type: 'equip', itemId: own.id });
  const current = residents.get(id);
  assert.deepEqual(residents.change(id, { type: 'remove', itemId: worn.id }, before.version), {
    ok: false, reason: 'staleVersion',
  });
  assert.equal(residents.get(id), current);
  assert.deepEqual(before, saved);
  const newMap = new Residents();
  assert.notEqual(newMap.create(Daria), id);
  assert.deepEqual(newMap.change(id, { type: 'add', definitionId: 'blueSkirt' }), {
    ok: false, reason: 'unknownUnit',
  });
});

test('ошибка в стартовом комплекте не добавляет в реестр жителя с неполным имуществом', () => {
  const residents = new Residents();
  assert.throws(() => residents.create({ ...Boris, outfit: ['leatherBoots', 'workBoots'] }), /слота shoes/);
  assert.throws(() => residents.create({ ...Daria, outfit: ['greyShirt'] }), /greyShirt/);
  assert.throws(() => residents.create({ ...Daria, backpack: ['absent' as DefinitionId] }), /неизвестный предмет/);
  assert.equal(residents.size, 0);
});

test('недостающая модель отменяет замену и снятие, открывающее скрытую часть тела', () => {
  const available = new Set(['M_Face_Boris', 'M_Beard_Boris', 'M_Hair_Boris', 'M_Shoes_Boris']);
  for (const zone of bodyZones) if (zone !== 'Feet') available.add('M_' + zone);
  const residents = new Residents(available);
  const id = residents.create({ ...Boris, outfit: ['leatherBoots'], backpack: ['workBoots'] });
  const before = residents.get(id)!;
  const { backpack, equipment } = before.inventory;
  const error = { ok: false, reason: 'missingModel' };
  assert.deepEqual(residents.change(id, { type: 'equip', itemId: backpack[0].id }), error);
  assert.deepEqual(residents.change(id, { type: 'unequip', itemId: equipment.shoes!.id }), error);
  assert.equal(residents.get(id), before);
});

test('замена одного слота возвращает всю пару перчаток один раз, кисти выбираются независимо', () => {
  const residents = new Residents();
  const id = residents.create({ ...Boris, backpack: ['archerGlove', 'leatherGloves'] });
  const { equipment, backpack: [single, pair] } = residents.get(id)!.inventory;
  const original = equipment.gloveL!;
  assert.equal(equipment.gloveR, original);
  assert.ok(parts(residents.get(id)!).includes('M_GripL_Boris'));
  assert.ok(!parts(residents.get(id)!).includes('M_GloveL_Leather'));
  change(residents, id, { type: 'equip', itemId: single.id });
  assert.deepEqual(residents.get(id)!.inventory.backpack, [pair, original]);
  assert.equal(residents.get(id)!.inventory.equipment.gloveR, undefined);
  assert.ok(parts(residents.get(id)!).includes('M_PalmR'));
  change(residents, id, { type: 'equip', itemId: pair.id });
  change(residents, id, { type: 'equip', itemId: original.id });
  assert.deepEqual(residents.get(id)!.inventory.backpack, [single, pair]);
  change(residents, id, { type: 'unequip', itemId: equipment.handL!.id });
  assert.ok(parts(residents.get(id)!).includes('M_GloveL_Leather'));
  change(residents, id, { type: 'unequip', itemId: original.id });
  assert.equal(residents.get(id)!.inventory.equipment.gloveR, undefined);
  assert.equal(residents.get(id)!.inventory.equipment.gloveL, undefined);
  assert.ok(parts(residents.get(id)!).includes('M_PalmL'));
});

test('шляпа сохраняет причёску, снятие одежды открывает базовое тело и бельё', () => {
  const residents = new Residents();
  const id = residents.create(Daria);
  const initial = residents.get(id)!;
  assert.ok(parts(initial).includes('F_UnderHat_Daria'));
  const equipped = new Set(Object.values(initial.inventory.equipment));
  for (const item of equipped) change(residents, id, { type: 'unequip', itemId: item.id });
  assert.deepEqual(parts(residents.get(id)!), [
    'F_Hair_Daria', 'F_Face_Daria', ...bodyZones.map((zone) => 'F_' + zone),
  ].sort());
  for (const item of [...equipped].reverse()) change(residents, id, { type: 'equip', itemId: item.id });
  assert.deepEqual(parts(residents.get(id)!), parts(initial));
  assert.deepEqual(residents.get(id)!.inventory.backpack, []);
});

test('у всех вещей каталога проверяется посадка на обоих телах и сохранность экземпляров', () => {
  for (const seed of [Boris, Daria]) {
    const residents = new Residents();
    const id = residents.create({ ...seed, outfit: [] });
    const issued = new Set<ItemId>();
    for (const key of Object.keys(itemCatalog) as DefinitionId[]) {
      const itemId = change(residents, id, { type: 'add', definitionId: key });
      assert.ok(!issued.has(itemId));
      issued.add(itemId);
      const variant = itemCatalog[key].variants[seed.appearance.body];
      const result = residents.change(id, { type: 'equip', itemId });
      assert.equal(result.ok, !!variant, key);
      const { equipment, backpack } = residents.get(id)!.inventory;
      const worn = new Set(Object.values(equipment).map((item) => item.id));
      for (const part of variant ?? []) assert.equal(equipment[part.slot]?.id, itemId, part.mesh);
      assert.equal(worn.size + backpack.length, issued.size);
      assert.deepEqual(new Set([...worn, ...backpack.map((item) => item.id)]), issued);
    }
  }
});
