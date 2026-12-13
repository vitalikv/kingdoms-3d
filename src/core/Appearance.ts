import { bodyZones, itemCatalog } from './ItemCatalog.ts';
import type { Inventory } from './Inventory.ts';

type MaleVariant = 'Boris' | 'Prokhor' | 'Yaroslav' | 'Ratmir';
type Tone = readonly [number, number, number];

export type Appearance = {
  readonly skinTone: Tone;
  readonly hairTone: Tone;
} & (
  | {
      readonly body: 'M';
      readonly face: MaleVariant;
      readonly hair: MaleVariant | null;
      readonly beard: 'Boris' | 'Prokhor' | 'Ratmir' | null;
    }
  | { readonly body: 'F'; readonly face: 'Daria'; readonly hair: 'Daria' | null; readonly beard: null }
);

// Следуем тем же правилам, что и при примерке в tools/wardrobe.py.
// Порядок деталей не зависит от того, в какой последовательности надевали вещи.
export function visibleParts(appearance: Appearance, equipment: Inventory['equipment']): string[] {
  const { body, face, hair, beard } = appearance;
  const keys = [`${body}_Face_${face}`];
  if (hair) keys.push(`${body}_${equipment.head ? 'UnderHat' : 'Hair'}_${hair}`);
  if (beard) keys.push(`${body}_Beard_${beard}`);

  const covered = new Set<string>();
  for (const item of new Set(Object.values(equipment))) {
    for (const part of itemCatalog[item.definitionId].variants[body]!) {
      // Занятая кисть временно скрывает перчатку на этой стороне.
      if (part.slot === 'gloveL' && equipment.handL) continue;
      if (part.slot === 'gloveR' && equipment.handR) continue;
      keys.push(part.mesh);
      if (part.grip) keys.push(part.grip);
      for (const zone of part.covers) covered.add(zone);
    }
  }
  for (const zone of bodyZones) {
    if (!covered.has(zone)) keys.push(`${body}_${zone}`);
  }
  return keys.sort();
}
