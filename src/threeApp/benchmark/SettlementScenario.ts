import type { SettlementSettings, Trial } from '../../core/Benchmark.ts';
import { beardStyles, hairStyles, visibleParts } from '../../core/Appearance.ts';
import { itemCatalog } from '../../core/ItemCatalog.ts';
import type { ResidentSeed } from '../../core/Residents.ts';
import { startingResidents } from '../../core/StartingResidents.ts';
import { randomGenerator, sampler } from '../terrain/Terrain.ts';
import type { Environment, PointXZ } from '../terrain/TerrainTypes.ts';
import type { Party, Spawn, Unit } from '../units/Party.ts';
import { roster, unitNames } from '../units/Roster.ts';

function looks(count: number, variety: SettlementSettings['variety'], random: () => number) {
  const pool = unitNames.map(name => ({ name, seed: startingResidents[roster[name].resident] as ResidentSeed }));
  const size = variety === 'repeat' ? 5 : variety === 'mixed' ? Math.min(count, 80) : count;
  const pick = <T>(arr: readonly T[]) => arr[Math.floor(random() * arr.length)];
  // Проверяем именно видимую сборку. Номера экземпляров на её уникальность не влияют.
  const key = ({ appearance: a, outfit }: ResidentSeed) => {
    const equipment = Object.fromEntries(outfit.flatMap(definitionId =>
      itemCatalog[definitionId].variants[a.body]!.map(({ slot }) => [slot, { definitionId }])
    ));
    return [a.body, a.skinTone, a.hairTone, ...visibleParts(a, equipment)].join('|');
  };
  const keys = new Set(pool.map(({ seed }) => key(seed)));
  for (let attempts = 0; pool.length < size; attempts++) {
    if (attempts >= size * 100) throw new Error('В библиотеке недостаточно разных комплектов для этого сценария');
    const name = unitNames[pool.length % unitNames.length];
    const base = startingResidents[roster[name].resident];
    const a = base.appearance;
    const hairTone = pick([[1, 1, 1], [0.86, 0.81, 0.8], [1.08, 1.04, 0.95]] as const);
    const seed: ResidentSeed = a.body === 'F' ? {
      ...base,
      appearance: { ...a, hair: pick(['Daria', 'Daria', null] as const), hairTone },
      outfit: [
        pick(['linenBlouse', 'greenTunic']), pick(['blueSkirt', 'brownTrousers']),
        pick(['ankleBoots', 'leatherBoots']), pick(['narrowBelt', 'leatherBelt']),
        ...pick([[], ['bracelets']] as const), ...pick([[], ['blueScarf']] as const),
        ...pick([[], ['strawHat']] as const),
      ],
    } : {
      ...base,
      appearance: { ...a, hair: pick([...hairStyles.M, null]), beard: pick([...beardStyles, null]), hairTone },
      outfit: [
        pick(['greenTunic', 'greyShirt', 'cuirass', 'forestTunic']),
        pick(['brownTrousers', 'workTrousers', 'forestTrousers', 'darkTrousers']),
        pick(['leatherBoots', 'workBoots', 'forestBoots', 'steelBoots']),
        pick(['leatherBelt', 'workBelt', 'forestBelt', 'guardBelt']),
        ...pick([[], ['steelHelmet'], ['workHelmet'], ['greenHood']] as const),
        ...pick([[], ['blueScarf'], ['redScarf'], ['greenCloak']] as const),
        ...pick([[], ['leatherGloves'], ['leatherCuffs']] as const),
        ...pick([[], ['axe'], ['pickaxe'], ['sword', 'shield'], ['bow', 'quiver']] as const),
      ],
    };
    const signature = key(seed);
    if (keys.has(signature)) continue;
    keys.add(signature);
    pool.push({ name, seed });
  }
  return pool;
}

// Связная область стартовой поляны. Исходная сетка проходимости остаётся неизменной.
function connected({ size, start, free }: Environment) {
  const mask = new Uint8Array(free.length);
  const queue = new Int32Array(free.length);
  const index = (Math.floor(start.z) + size / 2) * size + Math.floor(start.x) + size / 2;
  mask[index] = 1;
  queue[0] = index;
  const offsets = [1, -1, size, -size];
  let end = 1;
  for (let i = 0; i < end; i++) {
    const column = queue[i] % size;
    for (const delta of offsets) {
      if ((delta === -1 && column === 0) || (delta === 1 && column === size - 1)) continue;
      const k = queue[i] + delta;
      if (free[k] && !mask[k]) {
        mask[k] = 1;
        queue[end++] = k;
      }
    }
  }
  return mask;
}

