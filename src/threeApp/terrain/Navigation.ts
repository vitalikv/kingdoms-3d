import type { Ray } from 'three';
import { obstacleRadius, staysAfterHarvest } from './Resources.ts';
import { blockHall, hallClearance, type TownHallSite } from './TownHall.ts';
import { TILE } from './Terrain.ts';
import {
  PROP_KINDS,
  type HeightSampler,
  type NavigationGrid,
  type Patch,
  type PointXZ,
  type PropKind,
} from './TerrainTypes.ts';

// The terrain mesh is displaced on the GPU. Between successive grid edges
// (including the x+z diagonals), the ray and the height are both linear.
export function terrainHit(
  { origin: o, direction: d }: Ray,
  { size, step }: { size: number; step: number },
  at: HeightSampler
) {
  const half = size / 2;
  let t = 0,
    end = d.y < 0 ? -o.y / d.y : Infinity; // stop at the water surface
  for (const axis of ['x', 'z'] as const) {
    if (!d[axis]) {
      if (Math.abs(o[axis]) > half) return null;
      continue;
    }
    const a = (-half - o[axis]) / d[axis],
      b = (half - o[axis]) / d[axis];
    t = Math.max(t, Math.min(a, b));
    end = Math.min(end, Math.max(a, b));
  }
  if (t >= end || !Number.isFinite(end)) return null;
  function edge(start: number, speed: number) {
    if (!speed) return Infinity;
    const u = (start + t * speed) / step;
    const next = speed > 0 ? Math.floor(u) + 1 : Math.ceil(u) - 1;
    return (next * step - start) / speed;
  }
  let tx = edge(o.x, d.x),
    tz = edge(o.z, d.z),
    diagonal = edge(o.x + o.z, d.x + d.z);
  const gap = (r: number) => o.y + r * d.y - at(o.x + r * d.x, o.z + r * d.z);
  let above = gap(t);
  while (t < end) {
    const next = Math.min(tx, tz, diagonal, end),
      height = gap(next);
    if (height <= 0 && above > 0) {
      const r = t + ((next - t) * above) / (above - height);
      return { x: o.x + d.x * r, z: o.z + d.z * r, distance: r };
    }
    if (tx === next) tx += step / Math.abs(d.x);
    if (tz === next) tz += step / Math.abs(d.z);
    if (diagonal === next) diagonal += step / Math.abs(d.x + d.z);
    t = next;
    above = height;
  }
  return null;
}

// Each metre square must be dry at all four corners. This also keeps
// diagonal paths out of narrow streams on the coarser 2048 terrain.
type Obstacles = Record<PropKind, ArrayLike<number>> & Partial<Pick<Patch, 'remaining'>>;

export function walkableGrid(size: number, at: HeightSampler, patches: Obstacles[], hall?: TownHallSite) {
  const half = size / 2,
    free = new Uint8Array(size * size).fill(1);
  for (let j = 0; j <= size; j++)
    for (let i = 0; i <= size; i++) {
      if (at(i - half, j - half) > 0.02) continue;
      const k = j * size + i;
      if (i && j) free[k - size - 1] = 0;
      if (j && i < size) free[k - size] = 0;
      if (i && j < size) free[k - 1] = 0;
      if (i < size && j < size) free[k] = 0;
    }
  for (const patch of patches) blockPatch(free, size, patch);
  if (hall) blockHall(free, size, hall);
  return free;
}

function blockPatch(free: Uint8Array, size: number, patch: Obstacles) {
  for (const kind of PROP_KINDS) {
    const items = patch[kind];
    for (let k = 0; k < items.length; k += 6) {
      if (!staysAfterHarvest(kind) && patch.remaining?.[kind][k / 6] === 0) continue;
      blockObstacle(free, size, kind, items[k], items[k + 2], items[k + 3]);
    }
  }
}

// При исчезновении валуна или залежи проверяем сушу и соседние препятствия.
// Только открываем проходы, поэтому уже выданные маршруты остаются допустимыми.
export function clearDeposit(
  grid: NavigationGrid & { step: number; patches: Patch[]; hall?: TownHallSite },
  at: HeightSampler, patch: Patch, kind: PropKind, index: number
): void {
  if (staysAfterHarvest(kind) || patch.remaining[kind][index]) return;
  const { size, free, hall, patches, step } = grid;
  const items = patch[kind], k = index * 6;
  const x = items[k], z = items[k + 2], radius = obstacleRadius(kind, items[k + 3]);
  const half = size / 2;
  for (let j = Math.max(-half, Math.floor(z - radius)); j <= z + radius && j < half; j++)
    for (let i = Math.max(-half, Math.floor(x - radius)); i <= x + radius && i < half; i++) {
      if ((i + .5 - x) ** 2 + (j + .5 - z) ** 2 > radius ** 2) continue;
      if (hall && hallClearance(hall, i + .5, j + .5) < .74) continue;
      if (Math.min(at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)) > .02)
        free[(j + half) * size + i + half] = 1;
    }
  const span = TILE * step;
  for (const other of patches) {
    if (Math.abs(other.x - patch.x) <= span && Math.abs(other.z - patch.z) <= span)
      blockPatch(free, size, other);
  }
}

