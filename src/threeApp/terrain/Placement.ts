import { roster, unitNames } from '../units/Roster.ts';
import { findPath, walkableGrid } from './Navigation.ts';
import { sampler, TILE } from './Terrain.ts';
import { isTree } from './Resources.ts';
import { PROP_KINDS, type Environment, type HeightSampler, type PointXZ, type StartingParty } from './TerrainTypes.ts';
import { blockHall, hallClearance, hallPoint, levelHallSite, townHallAt, type TownHallSite } from './TownHall.ts';

export type PlacementIssue = 'border' | 'water' | 'slope' | 'occupied' | 'entry' | 'crowd';
export interface PlacementCheck {
  site: TownHallSite;
  start: StartingParty;
  blocked: boolean[];
  issue?: PlacementIssue;
}

export function formation(site: TownHallSite, at: HeightSampler): StartingParty {
  const center = hallPoint(site, 0, 7.45);
  const workers = unitNames.map(name => {
    const { side, forward } = roster[name];
    const p = hallPoint(site, side, 7.45 + forward);
    return { ...p, name, y: at(p.x, p.z) };
  });
  return { ...center, yaw: site.yaw, workers };
}

// Одна проверка для предложенной поляны и произвольного поворота на карте.
export function checkGround(site: TownHallSite, size: number, at: HeightSampler): PlacementIssue | undefined {
  let low = Infinity, high = -Infinity;
  for (let z = -3; z <= 4.5; z += .5) {
    for (let x = -4; x <= 4; x += .5) {
      if (z > 3 && Math.abs(x) > 1.5) continue;
      const p = hallPoint(site, x, z);
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) >= size / 2 - 1) return 'border';
      const h = at(p.x, p.z);
      if (h <= .02) return 'water';
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  }
  if (high - low > 1.3) return 'slope';
}

// Для пяти коротких путей достаточно окрестности крыльца с закрытой границей.
// До подтверждения ни сетка карты, ни рельеф не меняются.
export function checkPlacement(env: Environment, site: TownHallSite): PlacementCheck {
  const at = sampler(env), start = formation(site, at);
  const result: PlacementCheck = { site, start, blocked: [], issue: checkGround(site, env.size, at) };
  if (result.issue) return result;
  const x = Math.floor(site.x), z = Math.floor(site.z);
  const local = (p: PointXZ) => ({ x: p.x - x, z: p.z - z });
  const size = 24, half = size / 2, limit = env.size / 2;
  const free = new Uint8Array(size * size);
  for (let j = 1 - half; j < half - 1; j++) {
    for (let i = 1 - half; i < half - 1; i++) {
      const u = x + i, v = z + j;
      if (u < -limit || u >= limit || v < -limit || v >= limit) continue;
      const open = env.free[(v + limit) * env.size + u + limit];
      if (!open && hallClearance(site, u + .5, v + .5) < .5) {
        const wet = Math.min(at(u, v), at(u + 1, v), at(u, v + 1), at(u + 1, v + 1)) <= .02;
        result.issue = wet ? 'water' : 'occupied';
        return result;
      }
      free[(j + half) * size + i + half] = open;
    }
  }
  blockHall(free, size, { ...site, ...local(site) });
  const open = (p: PointXZ) => free[(Math.floor(p.z) + half) * size + Math.floor(p.x) + half];
  const entrance = local(site.entrance);
  if (!open(entrance)) {
    result.issue = 'entry';
    return result;
  }
  const points = start.workers.map(local);
  result.blocked = points.map((p, index) => !open(p) ||
    !findPath({ size, free }, p, entrance, points.filter((_, i) => index !== i)));
  if (result.blocked.some(Boolean)) result.issue = 'crowd';
  return result;
}

function refreshSite(env: Environment, site: TownHallSite, at: HeightSampler) {
  const { size, step, cells, field, values } = env;
  const cx = Math.round((site.x + size / 2) / step), cz = Math.round((site.z + size / 2) / step);
  const radius = Math.ceil(12 / step) + 1;
  for (let j = Math.max(0, cz - radius); j <= Math.min(cells, cz + radius); j++) {
    for (let i = Math.max(0, cx - radius); i <= Math.min(cells, cx + radius); i++) {
      const k = j * (cells + 1) + i;
      const dx = values[i ? k - 1 : k] - values[i < cells ? k + 1 : k];
      const dz = values[j ? k - cells - 1 : k] - values[j < cells ? k + cells + 1 : k];
      const scale = 127.5 / Math.hypot(dx, dz, 2 * step);
      field[k * 4] = 127.5 + dx * scale;
      field[k * 4 + 1] = 127.5 + dz * scale;
    }
  }
  // Меняем только высоту опоры. Индексы и остатки источников сохраняются.
  const span = TILE * step;
  for (const patch of env.patches) {
    if (patch.x > site.x + 14 || patch.x + span < site.x - 14 ||
        patch.z > site.z + 14 || patch.z + span < site.z - 14) continue;
    for (const kind of PROP_KINDS) {
      const items = patch[kind];
      for (let k = 0; k < items.length; k += 6)
        items[k + 1] = at(items[k], items[k + 2]) - (isTree(kind) ? .24 : 0);
    }
  }
}

/** Выбор принадлежит одной карте. Повторная команда не создаёт второе поселение. */
export class HallPlacement {
  private readonly env: Environment;
  private turns = 0;
  public current: PlacementCheck;
  public revision = 0;

  constructor(env: Environment) {
    this.env = env;
    this.current = checkPlacement(env, env.suggestion);
  }

  public get suggested(): boolean {
    const { site } = this.current, { suggestion } = this.env;
    return !this.turns && site.x === suggestion.x && site.z === suggestion.z;
  }

  public move(point: PointXZ): void {
    if (this.env.hall || !Number.isFinite(point.x) || !Number.isFinite(point.z)) return;
    const yaw = this.env.suggestion.yaw - this.turns * Math.PI / 2;
    this.current = checkPlacement(this.env, townHallAt(point, yaw, sampler(this.env)));
    this.revision++;
  }

  public turn(): void {
    this.turns = (this.turns + 1) % 4;
    this.move(this.current.site);
  }

  public reset(): void {
    this.turns = 0;
    this.move(this.env.suggestion);
  }

  public found(revision: number): boolean {
    const { env } = this;
    if (env.hall || revision !== this.revision) return false;
    const at = sampler(env), previous = this.current.site;
    const site = townHallAt(previous, previous.yaw, at);
    this.current = checkPlacement(env, site);
    if (this.current.issue) return false;
    levelHallSite(env, site);
    refreshSite(env, site, at);
    env.free = walkableGrid(env.size, at, env.patches, site);
    env.start = formation(site, at);
    env.hall = site;
    return true;
  }
}
