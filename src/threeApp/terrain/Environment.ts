import { createMap, elevation, randomGenerator, sampler, smooth, TILE } from './Terrain.ts';
import { checkGround, formation } from './Placement.ts';
import { blockObstacle, walkableGrid } from './Navigation.ts';
import { capacity, isTree, obstacleRadius } from './Resources.ts';
import { hallClearance, hallSite, levelHallSite, type TownHallSite } from './TownHall.ts';
import { roster, partyRadius, unitNames } from '../units/Roster.ts';
import type { MapSettings } from '../../core/MapSettings.ts';
import {
  PROP_KINDS,
  type Environment,
  type HeightGrid,
  type HeightSampler,
  type StartingParty,
  type PropKind,
} from './TerrainTypes.ts';

type TerrainMap = ReturnType<typeof createMap>;

// The two horizontal normal components, soil moisture and ambient shade fit
// in a single RGBA texture. All LODs and the minimap read the same samples.
function surface(map: TerrainMap, grid: HeightGrid) {
  const { size, step, n } = map;
  const { cells, values } = grid;
  const stride = cells + 1;
  const out = new Uint8ClampedArray(values.length * 4);
  const horizon = new Float32Array(stride);

  for (let i = 0; i <= cells; i++) {
    // Sunlight comes from the north-west. Propagate the height of the
    // shadow line towards the east, interpolating across two adjacent rows.
    for (let j = cells; j >= 0; j--) {
      const k = i + j * stride,
        h = values[k];
      const x = i * step - size / 2,
        z = j * step - size / 2;
      const dx = values[i > 0 ? k - 1 : k] - values[i < cells ? k + 1 : k];
      const dz = values[j > 0 ? k - stride : k] - values[j < cells ? k + stride : k];
      const inv = 1 / Math.sqrt(dx * dx + dz * dz + 4 * step * step);
      const sun = (horizon[j] + horizon[Math.max(0, j - 1)]) * 0.5 - 0.86 * step;
      horizon[j] = Math.max(h, sun);
      const shade = smooth(0, 3, sun - h);
      const moisture = n(x / 73 + 1, z / 82 + 41) * 0.53 + n(x / 31, z / 27) * 0.3 + n(x / 9, z / 9) * 0.17;
      out[4 * k] = 127.5 + 127.5 * dx * inv;
      out[4 * k + 1] = 127.5 + 127.5 * dz * inv;
      out[4 * k + 2] = moisture * 255;
      out[4 * k + 3] = 255 - shade * 103;
    }
  }
  return out;
}

// The menu looks at a river or lake. Find a nearby dry, level clearing
// for the party, using the same triangles that will be drawn underfoot.
function startingParty(grid: HeightGrid, startX: number, type: number, benchmark: boolean) {
  const at = sampler(grid);
  const yaw = [-0.24, -0.78, 0.74][type],
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  const benchmarkOffsets = unitNames.map((name) => {
    const { side, forward } = roster[name];
    return { name, dx: c * side + s * forward, dz: -s * side + c * forward };
  });
  let best = Infinity,
    x = 0,
    z = 0;
  function consider(dx: number, dz: number) {
    const u = startX + dx,
      h = at(u, dz);
    if (h < 1.6 || Math.max(Math.abs(u), Math.abs(dz)) > grid.size / 2 - 24) return;
    let rise = 0;
    for (const i of [-2, 0, 2]) for (const j of [-2, 0, 2]) rise = Math.max(rise, Math.abs(at(u + i, dz + j) - h));
    let score = Math.hypot(dx, dz) + rise * 45;
    if (score >= best) return;
    const hall = hallSite({ x: u, z: dz }, yaw, at);
    let slope = 0;
    for (let i = -6; i <= 6; i += 2) for (let j = -6; j <= 6; j += 2) {
      const y = at(hall.x + i, hall.z + j);
      if (y < 0.4) return;
      slope = Math.max(slope, Math.abs(y - hall.y));
    }
    score += 12 * slope + 6 * Math.abs(h - hall.y);
    if (score >= best) return;
    if (!benchmark && checkGround(hall, grid.size, at)) return;
    const points = benchmark
      ? benchmarkOffsets.map(p => ({ x: u + p.dx, z: dz + p.dz }))
      : [...formation(hall, at).workers, hall.entrance];
    for (const p of points) {
      const a = Math.floor(p.x), b = Math.floor(p.z);
      for (let i = a; i <= a + 1; i++) for (let j = b; j <= b + 1; j++) if (at(i, j) <= .02) return;
    }
    best = score;
    x = u;
    z = dz;
  }
  consider(0, 0);
  for (let r = 3; r < best && r < grid.size / 2; r += 3) {
    for (let i = -r; i < r; i += 3) {
      consider(i, -r);
      consider(r, i);
      consider(-i, r);
      consider(-r, -i);
    }
  }
  if (!Number.isFinite(best)) throw new Error('No dry starting area');
  const hall = hallSite({ x, z }, yaw, at);
  if (!benchmark) {
    const group = formation(hall, at);
    return { start: { ...group, workers: [] }, hall };
  }
  levelHallSite(grid, hall);
  const workers = benchmarkOffsets.map(({ name, dx, dz }) => ({ name, x: x + dx, y: at(x + dx, z + dz), z: z + dz }));
  return { start: { x, z, yaw, workers }, hall };
}

