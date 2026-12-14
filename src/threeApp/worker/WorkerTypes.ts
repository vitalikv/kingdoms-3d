import type { MapSettings } from '@/core/MapSettings';
import type { BuildingKind, Goods, Profession } from '@/core/Buildings';
import type { BuildIssue } from '../terrain/Construction';
import type { SaveGame } from '../units/SaveGame';
import type { GameSpeed } from './GameClock';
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
import type { GrowthReport } from '../ai/Growth';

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
  village: string;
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

export type VillageAction =
  | { action: 'autopilot'; enabled: boolean; growth?: boolean }
  | { action: 'begin'; kind: BuildingKind }
  | { action: 'build'; revision: number; draft: number; builder: UnitId }
  | { action: 'turn' | 'cancel' | 'idle' | 'speed' | 'save' }
  | { action: 'center' }
  | { action: 'upgrade'; level: number; resume: boolean; builder: UnitId }
  | { action: 'pauseUpgrade'; level: number }
  | { action: 'invite'; role: Profession; population: number }
  | { action: 'resume'; building: number; builder: UnitId }
  | { action: 'pause' | 'enable' | 'locate'; building: number }
  | { action: 'trade'; building: number; deal: number };

export interface VillageReport {
  speed: GameSpeed;
  center: { level: number; percent?: number; worker?: string };
  autopilot: { enabled: boolean; goal: string; completed: number; growth?: GrowthReport };
  population: number;
  capacity: number;
  idle: number;
  builders: { id: UnitId; label: string; free: boolean }[];
  products: Goods;
  hungry: boolean;
  mealIn: number;
  selected?: number;
  draft?: { kind: BuildingKind; id: number; revision: number; issue?: BuildIssue | 'offscreen' };
  buildings: {
    id: number;
    kind: BuildingKind;
    percent: number;
    worker?: string;
    enabled: boolean;
    farm: boolean;
    waiting: boolean;
    cycle: number;
  }[];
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
  | { type: 'generate'; id: number; settings: MapSettings; settlement?: SettlementSettings; saved?: SaveGame }
  | ({ type: 'village'; mapId: number } & VillageAction)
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
  | { type: 'village'; mapId: number; data: VillageReport }
  | { type: 'notice'; mapId: number; text: string }
  | { type: 'saved'; mapId: number; data: SaveGame }
  | { type: 'loadFailed'; mapId: number }
  | { type: 'menu' }
  | { type: 'cursor'; mapId: number; cursor: MapCursor }
  | {
      type: 'order';
      mapId: number;
      unit: UnitInfo | null;
      state: OrderState;
      work?: WorkInfo;
      task?: string;
      source: SourceInfo | null;
      hallPlaces?: number;
      inventory?: Inventory;
      result?: InventoryResult | StyleResult;
      portrait?: Uint8ClampedArray<ArrayBuffer> | null;
    }
  | { type: 'error'; message: string };