export function settlement(env: Environment, options: SettlementSettings, seed: number): Spawn[] {
  const count = options.population - env.start.workers.length;
  if (count <= 0) return [];
  const { size, start } = env;
  const at = sampler(env);
  const area = connected(env);
  const random = randomGenerator(seed + 1921);
  const candidates: number[] = [];
  const half = size / 2;
  const x = (k: number) => k % size - half + 0.5;
  const z = (k: number) => Math.floor(k / size) - half + 0.5;
  const radius = (k: number) => (x(k) - start.x) ** 2 + (z(k) - start.z) ** 2;
  const compact = options.placement === 'compact';
  // В плотном варианте начинаем с ближайших клеток. На островах расширяем область поиска.
  for (let r = compact ? 64 : size; candidates.length < count; r = Math.min(size, r * 2)) {
    candidates.length = 0;
    for (let j = 0; j < size; j += 2) {
      for (let i = 0; i < size; i += 2) {
        const k = i + j * size;
        if (!area[k] || radius(k) < 25 || (compact && radius(k) > r * r)) continue;
        const u = x(k), v = z(k), h = at(u, v);
        if (h < 0.2 || Math.max(
          Math.abs(at(u - 0.5, v) - h), Math.abs(at(u + 0.5, v) - h),
          Math.abs(at(u, v - 0.5) - h), Math.abs(at(u, v + 0.5) - h)
        ) > 0.25) continue;
        candidates.push(k);
      }
    }
    if (r === size) break;
  }
  if (candidates.length < count) throw new Error('Недостаточно места для тестового поселения на этом берегу');
  if (compact) candidates.sort((a, b) => radius(a) - radius(b));
  const pool = looks(options.population, options.variety, randomGenerator(seed + 3957));
  return Array.from({ length: count }, (_, i) => {
    const j = compact ? i : i + Math.floor(random() * (candidates.length - i));
    const k = candidates[j];
    candidates[j] = candidates[i];
    const { name, seed } = pool[(i + 5) % pool.length];
    return {
      name, x: x(k), y: at(x(k), z(k)), z: z(k), yaw: random() * Math.PI * 2,
      seed: { ...seed, givenName: seed.givenName + ' ' + (i + 6) },
    };
  });
}

// Короткие прямые маршруты по свободным клеткам. Поиск пути по приказу игрока
// по-прежнему выполняет Party, он отменяет автодвижение конкретного жителя.
function destination(env: Environment, p: PointXZ, random: () => number): PointXZ {
  const { size, free } = env;
  let best = p, length = 0;
  const first = Math.floor(random() * 4);
  const range = 4 + Math.floor(9 * random());
  for (let i = 0; i < 4; i++) {
    const [dx, dz] = [[1, 0], [0, 1], [-1, 0], [0, -1]][(first + i) % 4];
    for (let step = 1; step <= range; step++) {
      const x = p.x + step * dx, z = p.z + step * dz;
      if (x < -size / 2 || z < -size / 2 || x >= size / 2 || z >= size / 2) break;
      if (!free[(Math.floor(z) + size / 2) * size + Math.floor(x) + size / 2]) break;
      if (step > length) {
        length = step;
        best = { x, z };
      }
    }
    if (length === range) break;
  }
  return best;
}

interface Route {
  unit: Unit;
  home: PointXZ;
  end: PointXZ;
  y: number;
  yaw: number;
  phase: number;
  auto: PointXZ[];
  outward: boolean;
}

export class Patrols {
  private readonly routes: Route[];
  private active = 0;

  constructor(party: Party, env: Environment, seed: number) {
    const random = randomGenerator(seed + 707);
    this.routes = party.units.map(unit => {
      const { x, y, z } = unit.position;
      const home = { x, z };
      return { unit, home, y, yaw: unit.yaw, end: destination(env, home, random),
        phase: random(), auto: [], outward: true };
    });
  }

  public reset(walking: Trial['walking']): void {
    this.active = walking === 'one' ? 1 : Math.round(this.routes.length * walking / 100);
    this.routes.forEach((route, i) => {
      const { unit, home, end, phase, y, yaw } = route;
      unit.position.set(home.x, y, home.z);
      unit.yaw = yaw;
      unit.phase = phase;
      unit.weight = 0;
      unit.sync();
      route.outward = true;
      unit.path = route.auto = i < this.active ? [end] : [];
    });
  }

  public update(): void {
    for (let i = 0; i < this.active; i++) {
      const r = this.routes[i];
      if (r.unit.path !== r.auto || r.auto.length) continue;
      r.outward = !r.outward;
      r.auto.push(r.outward ? r.end : r.home);
    }
  }
}
