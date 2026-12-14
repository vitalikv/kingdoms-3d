import { readFile } from 'node:fs/promises';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { kinds, mealInterval, type BuildingKind } from '../src/core/Buildings.ts';
import { SIZES, TYPES, type MapSettings } from '../src/core/MapSettings.ts';
import { resourceKinds } from '../src/core/ResourceManager.ts';
import { standardPolicy, type Policy } from '../src/threeApp/ai/Economy.ts';
import type { growthPolicy } from '../src/threeApp/ai/Growth.ts';
import { generateEnvironment } from '../src/threeApp/terrain/Environment.ts';
import { findPath } from '../src/threeApp/terrain/Navigation.ts';
import { HallPlacement } from '../src/threeApp/terrain/Placement.ts';
import { sampler } from '../src/threeApp/terrain/Terrain.ts';
import { hallPoint } from '../src/threeApp/terrain/TownHall.ts';
import { Party } from '../src/threeApp/units/Party.ts';
import { Village } from '../src/threeApp/units/Village.ts';
import { Wardrobe } from '../src/threeApp/units/Wardrobe.ts';

const glb = await readFile(new URL('../src/assets/wardrobe.glb', import.meta.url));
const wardrobe = new Wardrobe(await new GLTFLoader().parseAsync(Uint8Array.from(glb).buffer, ''));

export function start(settings: MapSettings, moved = false, restoring = false) {
  const env = generateEnvironment(settings);
  const placement = new HallPlacement(env);
  if (moved) {
    placement.turn(.71);
    for (let i = 1; i < 2048; i++) {
      placement.move(hallPoint({ ...env.suggestion, yaw: i * 2.4 }, 0, 5 + Math.sqrt(i) * 2));
      if (!placement.current.issue) break;
    }
  }
  if (!placement.found(placement.revision)) throw new Error('Не найдена площадка ратуши');
  if (restoring) env.start.workers = [];
  const at = sampler(env);
  const party = new Party(env, at, wardrobe, new T.MeshBasicMaterial(),
    { selection: { value: new T.Vector3() }, destination: { value: new T.Vector3() } }, [], true);
  return new Village(env, at, party);
}

// Единственное действие после основания — включение автопилота. Никаких приказов в цикле.
export function simulate(settings: MapSettings, policy = standardPolicy, limit = 1500, moved = false,
  growth?: typeof growthPolicy) {
  const v = start(settings, moved);
  const { x, z, yaw } = v.env.hall!;
  const finished: Partial<Record<BuildingKind, number>> = {};
  const sequence: BuildingKind[] = [];
  const upgrades: { title: string; seconds: number }[] = [];
  let seconds = 0, last = '', stalled = 0, longestStall = 0, full = 0, missed = 0, after = 0;
  let harvest = 0, sixth = 0;
  let idle = 0, residents = 0;
  v.ai.policy = policy;
  v.ai.setEnabled(true, !!growth);
  if (growth) v.ai.growth!.policy = growth;
  try {
    while (seconds < (full ? full + 2 * mealInterval : limit)) {
      const meal = v.mealTime;
      const field = v.buildings.find(b => b.site.kind === 'field' && b.progress === 1);
      const cycle = field?.cycle ?? 0;
      for (let i = 0; i < 60; i++) v.update(1 / 60);
      seconds++;
      if (growth) {
        residents += v.units.length;
        idle += v.units.filter(u => v.idle(u)).length;
      }
      // Новоприбывшим в тесте тоже не требуется скелет.
      for (const u of v.units) if (u.model) u.release();
      if (!sixth && v.units.length > 5) sixth = seconds;
      if (v.mealTime < meal && v.hungry) missed++;
      if (full && v.hungry) after++;
      if (full && field && field.cycle < cycle) harvest++;
      for (const b of v.buildings) {
        if (b.progress === 1 && !finished[b.site.kind]) {
          finished[b.site.kind] = seconds;
          sequence.push(b.site.kind);
        }
      }
      if (v.center.level > upgrades.length) upgrades.push({ title: v.centerPlan.title, seconds });
      if (!full && !v.nextLevel && sequence.length === kinds.length) full = seconds;
      const state = [v.units.length, v.buildings.length, sequence.length, v.center.level,
        ...resourceKinds.map(k => v.stock.get(k)), ...Object.values(v.products)].join('/');
      stalled = last === state ? stalled + 1 : 0;
      if (!full) longestStall = Math.max(longestStall, stalled);
      last = state;
    }
    const bridge = v.buildings.find(b => b.site.kind === 'bridge' && b.progress === 1)?.site;
    const passable = !!bridge && !!findPath(v.env, hallPoint(bridge, 0, -bridge.depth / 2),
      hallPoint(bridge, 0, bridge.depth / 2));
    return {
      ...settings, hall: { x, z, yaw }, seconds, finished, sequence, upgrades, sixth, full, population: v.units.length,
      missed, longestStall, passable, harvest, traded: v.ai.traded, hungryAfter: after,
      growth: growth && { idle: idle / residents, gold: v.stock.get('gold'), capacity: v.capacity },
      success: !!full && !!sixth && passable && !!harvest && !after && v.ai.traded,
      missing: kinds.filter(k => !finished[k]), reason: full ? undefined : 'Лимит времени · ' + v.ai.goal,
    };
  } finally { v.party.dispose(); }
}