function byKind<T>(create: (kind: PropKind) => T): Record<PropKind, T> {
  const result = {} as Record<PropKind, T>;
  for (const kind of PROP_KINDS) result[kind] = create(kind);
  return result;
}

function scatter(map: TerrainMap, grid: HeightGrid, field: Uint8ClampedArray, start: StartingParty, hall: TownHallSite, benchmark: boolean) {
  const { size, step, n, seed, type } = map;
  const { cells } = grid;
  const at = sampler(grid);
  const span = TILE * step,
    count = cells / TILE;
  const patches = Array.from({ length: count * count }, (_, index) => ({
    x: (index % count) * span - size / 2,
    z: Math.floor(index / count) * span - size / 2,
    ...byKind<number[]>(() => []),
  }));
  const random = randomGenerator(seed * 101 + 27);
  const yaw = benchmark ? start.yaw : hall.yaw + .49;
  const sx = Math.sin(yaw), sz = Math.cos(yaw);
  const approach = Math.atan2(start.x - hall.x, start.z - hall.z);
  const ax = Math.sin(approach), az = Math.cos(approach);
  const stride = cells + 1;
  const cell = (x: number, z: number) =>
    Math.round((x + size / 2) / step) + stride * Math.round((z + size / 2) / step);

  function plant(kind: PropKind, x: number, z: number, h: number, scale: number) {
    // Reserve the clearing without rerolling vegetation elsewhere.
    const angle = random() * 2 * Math.PI,
      tint = random();
    const dx = x - start.x,
      dz = z - start.z;
    const clearance = kind === 'rock' ? partyRadius + scale + 1.2 : 7;
    if (dx * dx + dz * dz < clearance * clearance) return false;
    if (Math.abs(x - hall.x) < 14 && Math.abs(z - hall.z) < 14) {
      const margin = isTree(kind) ? 2 + scale * 0.28 : 1.8 + scale;
      if (hallClearance(hall, x, z) < margin) return false;
    }
    // На узком экране камера смотрит через отряд прямо на ратушу.
    const along = dx * sx + dz * sz;
    if (kind !== 'rock' && along > 0 && along < 23 && Math.abs(dx * sz - dz * sx) < 4) return false;
    if (isTree(kind) && along > 0 && along < 28 && Math.abs(dx * az - dz * ax) < 4.4) return false;
    const patch = patches[Math.floor((x + size / 2) / span) + count * Math.floor((z + size / 2) / span)];
    patch[kind].push(x, h, z, scale, angle, tint);
    const radius = ((kind === 'pine' ? 0.31 : kind === 'birch' ? 0.47 : 1.4) * scale) / step;
    const r = Math.ceil(radius);
    const u = (x + size / 2) / step,
      v = (z + size / 2) / step;
    for (let j = Math.max(0, Math.floor(v) - r); j <= Math.min(cells, v + r); j++)
      for (let i = Math.max(0, Math.floor(u) - r); i <= Math.min(cells, u + r); i++) {
        const d = ((i - u) ** 2 + (j - v) ** 2) / (radius * radius);
        if (d > 1) continue;
        const k = 4 * (i + j * stride) + 3;
        field[k] *= 1 - 0.49 * (1 - d) ** 2;
      }
    return true;
  }

  const gap = 3.35;
  for (let j = -size / 2; j < size / 2 - gap; j += gap)
    for (let i = -size / 2; i < size / 2 - gap; i += gap) {
      const x = i + (0.07 + 0.86 * random()) * gap,
        z = j + (0.07 + 0.86 * random()) * gap;
      const h = at(x, z);
      if (h < -0.5 || h > 83) continue;
      const k = cell(x, z) * 4;
      const steep = ((field[k] - 128) ** 2 + (field[k + 1] - 128) ** 2) / 16256;
      const moisture = field[k + 2] / 255;
      const woods = moisture * 0.72 + 0.28 * n(x / 124 + 53, z / 122 - 43);
      const forest = smooth(0.41, 0.66, woods) * (1 - smooth(0.11, 0.51, steep));
      const timberline = 1 - smooth(23, 36, h + 7 * (moisture - 0.5));
      const grow = smooth(0.55, 2, h) * timberline;
      if (random() < (0.009 + 0.85 * forest) * grow) {
        const pine =
          random() < (type === 2 ? 0.79 : 0.37) + 0.46 * smooth(4, 23, h) + 0.44 * (n(x / 39, z / 36) - 0.5);
        const scale = (pine ? 12 : 9) * (0.48 + 0.66 * random()) * (0.73 + 0.27 * timberline);
        plant(pine ? 'pine' : 'birch', x, z, h - 0.24, scale);
      } else if (random() < (h < 1.6 ? 0.24 : 0.009 + 0.07 * steep) && steep < 0.68) {
        const scale = 0.3 + random() ** 3 * (h < 1.6 ? 1.32 : 1.55 + steep * 2.7);
        const group = 2 + Math.floor(random() * 4);
        for (let k = 0; k < group; k++) {
          const u = x + (random() - 0.5) * scale * 3,
            v = z + (random() - 0.5) * scale * 3;
          if (Math.max(Math.abs(u), Math.abs(v)) >= size / 2) continue;
          const y = at(u, v);
          if (y > -0.48) plant('rock', u, v, y, scale * (k === 0 ? 1 : 0.19 + 0.46 * random()));
        }
      }
    }

  // Сетка леса и валунов позволяет проверять свободное место через границы участков.
  const free = walkableGrid(size, at, patches, benchmark ? hall : undefined);
  scatterSources(map, start, at, free, plant);
  const tiles = patches.map((patch) => {
    const items = byKind((kind) => new Float32Array(patch[kind]));
    const remaining = byKind((kind) => {
      const amounts = new Uint16Array(items[kind].length / 6);
      for (let i = 0; i < amounts.length; i++) amounts[i] = capacity(kind, items[kind][i * 6 + 3]);
      return amounts;
    });
    return { x: patch.x, z: patch.z, ...items, remaining };
  });
  return { patches: tiles, free };
}

