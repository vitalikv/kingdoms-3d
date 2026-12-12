import type { MapSettings } from '../../core/MapSettings.ts';
import type { HeightSampler, HeightGrid, PointXZ } from './TerrainTypes.ts';

// В мировых координатах X направлен на восток, Z на юг. Уровень воды равен нулю.
export const TILE = 64; // cells per terrain tile
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
export function smooth(a: number, b: number, n: number) {
  const t = clamp((n - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function randomGenerator(seed: number) {
  let n = seed | 0;
  return () => {
    n = (n + 0x6d2b79f5) | 0;
    let x = Math.imul(n ^ (n >>> 15), 1 | n);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function noiseGenerator(rng: () => number) {
  const table = Float32Array.from({ length: 65536 }, rng);
  return (x: number, z: number) => {
    const i = Math.floor(x),
      j = Math.floor(z);
    const a = i & 255,
      b = (i + 1) & 255,
      c = (j & 255) << 8,
      d = ((j + 1) & 255) << 8;
    const u = (x - i) ** 2 * (3 - 2 * (x - i)),
      v = (z - j) ** 2 * (3 - 2 * (z - j));
    return mix(mix(table[c + a], table[c + b], u), mix(table[d + a], table[d + b], u), v);
  };
}

const ridge = (v: number) => 1 - Math.abs(2 * v - 1);

export function createMap({ seed, size, type }: MapSettings) {
  const n = noiseGenerator(randomGenerator(seed));
  const random = randomGenerator(seed + 1359);
  const half = size / 2;
  const phase = random() * Math.PI * 2;
  const width = 10 + random() * 3;
  const frequency = 32 + random() * 9;

  // Two bends in the foreground, with longer meanders upstream and downstream.
  function river(z: number) {
    const t = z / frequency;
    return (
      32 * Math.sin(t + 0.26) +
      12 * Math.sin(0.53 * t + phase) +
      (n(z / 125 + 9, 23) - 0.5) * Math.min(145, size * 0.16) * smooth(35, 160, Math.abs(z)) +
      (n(z / 29, 61) - 0.5) * 6
    );
  }

  const mouth = river(-half * 0.42);
  function channel(x: number, z: number) {
    const dx = x - river(z);
    const main = Math.abs(dx) - width * (0.72 + 0.55 * n(11, z / 56)) + (n(x / 8, z / 11) - 0.5) * 2.5;
    const dz = z + half * 0.42 + Math.sin((x - mouth) / 31) * 17 + (x - mouth) * 0.35;
    const tributary = Math.hypot(Math.max(0, x - mouth), dz) - 3 - 3 * n(x / 30, 52);
    return Math.min(main, tributary);
  }

  // The shoreline is a signed distance. Warp the basins before cutting them
  // into the hills, so bays, peninsulas and islands share the same contours.
  function basins(x: number, z: number) {
    const u = x + 34 * (n(x / 48, z / 49) - 0.5) + 9 * (n(x / 13, z / 14) - 0.5);
    const v = z + 41 * (n(x / 58 + 30, z / 60) - 0.5) + 9 * (n(x / 17 + 37, z / 16) - 0.5);
    const lake = Math.hypot((u + 0.32 * v) * 1.32, v * 0.76) - 57;
    const outer = 220 * (n(u / 129 + 41, v / 143 + 7) - 0.257) + 32 * (0.5 - n(v / 52, u / 44));
    return Math.min(lake, Math.max(outer, 118 - Math.hypot(x, z)));
  }

  function height(x: number, z: number) {
    const a = n(x / 79 + 33, z / 81 + 55) - 0.5;
    const b = n(x / 28 + 19, z / 27 + 68) - 0.5;
    const fine = n(x / 7, z / 6) - 0.5;
    const grit = n(x * 0.45 + 11, z * 0.45) - 0.5;
    const u = x + 47 * a + 14 * b + 3 * fine;
    const v = z + 45 * (n(z / 83, x / 68) - 0.5) + 12 * (n(x / 26, z / 24) - 0.5) + 2 * fine;
    const valley =
      type === 0
        ? channel(x, z)
        : type === 1
          ? basins(x, z)
          : 265 * (n(u / 149 + 28, v / 146 - 18) - 0.085) + Math.max(0, 78 - Math.hypot(x, z));
    const corner = Math.pow((x / half) ** 6 + (z / half) ** 6, 1 / 6);
    const coast = Math.min(
      half - 6 - Math.max(Math.abs(x), Math.abs(z)),
      half * (0.933 - corner) + Math.min(half * 0.19, 93) * a + 21 * b + 5 * fine
    );
    const bank = Math.min(coast, valley);

    // Low floodplain, rolling foothills, then chains of broken ridges.
    const low = n(u / 97 + 17, v / 104 - 24);
    const mass = n((u + 0.36 * v) / 184 + 31, (v - 0.36 * u) / 223 + 4);
    // Reserve the mountain relief for isolated high points of the noise field.
    const rise = smooth(type === 2 ? 0.47 : 0.59, 0.91, mass + 0.17 * a);
    const range = ridge(n((u + 0.52 * v) / 111 + 41, (v - 0.52 * u) / 154 - 58));
    const crest = ridge(n(u / 46 + 37, v / 49 + 47));
    const crags = ridge(n((u - v) / 23, (u + v) / 28));
    const rugged = 0.05 + 0.71 * range ** 4 + 0.17 * crest * crest + 0.07 * crags;
    const peaks = (type === 2 ? 48 : 36) * rise * rugged;
    const highland = type === 2 ? 1 - 0.83 * (1 - smooth(5, 91, Math.hypot(x, z))) : 1;
    const foothills = 2.4 + low * low * 12 + 2.4 * b + 0.53 * fine + 0.19 * grit;
    const beach = bank * (0.192 + 0.208 * n(x / 23 + 4, z / 39 + 12)) + 0.47 * fine + 0.17 * grit;
    const waterbed = Math.max(-7 - 2 * b, beach);
    const plain = type === 2 ? 0 : 35 + 54 * a + 23 * b;
    const flats = mix(waterbed, highland * foothills, smooth(1, 25 + 14 * low, bank));
    const slope = smooth(6 + plain, 95 + plain + 24 * a, bank);
    return flats + highland * peaks * (1 + 0.13 * fine + 0.067 * grit) * slope;
  }
  return { seed, size, type, step: Math.max(1, size / 1024), n, height, river };
}

// Match the two triangles of each visible cell including the diagonal.
export function sampler({
  size,
  cells,
  values,
}: {
  size: number;
  cells: number;
  values: ArrayLike<number>;
}): HeightSampler {
  return (x: number, z: number) => {
    const u = clamp(x / size + 0.5) * cells,
      v = clamp(z / size + 0.5) * cells;
    const i = Math.min(cells - 1, Math.floor(u)),
      j = Math.min(cells - 1, Math.floor(v));
    const stride = cells + 1,
      k = i + j * stride,
      dx = u - i,
      dz = v - j;
    const b = values[k + 1],
      c = values[k + stride];
    return dx + dz <= 1
      ? values[k] * (1 - dx - dz) + b * dx + c * dz
      : values[k + stride + 1] * (dx + dz - 1) + b * (1 - dz) + c * (1 - dx);
  };
}

export function elevation(map: ReturnType<typeof createMap>): HeightGrid {
  const { size, step, height } = map;
  const cells = size / step,
    stride = cells + 1;
  const values = new Float32Array(stride * stride);
  for (let j = 0, k = 0; j <= cells; j++)
    for (let i = 0; i <= cells; i++) values[k++] = height(step * i - size * 0.5, step * j - size * 0.5);
  return { size, step, cells, values };
}

// Keep the focus in sight even if the camera and its target are on
// opposite sides of a ridge. Follow the user's pitch again on open ground.
export function clearPitch(
  at: HeightSampler,
  focus: PointXZ & { y: number },
  yaw: number,
  pitch: number,
  distance: number
) {
  const sx = Math.sin(yaw),
    sz = Math.cos(yaw);
  const reach = distance * Math.cos(pitch);
  let slope = Math.tan(pitch);
  for (let d = Math.min(1, reach); d <= reach && d < distance; d += Math.max(1, d * 0.028)) {
    const ground = at(focus.x + d * sx, focus.z + d * sz);
    const margin = 0.35 + (Math.min(4, distance * 0.36) * d) / reach;
    slope = Math.max(slope, (ground + margin - focus.y) / d);
  }
  return Math.atan(slope);
}

// Keep every vertex on a tile boundary even when the interior uses a
// coarser grid. A fan in each boundary cell joins the two resolutions.
export function tileIndices(step: number): number[] {
  const index = [];
  const id = (x: number, z: number) => z * (TILE + 1) + x;
  for (let z = 0; z < TILE; z += step)
    for (let x = 0; x < TILE; x += step) {
      const r = x + step,
        b = z + step;
      if (step === 1 || (x > 0 && z > 0 && r < TILE && b < TILE)) {
        index.push(id(x, z), id(x, b), id(r, z), id(r, z), id(x, b), id(r, b));
        continue;
      }
      const mid = id(x + step / 2, z + step / 2);
      const rim = [];
      for (let i = z; i < b; i += x === 0 ? 1 : step) rim.push(id(x, i));
      for (let i = x; i < r; i += b === TILE ? 1 : step) rim.push(id(i, b));
      for (let i = b; i > z; i -= r === TILE ? 1 : step) rim.push(id(r, i));
      for (let i = r; i > x; i -= z === 0 ? 1 : step) rim.push(id(i, z));
      for (let k = 0; k < rim.length; k++) index.push(mid, rim[k], rim[(k + 1) % rim.length]);
    }
  return index;
}
