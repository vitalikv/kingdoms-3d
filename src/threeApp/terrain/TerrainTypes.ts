import type { UnitName } from '../units/Roster.ts';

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

export const PROP_KINDS = ['pine', 'birch', 'rock'] as const;
export type PropKind = (typeof PROP_KINDS)[number];
export type Patch<T = Float32Array> = PointXZ & Record<PropKind, T>;

export interface NavigationGrid {
  size: number;
  free: Uint8Array;
}

export interface Environment extends HeightGrid, NavigationGrid {
  field: Uint8ClampedArray;
  patches: Patch[];
  startX: number;
  start: StartingParty;
}