type GroundSource = 'berry' | 'clay' | 'ironOre' | 'gold';

function scatterSources(
  { size, seed, n }: TerrainMap,
  start: StartingParty,
  at: HeightSampler,
  free: Uint8Array,
  place: (kind: GroundSource, x: number, z: number, y: number, scale: number) => boolean
) {
  const random = randomGenerator(seed * 313 + 41);
  const half = size / 2;

  function add(kind: GroundSource, x: number, z: number) {
    const h = at(x, z);
    if (h < 0.4 || (kind === 'berry' && h > 32)) return false;
    const scale = kind === 'berry' ? 0.84 + 0.38 * random() : 1.12 + 0.68 * random();
    // Оставляем свободный подход и отбрасываем крутые склоны и кромку воды.
    const margin = obstacleRadius(kind, scale) + 0.8;
    if (Math.max(Math.abs(x), Math.abs(z)) + margin >= half) return false;
    for (let j = Math.floor(z - margin); j <= z + margin; j++)
      for (let i = Math.floor(x - margin); i <= x + margin; i++) {
        if ((i + 0.5 - x) ** 2 + (j + 0.5 - z) ** 2 > margin * margin) continue;
        if (!free[(j + half) * size + i + half]) return false;
        if (Math.abs(at(i + 0.5, j + 0.5) - h) > scale * 0.48) return false;
      }
    if (!place(kind, x, z, h, scale)) return false;
    blockObstacle(free, size, kind, x, z, scale);
    return true;
  }

  // Сначала ищем места за отрядом, на том же берегу, что и стартовая поляна.
  function nearby(kind: GroundSource, distance: number, side: number) {
    for (let i = 0; i < 80; i++) {
      const angle = start.yaw + (i < 2 ? (i ? -side : side) * 2.48 : random() * Math.PI * 2);
      const r = distance + i * 0.24;
      const dx = Math.sin(angle), dz = Math.cos(angle);
      let dry = true;
      for (let d = 1; d < r; d++) {
        if (at(start.x + d * dx, start.z + d * dz) < 0.1) {
          dry = false;
          break;
        }
      }
      if (dry && add(kind, start.x + r * dx, start.z + r * dz)) return;
    }
  }
  nearby('berry', 7.4, -1);
  nearby('clay', 13, 1);
  nearby('ironOre', 23, -1);
  nearby('gold', 42, 1);

  for (let i = 0; i < size * size / 120; i++) {
    const x = (random() - 0.5) * size, z = (random() - 0.5) * size;
    const h = at(x, z);
    if (h < 0.4) continue;
    // Ягоды растут группами на полянах, глина чаще у воды, руды чаще на возвышенностях.
    const roll = random();
    if (roll < 0.45 && n(x / 37, z / 42) > 0.4) {
      if (add('berry', x, z)) {
        const a = random() * Math.PI * 2;
        add('berry', x + 3.2 * Math.cos(a), z + 3.2 * Math.sin(a));
      }
    } else if (roll > 0.9 || (roll > 0.68 && h < 3)) {
      add('clay', x, z);
    } else if (roll > 0.72 || (roll > 0.53 && h > 9)) {
      add(random() < 0.22 ? 'gold' : 'ironOre', x, z);
    }
  }
}

export function generateEnvironment(settings: MapSettings, mode: 'player' | 'benchmark' = 'player'): Environment {
  const benchmark = mode === 'benchmark';
  const map = createMap(settings);
  const grid = elevation(map);
  const startX = map.type === 0 ? map.river(0) : map.type === 1 ? -37 : 0;
  const { start, hall } = startingParty(grid, startX, map.type, benchmark);
  const field = surface(map, grid);
  const { patches, free } = scatter(map, grid, field, start, hall, benchmark);
  return { ...grid, field, patches, startX, start, suggestion: hall, hall: benchmark ? hall : undefined, free };
}