export function blockObstacle(free: Uint8Array, size: number, kind: PropKind, x: number, z: number, scale: number) {
  // При расстановке ещё нет готовых Float32Array. Границы должны совпадать
  // с повторным расчётом сетки по позициям и масштабам из переданных буферов.
  x = Math.fround(x) + size / 2;
  z = Math.fround(z) + size / 2;
  const radius = obstacleRadius(kind, Math.fround(scale));
  for (let j = Math.max(0, Math.floor(z - radius)); j <= z + radius && j < size; j++)
    for (let i = Math.max(0, Math.floor(x - radius)); i <= x + radius && i < size; i++)
      if ((i + 0.5 - x) ** 2 + (j + 0.5 - z) ** 2 <= radius * radius) free[j * size + i] = 0;
}

// Test every square crossed by a straight segment, including both
// neighbours when passing exactly through a corner.
function clear(a: PointXZ, b: PointXZ, size: number, free: Uint8Array) {
  const dx = b.x - a.x,
    dz = b.z - a.z,
    sx = Math.sign(dx),
    sz = Math.sign(dz);
  let x = Math.floor(a.x),
    z = Math.floor(a.z);
  const endX = Math.floor(b.x),
    endZ = Math.floor(b.z);
  let k = (z + size / 2) * size + x + size / 2;
  while (x !== endX || z !== endZ) {
    const tx = x === endX ? Infinity : (x + (sx > 0 ? 1 : 0) - a.x) / dx;
    const tz = z === endZ ? Infinity : (z + (sz > 0 ? 1 : 0) - a.z) / dz;
    if (tx === tz && (!free[k + sx] || !free[k + sz * size])) return false;
    if (tx <= tz) {
      x += sx;
      k += sx;
    }
    if (tz <= tx) {
      z += sz;
      k += sz * size;
    }
    if (!free[k]) return false;
  }
  return true;
}

function passesWorker(a: PointXZ, b: PointXZ, p: PointXZ) {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  const t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1);
  if (t <= 0) return false; // allow separating from a close neighbour
  const u = Math.min(1, t);
  return (a.x + u * dx - p.x) ** 2 + (a.z + u * dz - p.z) ** 2 < 0.64 ** 2;
}

export function findPath(
  grid: NavigationGrid,
  from: PointXZ,
  to: PointXZ,
  others: PointXZ[] = []
): PointXZ[] | null {
  return pathsFrom(grid, from, others)(to);
}

// Один обход для всех сторон источника, в том числе если он на другом берегу.
// Повторно используем очередь только в пределах одного выбора цели.
export function pathsFrom({ size, free }: NavigationGrid, origin: PointXZ, others: PointXZ[]) {
  const half = size / 2;
  const cell = (p: PointXZ) => (Math.floor(p.z) + half) * size + Math.floor(p.x) + half;
  const center = (k: number) => ({ x: (k % size) - half + 0.5, z: Math.floor(k / size) - half + 0.5 });
  const start = cell(origin);
  const visible = (a: PointXZ, b: PointXZ) =>
    clear(a, b, size, free) && !others.some((p) => passesWorker(a, b, p));
  let parent: Int32Array, queue: Int32Array;
  let head = 0, tail = 0;
  const offsets = [1, -1, size, -size];
  return (to: PointXZ): PointXZ[] | null => {
    const goal = cell(to);
    if (Math.abs(to.x) >= half || Math.abs(to.z) >= half || !free[goal]) return null;
    if (others.some((p) => Math.hypot(p.x - to.x, p.z - to.z) < 0.64)) return null;
    if (visible(origin, to)) return [to];
    if (!tail) {
      parent = new Int32Array(free.length);
      queue = new Int32Array(free.length);
      for (const p of others) {
        const k = cell(p);
        for (let i = -1; i <= 1; i++)
          for (let j = -1; j <= 1; j++) {
            const n = k + i + j * size, c = center(n);
            if (n !== goal && Math.hypot(c.x - p.x, c.z - p.z) < 0.86) parent[n] = -1;
          }
      }
      queue[tail++] = parent[start] = start;
    }
    while (head < tail && !parent[goal]) {
      const k = queue[head++];
      for (const delta of offsets) {
        const next = k + delta;
        if (free[next] && !parent[next]) {
          parent[next] = k;
          queue[tail++] = next;
        }
      }
    }
    if (parent[goal] <= 0) return null;
    const back = [to, center(goal)];
    for (let k = parent[goal]; k !== start; k = parent[k]) back.push(center(k));
    back.push(center(start));
    const path = [];
    let from = origin;
    while (back.length) {
      let i = 0;
      while (i < back.length && !visible(from, back[i])) i++;
      if (i === back.length) return null;
      from = back[i];
      path.push(from);
      back.length = i;
    }
    return path;
  };
}
