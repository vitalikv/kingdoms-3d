import { hallPlan } from '../../core/Buildings.ts';
import type { HeightGrid, HeightSampler, PointXZ } from './TerrainTypes.ts';
import { mix, smooth } from './Terrain.ts';

export interface TownHallSite extends PointXZ {
  y: number;
  yaw: number;
  entrance: PointXZ;
}

export const townHallPlaces = hallPlan.places;

// Размеры в метрах. В GLB фасад обращён к +Z, крыльцо выступает на 1,1 м.
const halfWidth = hallPlan.width / 2, halfDepth = hallPlan.depth / 2;

export function hallSite(start: PointXZ, yaw: number, at: HeightSampler): TownHallSite {
  const x = start.x + 2.3 * Math.cos(yaw) - 8.5 * Math.sin(yaw);
  const z = start.z - 2.3 * Math.sin(yaw) - 8.5 * Math.cos(yaw);
  return townHallAt({ x, z }, yaw - 0.48, at);
}

export function hallPoint(hall: PointXZ & { yaw: number }, side: number, front: number): PointXZ {
  const c = Math.cos(hall.yaw), s = Math.sin(hall.yaw);
  return { x: hall.x + side * c + front * s, z: hall.z - side * s + front * c };
}

export function townHallAt({ x, z }: PointXZ, yaw: number, at: HeightSampler): TownHallSite {
  // Между ступенью и целью оставляем запас на радиус жителя и округление до центра клетки.
  return { x, z, y: at(x, z), yaw, entrance: hallPoint({ x, z, yaw }, 0, 5.7) };
}

/** Расстояние до основания или крыльца в локальных координатах здания. */
export function hallClearance(hall: TownHallSite, x: number, z: number): number {
  const c = Math.cos(hall.yaw), s = Math.sin(hall.yaw);
  const u = Math.abs((x - hall.x) * c - (z - hall.z) * s);
  const v = (z - hall.z) * c + (x - hall.x) * s;
  return Math.min(Math.max(u - halfWidth, Math.abs(v) - halfDepth), Math.max(u - 1.45, Math.abs(v - 3.5) - 0.65));
}

// Выравниваем только площадку под ратушей. Высоты, текстуры рельефа,
// проходимость и расстановка объектов должны видеть одну и ту же поверхность.
export function levelHallSite(grid: HeightGrid, hall: TownHallSite): void {
  const { step, size, cells, values } = grid;
  const cx = Math.round((hall.x + size / 2) / step);
  const cz = Math.round((hall.z + size / 2) / step);
  const radius = Math.ceil(12 / step);
  for (let j = Math.max(0, cz - radius); j <= Math.min(cells, cz + radius); j++) {
    for (let i = Math.max(0, cx - radius); i <= Math.min(cells, cx + radius); i++) {
      const d = hallClearance(hall, i * step - size / 2, j * step - size / 2);
      if (d >= step + 3) continue;
      const k = j * (cells + 1) + i;
      if (values[k] <= 0.02) continue;
      values[k] = mix(hall.y, values[k], smooth(step, step + 3, d));
    }
  }
}

export function blockHall(free: Uint8Array, size: number, hall: TownHallSite): void {
  for (let j = Math.max(-size / 2, Math.floor(hall.z) - 6); j <= Math.min(size / 2 - 1, hall.z + 6); j++)
    for (let i = Math.max(-size / 2, Math.floor(hall.x) - 6); i <= Math.min(size / 2 - 1, hall.x + 6); i++)
      if (hallClearance(hall, i + 0.5, j + 0.5) < 0.74) free[(j + size / 2) * size + i + size / 2] = 0;
}
