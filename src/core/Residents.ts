import { visibleParts, withStyle, type Appearance, type Style } from './Appearance.ts';
import { changeInventory, initialInventory } from './Inventory.ts';
import type { Inventory, InventoryCommand, InventoryError, ItemId } from './Inventory.ts';
import type { DefinitionId } from './ItemCatalog.ts';

export type UnitId = `unit-${number}`;

export const professions = {
  woodcutter: 'Лесоруб',
  farmer: 'Фермерка',
  miner: 'Рудокоп',
  archer: 'Лучник',
  swordsman: 'Мечник',
} as const;

interface Characteristics {
  readonly health: number;
  readonly maxHealth: number;
  readonly strength: number;
  readonly agility: number;
  readonly endurance: number;
  readonly intelligence: number;
}

interface Profile {
  readonly givenName: string;
  readonly age: number;
  readonly profession: keyof typeof professions;
  readonly stats: Characteristics;
}

export interface ResidentSeed extends Profile {
  readonly appearance: Appearance;
  readonly outfit: readonly DefinitionId[];
  readonly backpack?: readonly DefinitionId[];
}

export interface Resident extends Profile {
  readonly id: UnitId;
  readonly version: number;
  readonly appearance: Appearance;
  readonly inventory: Inventory;
}

export interface UnitInfo extends Profile {
  readonly id: UnitId;
  readonly version: number;
  readonly portrait: Appearance['face'];
  readonly body: Appearance['body'];
  readonly style: Style;
}

export type InventoryResult =
  | { ok: true; version: number; itemId: ItemId; equipmentChanged: boolean }
  | { ok: false; reason: InventoryError | 'unknownUnit' | 'staleVersion' | 'missingModel' };

export type StyleResult =
  | { ok: true; version: number }
  | { ok: false; reason: 'unknownUnit' | 'staleVersion' | 'missingModel' | 'invalidStyle' };

// Счётчики продолжаются при смене карты в том же воркере. Старые ID не переиспользуются.
let nextUnitId = 0;

/** Личные данные жителей одной карты. В сцене достаточно хранить UnitId. */
export class Residents {
  public onAppearanceChange?: (resident: Resident) => void;
  private readonly members = new Map<UnitId, Resident>();
  private readonly availableParts?: ReadonlySet<string>;

  constructor(availableParts?: ReadonlySet<string>) {
    this.availableParts = availableParts;
  }

  public get size(): number {
    return this.members.size;
  }

  public create(seed: ResidentSeed): UnitId {
    const { givenName, age, profession, stats, outfit, backpack = [] } = seed;
    const appearance = structuredClone(seed.appearance);
    Object.freeze(appearance.skinTone);
    Object.freeze(appearance.hairTone);
    Object.freeze(appearance);
    const inventory = initialInventory(appearance.body, outfit, backpack);
    if (!this.hasModels(appearance, inventory)) throw new Error('Неполный комплект моделей для ' + givenName);

    const id: UnitId = `unit-${++nextUnitId}`;
    this.members.set(id, Object.freeze({
      id, version: 0, givenName, age, profession, stats: Object.freeze({ ...stats }), appearance, inventory,
    }));
    return id;
  }

  public get(id: UnitId): Resident | undefined {
    return this.members.get(id);
  }

  public info(id: UnitId): UnitInfo {
    const { version, givenName, age, profession, stats, appearance } = this.members.get(id)!;
    const { face: portrait, body, hair, beard } = appearance;
    return { id, version, givenName, age, profession, stats, portrait, body, style: { hair, beard } };
  }

  public restyle(id: UnitId, style: Style, expectedVersion: number): StyleResult {
    const current = this.members.get(id);
    if (!current) return { ok: false, reason: 'unknownUnit' };
    if (current.version !== expectedVersion) return { ok: false, reason: 'staleVersion' };
    const appearance = style && withStyle(current.appearance, style);
    if (!appearance) return { ok: false, reason: 'invalidStyle' };
    if (!this.hasModels(appearance, current.inventory)) return { ok: false, reason: 'missingModel' };
    const version = current.version + 1;
    const next = Object.freeze({ ...current, version, appearance: Object.freeze(appearance) });
    this.members.set(id, next);
    this.onAppearanceChange?.(next);
    return { ok: true, version };
  }

  public change(id: UnitId, command: InventoryCommand, expectedVersion?: number): InventoryResult {
    const current = this.members.get(id);
    if (!current) return { ok: false, reason: 'unknownUnit' };
    if (expectedVersion !== undefined && expectedVersion !== current.version) {
      return { ok: false, reason: 'staleVersion' };
    }

    const result = changeInventory(current.appearance.body, current.inventory, command);
    if (!result.ok) return result;
    const { inventory, itemId, equipmentChanged } = result;
    if (equipmentChanged && !this.hasModels(current.appearance, inventory)) {
      return { ok: false, reason: 'missingModel' };
    }

    const version = current.version + 1;
    const next = Object.freeze({ ...current, version, inventory });
    this.members.set(id, next);
    if (equipmentChanged) this.onAppearanceChange?.(next);
    return { ok: true, version, itemId, equipmentChanged };
  }

  private hasModels(appearance: Appearance, inventory: Inventory): boolean {
    const available = this.availableParts;
    return !available || visibleParts(appearance, inventory.equipment).every((key) => available.has(key));
  }
}