type Result = ReturnType<typeof simulate>;
function evaluate(policy: Policy, maps: MapSettings[], limit: number, moved: boolean, verbose = true) {
  const runs: Result[] = [];
  for (const settings of maps) {
    const run = simulate(settings, policy, limit, moved);
    if (verbose) console.log(JSON.stringify(run));
    runs.push(run);
  }
  const total = (f: (r: Result) => number) => runs.reduce((n, r) => n + f(r), 0);
  const success = total(r => +r.success), missed = total(r => r.missed);
  const meanSeconds = Math.round(total(r => r.full || limit) / runs.length);
  console.log(JSON.stringify({ policy, maps: maps.length, success, missed, meanSeconds }));
  return { policy, success, missed, meanSeconds };
}

function main(args: string[]) {
  const value = (key: string, fallback: number) => Number(args.find(a => a.startsWith('--' + key + '='))?.split('=')[1] ?? fallback);
  const type = value('type', 0), size = value('size', 1024), seed = value('seed', 24178);
  const limit = value('limit', 1500);
  if (!TYPES[type] || !SIZES.includes(size) || !Number.isSafeInteger(seed) || seed < 0 || seed > 99999999 ||
      !Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Проверьте параметры карты и длительность прогона');
  const maps = (sizes: number[], seeds: number[]) => TYPES.flatMap((_, type) =>
    sizes.flatMap(size => seeds.map(seed => ({ type, size, seed }))));
  if (args.includes('--train')) {
    // Перебор параметров на одних картах, проверка лучшего варианта на других.
    const training = maps([512], [38421, 51897]);
    const validation = maps([512, 1024], [69041]);
    const candidates = [];
    for (const construction of [1, 2, 3]) for (const woodcutters of [2, 3]) for (const foodReserve of [1, 1.5])
      candidates.push(evaluate({ construction, woodcutters, foodReserve }, training, limit, false, false));
    candidates.sort((a, b) => b.success - a.success || a.missed - b.missed || a.meanSeconds - b.meanSeconds);
    console.log(JSON.stringify({ best: candidates[0].policy, validation }));
    const baseline = { construction: 2, woodcutters: 2, foodReserve: 1 };
    for (const policy of [baseline, candidates[0].policy]) evaluate(policy, validation, limit, false, false);
    return;
  }
  const suite = args.includes('--matrix') ? maps(SIZES, [0, 24178, 99999999]) : [{ type, size, seed }];
  evaluate(standardPolicy, suite, limit, args.includes('--moved'));
}

if (import.meta.main) main(process.argv.slice(2));
