import type { Trial } from '../../core/Benchmark.ts';
import type { Wardrobe } from '../units/Wardrobe.ts';

export function draws() {
  return { calls: 0, triangles: 0, unitCalls: 0, unitTriangles: 0, residents: 0 };
}

export function counters() {
  return { main: draws(), reflection: draws(), shadow: draws() };
}

export type Passes = ReturnType<typeof counters>;

export function distribution(values: number[]) {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.ceil(p * sorted.length) - 1];
  return { mean: sorted.reduce((a, b) => a + b, 0) / sorted.length,
    median: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99) };
}

const passNames = ['main', 'reflection', 'shadow'] as const;

export class FrameWindow {
  private readonly intervals: number[] = [];
  private readonly processing: number[] = [];
  private readonly movement: number[] = [];
  private readonly totals = counters();
  public readonly gpu: number[] = [];
  public elapsed = 0;

  public add(interval: number, cpu: number, update: number, passes: Passes): void {
    this.elapsed += interval;
    this.intervals.push(interval);
    this.processing.push(cpu);
    this.movement.push(update);
    for (const name of passNames) {
      const current = passes[name], sum = this.totals[name];
      sum.calls += current.calls;
      sum.triangles += current.triangles;
      sum.unitCalls += current.unitCalls;
      sum.unitTriangles += current.unitTriangles;
      sum.residents += current.residents;
    }
  }

  public summary() {
    const frames = this.intervals.length;
    const passes = counters(), total = draws();
    for (const name of passNames) {
      const sum = this.totals[name];
      for (const key of ['calls', 'triangles', 'unitCalls', 'unitTriangles', 'residents'] as const) {
        passes[name][key] = sum[key] / frames;
        total[key] += passes[name][key];
      }
    }
    return {
      frames, elapsed: this.elapsed, fps: frames * 1000 / this.elapsed,
      frame: distribution(this.intervals)!, cpu: distribution(this.processing)!,
      movement: distribution(this.movement)!, gpu: distribution(this.gpu), gpuSamples: this.gpu.length,
      passes, total,
    };
  }
}

export interface Measurement extends ReturnType<FrameWindow['summary']> {
  trial: Trial;
  recording: 'live' | 'warmup' | 'running' | 'complete';
  remaining: number;
  population: number;
  walking: number;
  buffer: number[];
  camera: number[];
  distance: number;
  adapter: string | null;
  memory: { geometries: number; textures: number; boneBytes: number; batchBytes: number; lodBytes: number };
  lod: number[];
  wardrobe: ReturnType<Wardrobe['stats']>;
  setup: { settlementMs: number; readyMs: number };
}
