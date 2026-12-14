import { plans, type BuildingKind } from '../../core/Buildings.ts';
import { BuildingPlacement } from './BuildingPlacement.ts';
import { hallPoint, type TownHallSite } from './TownHall.ts';
import { findPath, pathsFrom } from './Navigation.ts';
import { obstacleRadius, staysAfterHarvest } from './Resources.ts';
import { TILE } from './Terrain.ts';
import { PROP_KINDS, type HeightSampler, type PointXZ, type Environment } from './TerrainTypes.ts';

export interface Site extends TownHallSite {
  kind: BuildingKind;
  depth: number;
}
export interface Building {
  id: number;
  site: Site;
  progress: number;
  cycle: number;
  enabled: boolean;
  paused?: boolean;
}
export type BuildIssue = 'water' | 'border' | 'slope' | 'occupied' | 'entry' | 'person' | 'bank' | 'river' | 'blocked';
export interface SiteCheck { site: Site; issue?: BuildIssue }
export type Terrain = Pick<Environment, 'hall' | 'size' | 'step' | 'patches' | 'free'>;
type Walker = { position: PointXZ; path: PointXZ[] };
export interface District {
  env: Terrain;
  at: HeightSampler;
  buildings: Building[];
  units: Walker[];
}

export function local(site: Site, point: PointXZ) {
  const x = point.x - site.x, z = point.z - site.z;
  const c = Math.cos(site.yaw), s = Math.sin(site.yaw);
  return { x: x * c - z * s, z: z * c + x * s };
}

export function inside(site: Site, point: PointXZ, extra = 0): boolean {
  const { x, z } = local(site, point);
  return Math.abs(x) < plans[site.kind].width / 2 + extra && Math.abs(z) < site.depth / 2 + extra;
}

export function cell(size: number, p: PointXZ): number {
  return (Math.floor(p.z) + size / 2) * size + Math.floor(p.x) + size / 2;
}

export function transport(site: Site): boolean {
  return site.kind === 'road' || site.kind === 'bridge';
}

// Для проезда проверяем полосу под настилом, для стен добавляем радиус пешехода.
function visit(site: Site, size: number, each: (key: number, p: PointXZ) => void) {
  const radius = Math.ceil(Math.hypot(plans[site.kind].width, site.depth) / 2 + 1);
  for (let z = Math.floor(site.z) - radius; z <= site.z + radius; z++) {
    for (let x = Math.floor(site.x) - radius; x <= site.x + radius; x++) {
      const p = { x: x + .5, z: z + .5 };
      if (inside(site, p, transport(site) ? -.05 : .63)) each(cell(size, p), p);
    }
  }
}

export function markBuilding(env: Pick<Terrain, 'free' | 'size'>, site: Site, complete: boolean): void {
  if (site.kind === 'road' || (site.kind === 'bridge' && !complete)) return;
  visit(site, env.size, k => { env.free[k] = site.kind === 'bridge' ? 1 : 0; });
}

export function deckHeight(site: Site, p: PointXZ, at: HeightSampler): number {
  const end = site.depth / 2, z = local(site, p).z;
  const slope = Math.max(0, Math.min(1, (end - Math.abs(z)) / Math.min(end, 3)));
  const bank = hallPoint(site, 0, Math.sign(z) * end);
  return (.06 + at(bank.x, bank.z)) * (1 - slope) + site.y * slope;
}

function bridgeSite({ at, env }: District, site: Site): BuildIssue | undefined {
  if (site.y > .02) return 'river';
  const bank = (side: number) => {
    for (let d = 1; d <= 56; d += .5) {
      const p = hallPoint(site, 0, d * side);
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) >= env.size / 2 - 2) return;
      if (env.free[cell(env.size, p)] && at(p.x, p.z) > .05) return d;
    }
  };
  const a = bank(-1), b = bank(1);
  if (!a || !b || a + b > 72) return 'bank';
  Object.assign(site, hallPoint(site, 0, (b - a) / 2));
  site.depth = a + b;
  site.y = .65;
  for (const sign of [-1, 1]) {
    const p = hallPoint(site, 0, sign * site.depth / 2);
    site.y = Math.max(site.y, at(p.x, p.z) + .1);
  }
  // Нельзя открыть клетки под валунами на мелководье.
  const limit = site.depth / 2 + TILE * env.step + 4;
  for (const patch of env.patches) {
    if (Math.abs(patch.x - site.x) > limit || Math.abs(patch.z - site.z) > limit) continue;
    for (const kind of PROP_KINDS) {
      const data = patch[kind];
      for (let i = 0; i < data.length; i += 6) {
        if (!staysAfterHarvest(kind) && !patch.remaining[kind][i / 6]) continue;
        if (inside(site, { x: data[i], z: data[i + 2] }, obstacleRadius(kind, data[i + 3]))) return 'occupied';
      }
    }
  }
}

