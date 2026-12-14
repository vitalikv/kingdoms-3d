import { SIZES, TYPES } from '../src/core/MapSettings.ts';
import { growthPolicy } from '../src/threeApp/ai/Growth.ts';
import { simulate } from './autopilot.ts';

const train = process.argv.includes('--train');
const moved = process.argv.includes('--moved');
const seeds = train ? [17, 1463, 12565, 38421, 51897, 70453, 89415, 99446] : [0, 24178, 99999999];
const maps = TYPES.flatMap((_, type) => (train ? [512] : SIZES).flatMap(size => seeds.map(seed => ({ type, size, seed }))));
const policies = train ? [40, 60, 90].flatMap(horizon =>
  [4, 8, 16].map(delay => ({ ...growthPolicy, horizon, delay }))) : [growthPolicy];

for (const policy of policies) {
  const runs = maps.map(map => {
    const r = simulate(map, undefined, 1500, moved, policy);
    if (!train) console.log(JSON.stringify({ ...map, moved, population: r.population, ...r.growth, full: r.full,
      missed: r.missed, success: r.success, missing: r.missing, reason: r.reason }));
    return r;
  });
  const mean = (f: (r: typeof runs[number]) => number) => runs.reduce((n, r) => n + f(r), 0) / runs.length;
  console.log(JSON.stringify({ policy, moved, maps: maps.length, success: runs.filter(r => r.success).length,
    missed: runs.reduce((n, r) => n + r.missed, 0), seconds: Math.round(mean(r => r.full || 1500)),
    population: +mean(r => r.population).toFixed(2), idle: +(100 * mean(r => r.growth!.idle)).toFixed(2),
    gold: +mean(r => r.growth!.gold).toFixed(2) }));
}
