import { itemCatalog, type Body, type DefinitionId, type Slot } from './ItemCatalog.ts';

export type ItemId = `item-${number}`;

export interface Item {
  readonly id: ItemId;
  readonly definitionId: DefinitionId;
}

type Equipment = Partial<Record<Slot, Item>>;

export interface Inventory {
  readonly backpack: readonly Item[];
  readonly equipment: Readonly<Equipment>;
}

export type InventoryCommand =
  | { type: 'add'; definitionId: DefinitionId }
  | { type: 'equip'; itemId: ItemId; slot?: Slot }
  | { type: 'unequip'; itemId: ItemId }
  | { type: 'remove'; itemId: ItemId };

export type InventoryError =
  | 'invalidCommand' | 'unknownDefinition' | 'notInBackpack' | 'notEquipped' | 'incompatibleBody' | 'invalidSlot';

type InventoryChange =
  | { ok: true; inventory: Inventory; itemId: ItemId; equipmentChanged: boolean }
  | { ok: false; reason: InventoryError };

let nextItemId = 0;

function knownDefinition(id: DefinitionId): boolean {
  return typeof id === 'string' && Object.hasOwn(itemCatalog, id);
}

function createItem(definitionId: DefinitionId): Item {
  return Object.freeze({ id: `item-${++nextItemId}` as const, definitionId });
}

function inventory(backpack: Item[], equipment: Equipment): Inventory {
  return Object.freeze({ backpack: Object.freeze(backpack), equipment: Object.freeze(equipment) });
}

export function initialInventory(body: Body, outfit: readonly DefinitionId[], backpack: readonly DefinitionId[]): Inventory {
  if (!outfit.every(knownDefinition) || !backpack.every(knownDefinition)) {
    throw new Error('В стартовых вещах есть неизвестный предмет');
  }
  const equipment: Equipment = {};
  for (const id of outfit) {
    const parts = itemCatalog[id].variants[body];
    if (!parts) throw new Error(`Нет варианта ${id} для тела ${body}`);
    const item = createItem(id);
    for (const { slot } of parts) {
      if (equipment[slot]) throw new Error(`В стартовом комплекте два предмета для слота ${slot}`);
      equipment[slot] = item;
    }
  }
  return inventory(backpack.map(createItem), equipment);
}

// Снимаем весь экземпляр, даже если его вытеснили только из одного слота.
function takeOff(body: Body, equipment: Equipment, item: Item): void {
  for (const { slot } of itemCatalog[item.definitionId].variants[body]!) delete equipment[slot];
}

export function changeInventory(body: Body, current: Inventory, command: InventoryCommand): InventoryChange {
  const { backpack, equipment } = current;
  switch (command?.type) {
    case 'add': {
      if (!knownDefinition(command.definitionId)) return { ok: false, reason: 'unknownDefinition' };
      const item = createItem(command.definitionId);
      const next = inventory([...backpack, item], equipment);
      return { ok: true, inventory: next, itemId: item.id, equipmentChanged: false };
    }
    case 'unequip': {
      const item = Object.values(equipment).find((entry) => entry.id === command.itemId);
      if (!item) return { ok: false, reason: 'notEquipped' };
      const worn = { ...equipment };
      takeOff(body, worn, item);
      const next = inventory([...backpack, item], worn);
      return { ok: true, inventory: next, itemId: item.id, equipmentChanged: true };
    }
    case 'equip':
    case 'remove': {
      const index = backpack.findIndex((entry) => entry.id === command.itemId);
      if (index === -1) return { ok: false, reason: 'notInBackpack' };
      const item = backpack[index];
      const bag = backpack.slice();
      bag.splice(index, 1);
      if (command.type === 'remove') {
        return { ok: true, inventory: inventory(bag, equipment), itemId: item.id, equipmentChanged: false };
      }

      const parts = itemCatalog[item.definitionId].variants[body];
      if (!parts) return { ok: false, reason: 'incompatibleBody' };
      if (command.slot !== undefined && !parts.some((part) => part.slot === command.slot)) {
        return { ok: false, reason: 'invalidSlot' };
      }

      const worn = { ...equipment };
      for (const { slot } of parts) {
        const previous = worn[slot];
        if (previous) {
          takeOff(body, worn, previous);
          bag.push(previous);
        }
        worn[slot] = item;
      }
      return { ok: true, inventory: inventory(bag, worn), itemId: item.id, equipmentChanged: true };
    }
    default:
      return { ok: false, reason: 'invalidCommand' };
  }
}
