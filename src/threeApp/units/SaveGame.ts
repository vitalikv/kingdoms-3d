import { centerLevels, kinds, type Goods } from '../../core/Buildings.ts';
import { SIZES, TYPES, type MapSettings } from '../../core/MapSettings.ts';
import { resourceKinds, type ResourceKind } from '../../core/ResourceManager.ts';
import type { ResidentSeed } from '../../core/Residents.ts';
import { capacity } from '../terrain/Resources.ts';
import { PROP_KINDS, type PropKind, type PointXZ } from '../terrain/TerrainTypes.ts';
import { markBuilding, type Building } from '../terrain/Construction.ts';
import { walkableGrid } from '../terrain/Navigation.ts';
import type { PropHit } from '../interaction/PropPicking.ts';
import type { WorkSave } from './Gathering.ts';
import type { UnitName } from './Roster.ts';
import type { CenterState, Village } from './Village.ts';
import type { AIState } from '../ai/SettlementAI.ts';
import type { GameSpeed } from '../worker/GameClock.ts';

export interface SaveGame {
  version: 1;
  ai?: AIState;
  speed?: GameSpeed;
  center?: CenterState;
  settings: MapSettings;
  hall: PointXZ & { yaw: number };
  deposits: [number, PropKind, number, number][];
  stock: Partial<Record<ResourceKind, number>>;
  products: Goods;
  buildings: Building[];
  mealTime: number;
  hungry: boolean;
  residents: (PointXZ & {
    name: UnitName;
    yaw: number;
    seed: ResidentSeed;
    phase: number;
    path: PointXZ[];
    work: WorkSave;
    building?: number;
    stopped: boolean;
  })[];
}

export function readSave(raw: string): SaveGame {
  const data = JSON.parse(raw);
  if (data?.version !== 1 || !data.hall || !SIZES.includes(data.settings?.size) ||
      !Number.isInteger(data.settings.type) || !TYPES[data.settings.type] ||
      !Number.isInteger(data.settings.seed) || !Array.isArray(data.deposits) ||
      !Array.isArray(data.buildings) || !Array.isArray(data.residents) || data.residents.length < 5)
    throw new Error('Сохранение повреждено или устарело');
  return data;
}

/** Карта воспроизводится по коду. Храним только изменившиеся остатки и состояние игры. */
export function saveGame(v: Village, settings: MapSettings, speed: GameSpeed = 1): SaveGame {
  const { x, z, yaw } = v.env.hall!;
  const deposits: SaveGame['deposits'] = [];
  for (const [i, patch] of v.env.patches.entries()) for (const kind of PROP_KINDS) {
    const amounts = patch.remaining[kind];
    for (let j = 0; j < amounts.length; j++)
      if (amounts[j] !== capacity(kind, patch[kind][j * 6 + 3])) deposits.push([i, kind, j, amounts[j]]);
  }
  const residents = v.units.map(unit => {
    const { givenName, age, profession, stats, appearance, inventory } = v.party.residents.get(unit.id)!;
    const outfit = [...new Set(Object.values(inventory.equipment))].map(item => item.definitionId);
    const backpack = inventory.backpack.map(item => item.definitionId);
    return {
      name: unit.name, x: unit.position.x, z: unit.position.z, yaw: unit.yaw,
      seed: { givenName, age, profession, stats, appearance, outfit, backpack },
      path: unit.path, phase: unit.phase, work: v.party.gathering.save(unit.id),
      building: v.jobs.get(unit)?.id, stopped: v.stopped.has(unit),
    };
  });
  const stock = Object.fromEntries(resourceKinds.map(k => [k, v.stock.get(k)]));
  return structuredClone({
    version: 1, settings, speed, hall: { x, z, yaw }, deposits, stock, residents, ai: v.ai.save(v.units),
    center: v.center, products: v.products, buildings: v.buildings, mealTime: v.mealTime, hungry: v.hungry,
  });
}

export function restoreGame(v: Village, data: SaveGame, deplete: (target: PropHit) => void) {
  const { env, at, party } = v;
  if (!env.hall || v.units.length) throw new Error('Требуется новая карта с центром поселения');
  // В старом формате центр сразу был готовой ратушей.
  const center = data.center === undefined ? { level: centerLevels.length - 1 } : data.center;
  if (!center || !Number.isInteger(center.level) || !centerLevels[center.level])
    throw new Error('Некорректный уровень центра');
  v.center.level = center.level;
  if (center.upgrade !== undefined) {
    const job = center.upgrade;
    if (!v.nextLevel || !job || job.id !== 0 || !Number.isFinite(job.progress) ||
        job.progress < 0 || job.progress >= 1 || typeof job.paused !== 'boolean')
      throw new Error('Некорректное улучшение центра');
    v.center.upgrade = { id: 0, progress: job.progress, paused: job.paused };
  }
  for (const [i, kind, index, left] of data.deposits) {
    const patch = env.patches[i];
    if (!patch?.remaining[kind]?.[index] || !Number.isInteger(left) || left < 0 || left > patch.remaining[kind][index])
      throw new Error('Некорректный запас источника');
    patch.remaining[kind][index] = left;
    if (!left) deplete({ patch, kind, index });
  }
  env.free = walkableGrid(env.size, at, env.patches, env.hall);
  for (const b of data.buildings) {
    if (!kinds.includes(b.site.kind) || b.id !== v.buildings.length + 1 ||
        !(b.progress >= 0 && b.progress <= 1) || !(b.site.depth > 0 && b.site.depth <= 72) ||
        ![b.site.x, b.site.y, b.site.z, b.site.yaw].every(Number.isFinite))
      throw new Error('Некорректная постройка');
    markBuilding(env, b.site, b.progress === 1);
    v.buildings.push(b);
  }
  for (const k of resourceKinds) v.stock.set(k, data.stock[k] ?? 0);
  for (const key of Object.keys(v.products) as (keyof Goods)[]) {
    const n = data.products[key];
    if (!Number.isSafeInteger(n) || n < 0) throw new Error('Некорректный запас изделий');
    v.products[key] = n;
  }
  v.mealTime = data.mealTime;
  v.hungry = data.hungry;
  for (const r of data.residents) {
    if (![r.x, r.z, r.yaw].every(Number.isFinite) || !Array.isArray(r.path)) throw new Error('Житель вне карты');
    const unit = party.add({ ...r, y: party.ground!(r.x, r.z) });
    unit.path = r.path;
    unit.phase = r.phase;
    party.gathering.restore(unit, r.work);
    if (r.stopped) v.stopped.add(unit);
    if (r.building !== undefined) {
      const job = r.building === 0 ? v.center.upgrade : v.buildings[r.building - 1];
      if (!job || v.worker(job) || job.paused || (r.building === 0 && !v.builder(unit)))
        throw new Error('Некорректное назначение работника');
      v.jobs.set(unit, job);
    }
    unit.sync();
  }
  v.ai.restore(v.units, data.ai);
}
