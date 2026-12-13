import type { MapSettings } from '@/core/MapSettings';
import type { ResourceKind } from '@/core/ResourceManager';
import type { WorkInfo } from '../units/Gathering';
import type { Inventory, InventoryCommand } from '@/core/Inventory';
import type { InventoryResult, StyleResult, UnitId, UnitInfo } from '@/core/Residents';
import type { Style } from '@/core/Appearance';
import type { PlacementIssue } from '../terrain/Placement';
import type { SourceInfo } from '../terrain/TerrainTypes';
import type { Recording, SettlementSettings, Trial } from '@/core/Benchmark';
import type { Measurement } from '../benchmark/Metrics';
import type { RenderSample } from '../scene/RenderStatistics';

export interface Viewport {
  width: number;
  height: number;
  pixelRatio: number;
  menuRight: number;
}

export interface AssetUrls {
  models: string;
  lod: string[];
  scenery: string;
  hall: string;
  grass: string;
  scree: string;
  cliff: string;
  rock: string;
}

export interface PointerMessage {
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel' | 'pointerleave';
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
      guide: OffscreenCanvas;
      assets: AssetUrls;
      viewport: Viewport;
      reducedMotion: boolean;
    }
  | { type: 'generate'; id: number; settings: MapSettings; settlement?: SettlementSettings }
  | { type: 'placement'; mapId: number; action: 'turn' | 'reset' }
  | { type: 'found'; mapId: number; revision: number }
  | { type: 'trial'; mapId: number; run: number; trial: Trial; recording?: Recording }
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

export type OrderState = 'blocked' | 'empty' | 'walking' | 'idle';
export type MapCursor = 'default' | 'drag' | 'rotate';

export type WorkerToMainMsg =
  | { type: 'measurement'; mapId: number; run: number; data: Measurement }
  | { type: 'idle'; mapId: number; run: number }
  | { type: 'statistics'; mapId: number; data: RenderSample }
  | { type: 'ready'; id: number; population: number; capacity: number; placing: boolean; readyMs: number }
  | { type: 'placement'; mapId: number; revision: number; issue?: PlacementIssue | 'offscreen'; suggested: boolean }
  | { type: 'founded'; mapId: number; population: number; capacity: number }
  | { type: 'stock'; mapId: number; kind: ResourceKind; amount: number }
  | { type: 'menu' }
  | { type: 'cursor'; mapId: number; cursor: MapCursor }
  | {
      type: 'order';
      mapId: number;
      unit: UnitInfo | null;
      state: OrderState;
      work?: WorkInfo;
      source: SourceInfo | null;
      hallPlaces?: number;
      inventory?: Inventory;
      result?: InventoryResult | StyleResult;
      portrait?: Uint8ClampedArray<ArrayBuffer> | null;
    }
  | { type: 'error'; message: string };
