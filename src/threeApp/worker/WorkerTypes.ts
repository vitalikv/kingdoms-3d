import type { MapSettings } from '@/core/MapSettings';
import type { Inventory, InventoryCommand } from '@/core/Inventory';
import type { InventoryResult, StyleResult, UnitId, UnitInfo } from '@/core/Residents';
import type { Style } from '@/core/Appearance';
import type { SourceInfo } from '../terrain/TerrainTypes';

export interface Viewport {
  width: number;
  height: number;
  pixelRatio: number;
  menuRight: number;
}

export interface AssetUrls {
  models: string;
  scenery: string;
  grass: string;
  scree: string;
  cliff: string;
  rock: string;
}

export interface PointerMessage {
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';
  pointerId: number;
  pointerType: string;
  button: number;
  x: number;
  y: number;
}

export type MainToWorkerMsg =
  | {
      type: 'init';
      canvas: OffscreenCanvas;
      mini: OffscreenCanvas;
      assets: AssetUrls;
      viewport: Viewport;
      reducedMotion: boolean;
    }
  | { type: 'generate'; id: number; settings: MapSettings }
  | { type: 'inventory'; mapId: number; unitId: UnitId; version: number; command: InventoryCommand }
  | { type: 'style'; mapId: number; unitId: UnitId; version: number; style: Style }
  | { type: 'resize'; viewport: Viewport }
  | { type: 'mode'; playing: boolean; viewport: Viewport }
  | { type: 'motion'; reducedMotion: boolean }
  | { type: 'overview'; enabled: boolean }
  | { type: 'center' | 'north' | 'blur' | 'deselect' }
  | { type: 'zoom'; factor: number }
  | { type: 'wheel'; deltaY: number }
  | { type: 'locate'; x: number; y: number }
  | { type: 'keydown' | 'keyup'; code: string }
  | PointerMessage;

export type OrderState = 'blocked' | 'walking' | 'idle';

export type WorkerToMainMsg =
  | { type: 'ready'; id: number; population: number }
  | { type: 'menu' }
  | { type: 'drag'; active: boolean }
  | {
      type: 'order';
      mapId: number;
      unit: UnitInfo | null;
      state: OrderState;
      source: SourceInfo | null;
      inventory?: Inventory;
      result?: InventoryResult | StyleResult;
      portrait?: Uint8ClampedArray<ArrayBuffer> | null;
    }
  | { type: 'error'; message: string };