function inspect(district: District, site: Site): BuildIssue | undefined {
  const { env, at, units, buildings } = district;
  const { size, free, hall } = env;
  if (!hall) return 'entry';
  if (site.kind === 'bridge') {
    const issue = bridgeSite(district, site);
    if (issue) return issue;
  }
  const plan = plans[site.kind];
  let low = Infinity, high = -Infinity;
  for (let j = -site.depth / 2; j <= site.depth / 2; j += .5) {
    for (let i = -plan.width / 2; i <= plan.width / 2; i += .5) {
      const p = hallPoint(site, i, j);
      if (Math.max(Math.abs(p.x), Math.abs(p.z)) >= size / 2 - 1) return 'border';
      const h = at(p.x, p.z);
      if (site.kind !== 'bridge' && h <= .02) return 'water';
      low = Math.min(low, h);
      high = Math.max(high, h);
      if (buildings.some(b => inside(b.site, p, .15) &&
          !(site.kind === 'road' && b.site.kind === 'road' && !inside(b.site, site, -.1)))) return 'occupied';
    }
  }
  if (!transport(site)) {
    if (high - low > .95) return 'slope';
    site.y = high - .08;
  }
  let occupied = false;
  visit(site, size, (key, p) => {
    if (!free[key] && (site.kind !== 'bridge' || at(p.x, p.z) > .5)) occupied = true;
  });
  if (occupied) return 'occupied';
  const grid = { size, free: transport(site) ? free : free.slice() };
  markBuilding(grid, site, false);
  const reach = pathsFrom(grid, hall.entrance, []);
  if (!grid.free[cell(size, hall.entrance)]) return 'blocked';
  if (site.kind === 'bridge') {
    const banks = [-1, 1].map(s => hallPoint(site, 0, s * site.depth / 2));
    const near = banks.find(p => reach(p));
    if (!near) return 'entry';
    site.entrance = near;
    const crossing = { size, free: free.slice() };
    markBuilding(crossing, site, true);
    if (!findPath(crossing, banks[0], banks[1])) return 'bank';
  } else if (!reach(site.entrance)) return 'entry';
  if (transport(site)) return;
  for (const { position, path } of units) {
    if (!grid.free[cell(size, position)] || inside(site, position, .55)) return 'person';
    if (!reach(position) || (path.length && !reach(path.at(-1)!))) return 'blocked';
  }
  if (buildings.some(b => !reach(b.site.entrance))) return 'blocked';
}

export function checkSite(district: District, kind: BuildingKind, point: PointXZ, yaw: number): SiteCheck {
  const { depth } = plans[kind];
  const { x, z } = point;
  const entrance = hallPoint({ x, z, yaw }, 0, kind === 'road' ? 0 : depth / 2 + 1.65);
  const site: Site = { kind, x, z, yaw, depth, entrance, y: district.at(x, z) };
  return { site, issue: inspect(district, site) };
}

export class SitePlacement extends BuildingPlacement<SiteCheck> {
  private readonly district: District;

  constructor(district: District, kind: BuildingKind, center: PointXZ, exactYaw?: number) {
    const hall = district.env.hall!;
    let first = checkSite(district, kind, center, exactYaw ?? hall.yaw);
    // У игрока есть подсказка. Планировщик проверяет ровно выбранную им точку и угол.
    if (exactYaw === undefined && first.issue && kind !== 'bridge') {
      search: for (let r = 5; r <= 35; r += 3) {
        // На внешних кольцах постоянный угловой шаг пропускал промежутки между домами.
        const samples = Math.max(16, Math.ceil(2 * Math.PI * r / 3));
        for (let i = 0; i < samples; i++) {
          const p = hallPoint({ x: center.x, z: center.z, yaw: hall.yaw + i * 2 * Math.PI / samples }, 0, r);
          const next = checkSite(district, kind, p, hall.yaw);
          if (!next.issue) { first = next; break search; }
        }
      }
    }
    super(first, kind === 'bridge' ? center : first.site);
    this.district = district;
  }

  protected evaluate(point: PointXZ, yaw: number) {
    return checkSite(this.district, this.current.site.kind, point, yaw);
  }

  // Движение через макет не должно оставлять красный контур после ухода жителя.
  public checkOccupants() {
    const { site, issue } = this.current;
    if (transport(site) || (issue && issue !== 'person' && issue !== 'blocked')) return false;
    const changed = this.district.units.some(u => inside(site, u.position, 1.4) ||
      (u.path.length && inside(site, u.path.at(-1)!, 1.4)));
    if (!changed && !issue) return false;
    const next = this.evaluate(site, site.yaw);
    if (next.issue === issue) return false;
    this.current = next;
    return true;
  }

  public confirm(revision: number) { return this.recheck(revision)?.site; }
}
