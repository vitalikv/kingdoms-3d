// Run against an isolated Chrome instance and a local Vite preview. No browser dependencies.
import { open } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { distances, populations, standardTrial, type SettlementSettings, type Trial } from '../src/core/Benchmark.ts';
import type { Measurement } from '../src/threeApp/benchmark/Metrics.ts';

const { values } = parseArgs({ options: {
  preview: { type: 'string', default: '4173' },
  chrome: { type: 'string', default: '9394' },
  suite: { type: 'string', default: 'matrix' },
  short: { type: 'boolean', default: false },
  original: { type: 'boolean', default: false },
  output: { type: 'string', default: 'settlement-' + Date.now() + '.ndjson' },
} });
const endpoint = 'http://127.0.0.1:' + Number(values.chrome);
const preview = 'http://127.0.0.1:' + Number(values.preview);
const timing = values.short ? { warmup: 2, duration: 5, repeat: 3 } : { warmup: 5, duration: 20, repeat: 3 };

type Scenario = SettlementSettings & { trials: Trial[] };
function suite(): Scenario[] {
  const standard = { variety: 'mixed', placement: 'compact', detail: values.original ? 'original' : 'auto' } as const;
  const walking = { ...standardTrial, walking: 100 } as const;
  switch (values.suite) {
    case 'matrix': return populations.map(population => ({
      ...standard, population, trials: distances.flatMap(distance => [
        { ...standardTrial, distance }, { ...walking, distance },
      ]),
    }));
    case 'diagnostics': return [
      { ...standard, population: 1000, trials: [
        walking, { ...walking, walking: 'one' }, { ...walking, walking: 50 },
        { ...walking, omit: 'poses' }, { ...walking, omit: 'minimap' }, { ...walking, omit: 'cast' },
        { ...walking, omit: 'shadows' }, { ...walking, omit: 'reflection' }, { ...walking, omit: 'units' },
        { ...walking, continuous: false },
      ] },
      { ...standard, population: 1000, placement: 'spread', trials: [standardTrial, walking] },
      { ...standard, population: 1000, variety: 'repeat', trials: [walking] },
      { ...standard, population: 1000, variety: 'unique', trials: [walking] },
    ];
    case 'focus': return [500, 1000].map(population => ({
      ...standard, population: population as 500 | 1000, trials: [standardTrial, walking],
    }));
    case 'levels': return [
      { ...standard, population: 5, trials: [{ ...standardTrial, distance: 7.5 }] },
      { ...standard, detail: 'lod1', population: 1000, trials: [{ ...walking, distance: 36 }, walking] },
      { ...standard, detail: 'lod2', population: 1000, trials: [{ ...walking, distance: 36 }, walking] },
    ];
    default: throw new Error('Expected --suite=matrix, diagnostics, focus or levels');
  }
}

const cases = suite();
const tab = await (await fetch(endpoint + '/json/new?about:blank', { method: 'PUT' })).json() as {
  id: string; webSocketDebuggerUrl: string;
};
const socket = new WebSocket(tab.webSocketDebuggerUrl);
let next = 0, worker: string | undefined;
const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
const send = (method: string, params = {}, sessionId?: string) => new Promise<unknown>((resolve, reject) => {
  const id = ++next;
  waiting.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params, sessionId }));
});
socket.onmessage = event => {
  const { id, method, params, result, error } = JSON.parse(String(event.data));
  const pending = waiting.get(id);
  if (pending) {
    waiting.delete(id);
    if (error) pending.reject(new Error(error.message));
    else pending.resolve(result);
  }
  if (method === 'Target.attachedToTarget' && params.targetInfo.title === 'render') worker = params.sessionId;
};
socket.onclose = () => {
  for (const p of waiting.values()) p.reject(new Error('Chrome disconnected'));
};
async function evaluate<T>(expression: string) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }) as {
    result: { value: T }; exceptionDetails?: { exception?: { description: string } };
  };
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
  return result.result.value;
}

await new Promise<void>((resolve, reject) => {
  socket.onopen = () => resolve();
  socket.onerror = () => reject(new Error('Cannot connect to Chrome'));
});
try {
  const output = await open(values.output, 'wx');
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Target.setAutoAttach', { autoAttach: true, flatten: true, waitForDebuggerOnStart: false });
    for (const { population, variety, placement, detail, trials } of cases) {
      worker = undefined;
      const url = preview + '/?bench=' + population + '&variety=' + variety + '&placement=' + placement + '&detail=' + detail;
      await send('Page.navigate', { url });
      const until = Date.now() + 60000;
      do {
        await new Promise(resolve => setTimeout(resolve, 300));
        if (Date.now() > until) throw new Error('Timed out loading ' + url);
      } while (!worker || !await evaluate("location.href === '" + url + "' && document.querySelector('#benchmark output')?.innerText.includes('CPU')"));
      for (const trial of trials) {
        const results = await evaluate<Measurement[]>(`new Promise((resolve, reject) => {
          const panel = document.querySelector('#benchmark');
          const form = panel.querySelector('form');
          const reports = [];
          const timeout = setTimeout(() => reject(Error('Recording timed out')), ${(timing.warmup + timing.duration + 15) * timing.repeat * 1000});
          function done(event) {
            reports.push(event.detail);
            if (reports.length === ${timing.repeat}) {
              clearTimeout(timeout);
              panel.removeEventListener('measurement', done);
              resolve(reports);
            }
          }
          panel.addEventListener('measurement', done);
          for (const [field, value] of Object.entries(${JSON.stringify({ ...trial, ...timing })})) {
            form.elements.namedItem(field).value = String(value);
          }
          form.requestSubmit();
        })`);
        if (results.some(r => r.population !== population || r.distance !== trial.distance ||
            r.buffer[0] !== 1440 || r.buffer[1] !== 900 || r.recording !== 'complete')) {
          throw new Error('Unexpected viewport, camera or population during ' + url);
        }
        // Sample between series. Do not pause animation or force garbage collection during a run.
        const heap = await send('Runtime.getHeapUsage', {}, worker);
        const row = { results, renderWorkerHeap: heap };
        await output.writeFile(JSON.stringify(row) + '\n');
        console.log(population, placement, variety, detail, trial.distance, trial.walking, trial.omit,
          results.map(r => r.fps.toFixed(1)).join(' / '), 'FPS');
      }
    }
  } finally {
    await output.close();
  }
} finally {
  socket.close();
  await fetch(endpoint + '/json/close/' + tab.id);
}
