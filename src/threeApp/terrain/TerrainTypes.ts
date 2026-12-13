import type { UnitName } from '../units/Roster.ts';
import type { TownHallSite } from './TownHall.ts';

export interface PointXZ {
  x: number;
  z: number;
}

export type HeightSampler = (x: number, z: number) => number;

export interface HeightGrid {
  size: number;
  step: number;
  cells: number;
  values: Float32Array;
}

export interface StartingParty extends PointXZ {
  yaw: number;
  workers: (PointXZ & { name: UnitName; y: number })[];
}

export const PROP_KINDS = ['pine', 'birch', 'rock', 'berry', 'clay', 'ironOre', 'gold'] as const;
export type PropKind = (typeof PROP_KINDS)[number];
// Each instance keeps the same six floats for position, scale, angle and tint.
// The remaining quantity is indexed separately by the same instance number.
export type Patch = PointXZ & Record<PropKind, Float32Array> & {
  remaining: Record<PropKind, Uint16Array>;
};

export interface SourceInfo {
  kind: PropKind;
  remaining: number;
  capacity: number;
}

export interface NavigationGrid {
  size: number;
  free: Uint8Array;
}

export interface Environment extends HeightGrid, NavigationGrid {
  field: Uint8ClampedArray;
  patches: Patch[];
  startX: number;
  start: StartingParty;
  suggestion: TownHallSite;
  hall?: TownHallSite;
}
