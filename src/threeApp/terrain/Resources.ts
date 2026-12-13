import type { ResourceKind } from '../../core/ResourceManager.ts';
import type { Patch, PropKind, SourceInfo } from './TerrainTypes.ts';

export const sourceResource = {
  pine: 'wood',
  birch: 'wood',
  rock: 'stone',
  berry: 'food',
  clay: 'clay',
  ironOre: 'ironOre',
  gold: 'gold',
} as const satisfies Record<PropKind, ResourceKind>;

export function isTree(kind: PropKind) {
  return kind === 'pine' || kind === 'birch';
}

// Пень и опустевший куст по-прежнему занимают место.
export function staysAfterHarvest(kind: PropKind): boolean {
  return isTree(kind) || kind === 'berry';
}

export function obstacleRadius(kind: PropKind, scale: number) {
  const radius = isTree(kind) ? 0.66 + scale * 0.022 : (kind === 'berry' ? 0.8 * scale : scale) + 0.46;
  // Даже на углу сетки объект перекрывает хотя бы одну ячейку.
  return Math.max(Math.SQRT1_2, radius);
}

// Деревья масштабируются по высоте, валуны и месторождения — по радиусу.
export function capacity(kind: PropKind, scale: number): number {
  switch (kind) {
    case 'pine':
    case 'birch': return Math.round(2.4 * scale);
    case 'rock': return Math.max(1, Math.round(12 * scale * scale));
    case 'berry': return Math.round(14 * scale);
    case 'clay': return Math.round(45 * scale * scale);
    case 'ironOre': return Math.round(35 * scale * scale);
    case 'gold': return Math.round(20 * scale * scale);
  }
}

export function sourceInfo(patch: Patch, kind: PropKind, index: number): SourceInfo {
  return {
    kind,
    remaining: patch.remaining[kind][index],
    capacity: capacity(kind, patch[kind][index * 6 + 3]),
  };
}
