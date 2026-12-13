import * as T from 'three';
import type { Recording, Trial } from '../../core/Benchmark.ts';
import { standardTrial } from '../../core/Benchmark.ts';
import type { Party } from '../units/Party.ts';
import type { DistantUnits } from '../units/DistantUnits.ts';
import type { Wardrobe } from '../units/Wardrobe.ts';
import type { CameraManager } from '../scene/CameraManager.ts';
import { counters, FrameWindow, type Measurement } from './Metrics.ts';

interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

// Запросы времени GPU читаем только после готовности. Не ждём видеокарту внутри кадра.
class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: TimerExtension | null;
  private readonly pending: { query: WebGLQuery; samples: number[] }[] = [];
  private active = false;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  public start(samples: number[]): void {
    const { gl, ext, pending } = this;
    if (!ext) return;
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
    while (pending.length && (disjoint || gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE))) {
      const item = pending.shift()!;
      if (!disjoint) item.samples.push(gl.getQueryParameter(item.query, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(item.query);
    }
    if (pending.length >= 8) return;
    const query = gl.createQuery();
    if (!query) return;
    pending.push({ query, samples });
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    this.active = true;
  }

  public end(): void {
    if (this.active) this.gl.endQuery(this.ext!.TIME_ELAPSED_EXT);
    this.active = false;
  }
}

/** Создаётся один раз только для отдельного запуска с ?bench. */
export class PerformanceMonitor {
  private readonly renderer: T.WebGLRenderer;
  private readonly view: CameraManager;
  private readonly wardrobe: Wardrobe;
  private readonly timer: GpuTimer;
  private readonly adapter: string | null;
  private passes = counters();
  private live = new FrameWindow();
  private measured?: FrameWindow;
  private previous = 0;
  private start = 0;
  private warmUntil = 0;
  private duration = 0;
  private trial = standardTrial;
  public setup = { settlementMs: 0, readyMs: 0 };

  constructor(renderer: T.WebGLRenderer, view: CameraManager, shadow: T.Camera, wardrobe: Wardrobe) {
    this.renderer = renderer;
    this.view = view;
    this.wardrobe = wardrobe;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    this.timer = new GpuTimer(gl);
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    this.adapter = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null;

    // Three r182 обновляет тени внутри первого render (иногда зеркального)
    // и по умолчанию сбрасывает счётчики между проходами. Берём реальные
    // приращения после отправки каждой команды, включая instanced-геометрию.
    const { info, renderBufferDirect } = renderer;
    info.autoReset = false;
    renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
      const { calls, triangles } = info.render;
      renderBufferDirect.call(renderer, camera, scene, geometry, material, object, group);
      const pass = camera === shadow ? this.passes.shadow :
        camera === view.camera ? this.passes.main : this.passes.reflection;
      pass.calls += info.render.calls - calls;
      pass.triangles += info.render.triangles - triangles;
      if (object instanceof T.SkinnedMesh || object.userData.unitPart) {
        pass.unitCalls += info.render.calls - calls;
        pass.unitTriangles += info.render.triangles - triangles;
        if (object instanceof T.SkinnedMesh) pass.residents += info.render.calls - calls;
        else if (object.name.includes('_Face_') && geometry instanceof T.InstancedBufferGeometry) {
          pass.residents += geometry.instanceCount;
        }
      }
    };
  }

  public reset(trial: Trial, recording?: Recording): void {
    this.trial = trial;
    this.previous = 0;
    this.live = new FrameWindow();
    this.measured = undefined;
    this.warmUntil = (recording?.warmup ?? 0) * 1000;
    this.duration = (recording?.duration ?? 0) * 1000;
  }

  public begin(): void {
    this.start = performance.now();
    this.renderer.info.reset();
    this.passes = counters();
    if (!this.previous) this.warmUntil += this.start;
    else if (this.duration && !this.measured && this.previous >= this.warmUntil) {
      this.measured = new FrameWindow();
    }
  }

  public beginRender(): void {
    this.timer.start(this.measured?.gpu ?? this.live.gpu);
  }

  public finish(party: Party, movementMs: number, distant?: DistantUnits): Measurement | undefined {
    this.timer.end();
    const cpu = performance.now() - this.start;
    const interval = this.start - this.previous;
    const first = !this.previous;
    this.previous = this.start;
    if (first || interval <= 0) return;
    this.live.add(interval, cpu, movementMs, this.passes);
    this.measured?.add(interval, cpu, movementMs, this.passes);
    const complete = this.measured && this.measured.elapsed >= this.duration;
    if (!complete && this.live.elapsed < 1000) return;

    const { renderer, view, trial, setup } = this;
    const { geometries, textures } = renderer.info.memory;
    const summary = (this.measured ?? this.live).summary();
    let walking = 0, boneBytes = 0;
    const lod = [0, 0, 0];
    for (const unit of party.units) {
      if (unit.model) lod[0]++;
      else if (unit.lod) lod[unit.lod]++;
      if (unit.path.length || unit.weight) walking++;
      boneBytes += unit.model?.mesh.skeleton.boneMatrices?.byteLength ?? 0;
    }
    const result: Measurement = {
      ...summary, trial, setup, distance: view.distance, adapter: this.adapter,
      camera: view.camera.matrixWorld.toArray(), buffer: renderer.getDrawingBufferSize(new T.Vector2()).toArray(),
      population: party.units.length, walking, lod,
      memory: { geometries, textures, boneBytes, batchBytes: distant?.batchBytes ?? 0, lodBytes: distant?.geometryBytes ?? 0 },
      wardrobe: this.wardrobe.stats(),
      recording: complete ? 'complete' : this.measured ? 'running' : this.duration ? 'warmup' : 'live',
      remaining: this.duration ? Math.max(0, this.warmUntil - this.start) + Math.max(0, this.duration - (this.measured?.elapsed ?? 0)) : 0,
    };
    this.live = new FrameWindow();
    if (complete) {
      this.duration = 0;
      this.measured = undefined;
    }
    return result;
  }
}
