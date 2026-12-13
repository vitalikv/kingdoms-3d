import { MathUtils } from 'three';
import type { InventoryResult, StyleResult } from '@/core/Residents';
import { InputManager } from '../interaction/InputManager';
import { CameraManager } from '../scene/CameraManager';
import { RendererManager } from '../scene/RendererManager';
import { RenderStatistics, type RenderSample } from '../scene/RenderStatistics';
import type { Environment } from '../terrain/TerrainTypes';
import { townHallPlaces } from '../terrain/TownHall';
import type { Landscape } from '../scene/Landscape';
import TerrainWorker from './TerrainWorker.ts?worker&inline';
import type { MainToWorkerMsg, WorkerToMainMsg, MapCursor, OrderState } from './WorkerTypes';
import { standardTrial, type Trial } from '../../core/Benchmark';
import { Patrols, settlement } from '../benchmark/SettlementScenario';
import type { PerformanceMonitor } from '../benchmark/PerformanceMonitor';
import { GameClock } from './GameClock';

type Generation = Extract<MainToWorkerMsg, { type: 'generate' }>;

function send(message: WorkerToMainMsg): void {
  self.postMessage(message);
}

function reportError(error: unknown): void {
  send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
}

class RenderWorker {
  private readonly view = CameraManager.inst();
  private readonly input = InputManager.inst();
  private readonly renderer = RendererManager.inst();
  private readonly statistics = new RenderStatistics();
  private world?: Landscape;
  private mapId = 0;
  private terrain?: Worker;
  private pending?: Generation;
  private loaded = false;
  private reducedMotion = false;
  private frameId?: number;
  private dirty = false;
  private appearanceChanged = false;
  private portraitKey?: string;
  private time = 0;
  private lastFrame = 0;
  private clock = new GameClock();
  private clockTimer?: number;
  private blockedTimer?: number;
  private order?: Extract<WorkerToMainMsg, { type: 'order' }>;
  private lastPlacement?: Extract<WorkerToMainMsg, { type: 'placement' }>;
  private cursor: MapCursor = 'default';
  private monitor?: PerformanceMonitor;
  private patrols?: Patrols;
  private trial?: Trial;
  private run = 0;

  public handle(msg: MainToWorkerMsg): void {
    switch (msg.type) {
      case 'init':
        this.reducedMotion = msg.reducedMotion;
        this.renderer.init(msg.canvas, msg.mini, msg.guide, msg.viewport);
        this.renderer
          .loadAssets(msg.assets)
          .then(() => {
            this.loaded = true;
            if (this.pending) this.generate(this.pending);
          })
          .catch(reportError);
        return;
      case 'generate':
        this.generate(msg);
        return;
      case 'motion':
        this.reducedMotion = msg.reducedMotion;
        break;
      case 'resize':
        this.renderer.resize(msg.viewport);
        break;
      case 'overview':
        this.view.reset(msg.enabled);
        break;
      case 'mode':
        this.pauseGame();
        this.statistics.reset();
        this.clearInput();
        this.world?.deselect();
        this.updateOrder(false);
        this.lastPlacement = undefined;
        this.view.setViewport(msg.viewport, msg.playing);
        if (msg.playing) this.startGame();
        if (this.trial) this.monitor?.reset(this.trial);
        break;
      case 'blur':
        this.clearInput();
        return;
      default:
        if (!this.view.playing || !this.world || this.pending) return;
        switch (msg.type) {
          case 'placement': {
            const { placement } = this.world;
            if (!placement || this.mapId !== msg.mapId) return;
            if (msg.action === 'turn') placement.turn();
            else {
              placement.reset();
              this.view.reset();
            }
            break;
          }
          case 'found': {
            if (this.mapId !== msg.mapId || !this.world.placement) return;
            this.lastPlacement = undefined;
            this.view.update();
            if (this.view.siteVisible && this.world.found(msg.revision)) {
              this.clearInput();
              this.renderer.founded();
              send({ type: 'founded', mapId: this.mapId, population: this.world.party.residents.size, capacity: townHallPlaces });
            }
            break;
          }
          case 'trial': {
            if (!this.patrols || msg.mapId !== this.mapId) return;
            // Смена ракурса в панели, как и обычный зум, сохраняет выбор и личные приказы.
            const restart = msg.recording || this.trial?.walking !== msg.trial.walking || this.trial.omit !== msg.trial.omit;
            this.trial = msg.trial;
            this.run = msg.run;
            this.statistics.reset();
            if (restart) {
              this.world.deselect();
              for (const unit of this.world.party.units) this.world.party.gathering.interrupt(unit);
              this.patrols.reset(msg.trial.omit === 'units' ? 0 : msg.trial.walking);
              this.renderer.setDiagnostic(msg.trial.omit);
              this.updateOrder(false);
            }
            this.view.reset();
            this.view.distance = msg.trial.distance;
            this.view.update();
            this.monitor!.reset(msg.trial, msg.recording);
            break;
          }
          case 'style':
          case 'inventory': {
            const { party } = this.world;
            const selected = party.selected;
            if (!selected || msg.mapId !== this.mapId || msg.unitId !== selected.id) return;
            const previous = selected.outfit;
            const result = msg.type === 'style'
              ? party.residents.restyle(msg.unitId, msg.style, msg.version)
              : party.residents.change(msg.unitId, msg.command, msg.version);
            this.updateOrder(undefined, result);
            if (selected.outfit !== previous) {
              this.appearanceChanged = true;
              this.requestFrame();
            }
            return;
          }
          case 'north':
            this.view.north();
            break;
          case 'center':
            this.view.reset();
            break;
          case 'zoom':
            this.view.zoom(msg.factor);
            break;
          case 'wheel':
            this.view.zoom(Math.exp(MathUtils.clamp(msg.deltaY, -150, 150) * 0.00165));
            break;
          case 'deselect':
            this.world.deselect();
            this.updateOrder(false);
            break;
          case 'locate':
            this.view.locate(msg.x, msg.y);
            break;
          case 'keydown':
            if (msg.code === 'Escape') {
              if (!this.world.party.selected && !this.world.source && !this.world.hallSelected) return send({ type: 'menu' });
              this.world.deselect();
              this.updateOrder(false);
            } else if (msg.code === 'Home') this.view.reset();
            else if (msg.code === 'Minus') this.view.zoom(1.2);
            else if (msg.code === 'Equal') this.view.zoom(0.84);
            else this.input.key(msg.code, true);
            break;
          case 'keyup':
            this.input.key(msg.code, false);
            return;
          case 'pointerdown':
          case 'pointermove':
          case 'pointerup':
          case 'pointerleave':
          case 'pointercancel': {
            const action = this.input.pointer(msg, this.world.placement ? this.world.pickPreview : undefined);
            this.updateCursor();
            if (!action) return;
            if (action !== 'move' && this.world.placement) {
              if (action === 'command') return;
              this.view.chooseSite(msg.x, msg.y);
            } else if (action !== 'move') {
              if (this.trial?.omit === 'units') return;
              if (this.advanceGame()) this.appearanceChanged = true;
              const accepted = this.world.click(this.view.rayAt(msg.x, msg.y), action);
              this.updateOrder(!accepted);
              if (accepted && action !== 'select') this.startGame();
            }
            break;
          }
        }
    }
    this.requestFrame(true);
  }

  private updateCursor(): void {
    const cursor = this.input.cursor(this.world?.placement ? this.world.pickPreview : undefined);
    if (cursor === this.cursor) return;
    this.cursor = cursor;
    send({ type: 'cursor', mapId: this.mapId, cursor });
  }

  private clearInput(): void {
    this.input.clear();
    this.updateCursor();
  }

  private generate(request: Generation): void {
    this.pauseGame();
    this.clearInput();
    this.statistics.reset();
    this.pending = request;
    if (!this.loaded) return;
    const started = performance.now();
    if (this.frameId !== undefined) cancelAnimationFrame(this.frameId);
    this.frameId = undefined;
    this.terrain?.terminate();
    // Новый код карты отменяет только генерацию. WebGL и загруженные модели остаются в памяти.
    const task = new TerrainWorker({ name: 'terrain' });
    this.terrain = task;
    task.onerror = (event) => {
      if (this.terrain === task) reportError(event.message || 'Ошибка генерации карты');
    };
    task.onmessage = async ({ data }: MessageEvent<Environment>) => {
      task.terminate();
      if (this.terrain !== task) return;
      const { settlement: options, settings } = request;
      const start = performance.now();
      try {
        const levels = options && options.detail !== 'original' && (options.population > 5 || options.detail !== 'auto')
          ? await this.renderer.loadLevels() : undefined;
        if (this.terrain !== task) return;
        const extra = options ? settlement(data, options, settings.seed) : undefined;
        this.patrols = undefined;
        this.world = this.renderer.setMap(data, settings.type, extra, levels, options?.detail);
      } catch (error) {
        if (this.terrain === task) reportError(error);
        return;
      }
      this.terrain = undefined;
      if (options) {
        this.monitor ??= this.renderer.createMonitor();
        this.patrols = new Patrols(this.world.party, data, settings.seed);
        this.trial = standardTrial;
        this.renderer.setDiagnostic('none');
        this.monitor.setup = { settlementMs: performance.now() - start, readyMs: 0 };
      }
      this.mapId = request.id;
      this.clock = new GameClock();
      this.world.party.gathering.stock.onChange = (kind, amount) =>
        send({ type: 'stock', mapId: request.id, kind, amount });
      const population = this.world.party.residents.size;
      const placing = !!this.world.placement;
      this.updateOrder(false);
      this.pending = undefined;
      this.lastFrame = performance.now();
      this.renderer.render(this.time, true, false);
      this.renderer.whenFrameReady(() => {
        if (this.pending || this.mapId !== request.id) return;
        const readyMs = performance.now() - started;
        if (this.monitor) this.monitor.setup.readyMs = readyMs;
        send({ type: 'ready', id: request.id, population, placing, capacity: placing ? 0 : population, readyMs });
        this.requestFrame();
      });
    };
    task.postMessage({ settings: request.settings, benchmark: !!request.settlement });
  }

  private updateOrder(blocked?: boolean, result?: InventoryResult | StyleResult): void {
    if (blocked !== undefined) {
      clearTimeout(this.blockedTimer);
      this.blockedTimer = blocked ? setTimeout(() => this.updateOrder(false), 1550) : undefined;
    }
    const party = this.world?.party;
    const selected = party?.selected;
    const source = this.world?.source ?? null;
    const hallPlaces = this.world?.hallSelected ? townHallPlaces : undefined;
    const work = selected ? party.gathering.info(selected.id) : undefined;
    const lastWork = this.order?.work;
    const state: OrderState =
      this.blockedTimer !== undefined && party ? party.rejection : selected?.path.length ? 'walking' : 'idle';
    const previous = this.order?.source;
    const changed = this.order?.mapId !== this.mapId || this.order?.unit?.id !== selected?.id;
    if (
      !changed && !result && this.order?.state === state && this.order.hallPlaces === hallPlaces &&
      work?.stage === lastWork?.stage && work?.resource === lastWork?.resource && work?.amount === lastWork?.amount &&
      previous?.kind === source?.kind && previous?.remaining === source?.remaining &&
      previous?.capacity === source?.capacity
    ) return;
    const unit = selected ? party.residents.info(selected.id) : null;
    this.order = { type: 'order', mapId: this.mapId, unit, state, work, source, hallPlaces };
    // Маршрут меняет только подсказку. Рюкзак нужен при выборе и в ответ на команду.
    if (selected && (changed || result)) {
      const key = selected.outfit.portraitKey;
      const portrait = changed || this.portraitKey !== key ? this.renderer.portrait(selected) : undefined;
      this.portraitKey = key;
      send({ ...this.order, inventory: party.residents.get(selected.id)!.inventory, portrait, result });
    } else send(this.order);
  }

  private reportPlacement(): void {
    const placement = this.world?.placement;
    if (!placement || !this.view.playing) return;
    const issue = this.view.siteVisible ? placement.current.issue : 'offscreen';
    const { revision, suggested } = placement, last = this.lastPlacement;
    if (last?.mapId === this.mapId && last.revision === revision && last.issue === issue) return;
    this.lastPlacement = { type: 'placement', mapId: this.mapId, revision, suggested, issue };
    send(this.lastPlacement);
  }

  private requestFrame(dirty = false): void {
    if (!this.world || this.pending) return;
    this.dirty ||= dirty;
    if (this.frameId === undefined) this.frameId = requestAnimationFrame(this.frame);
  }

  private startGame(): void {
    if (this.trial || this.clock.running || !this.world?.env.hall) return;
    this.clock.start(performance.now());
    // Вкладка без кадров всё равно выполняет поручения. В меню таймер снят.
    this.clockTimer = setInterval(() => {
      if (performance.now() - this.lastFrame < 100 || !this.advanceGame()) return;
      this.appearanceChanged = true;
      this.updateOrder();
      this.requestFrame();
    }, 250);
  }

  private pauseGame(): void {
    this.clock.pause();
    clearInterval(this.clockTimer);
    this.clockTimer = undefined;
  }

  private advanceGame(): boolean {
    if (!this.clock.running) return false;
    const changed = this.clock.advance(performance.now(), dt => this.world!.party.update(dt));
    if (!this.clock.running) this.pauseGame();
    return changed;
  }

  private readonly frame = (now: number): void => {
    this.frameId = undefined;
    if (!this.world || this.pending) return;
    const { playing, distance } = this.view;
    const moving = playing && this.input.moving;
    const trial = playing ? this.trial : undefined;
    const continuous = trial?.continuous;
    if (!continuous && !this.dirty && !this.appearanceChanged && !moving && now - this.lastFrame < 1000 / (playing ? 40 : 26)) {
      this.requestFrame();
      return;
    }
    const dt = Math.min(0.09, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const monitor = trial ? this.monitor : undefined;
    monitor?.begin();
    if (!this.reducedMotion) this.time += dt;
    if (moving) this.input.update(dt);
    const start = monitor ? performance.now() : 0;
    if (trial) this.patrols!.update();
    const walking = playing && (trial
      ? trial.omit !== 'units' && this.world.party.update(dt, trial.omit !== 'poses')
      : this.advanceGame());
    const movementMs = monitor ? performance.now() - start : 0;
    if (walking) this.updateOrder();
    const animateWater = !this.reducedMotion && distance <= 720;
    const running = continuous || moving || walking || animateWater;
    if (running || this.dirty || this.appearanceChanged) {
      monitor?.beginRender();
      this.renderer.render(this.time, this.dirty || moving, walking || this.appearanceChanged);
      if (this.world.placement) {
        this.reportPlacement();
        if (this.dirty || moving) this.updateCursor();
      }
      const data = monitor?.finish(this.world.party, movementMs, this.world.distant);
      if (data) send({ type: 'measurement', mapId: this.mapId, run: this.run, data });
      const sample = this.statistics.sample(now, this.renderer.frameCounts);
      if (sample) send({ type: 'statistics', mapId: this.mapId, data: sample });
      this.appearanceChanged = false;
      this.dirty = false;
    }
    if (running || this.clock.running) this.requestFrame();
    else this.statistics.scheduleIdle(this.renderer.frameCounts, this.onIdle);
  };

  private readonly onIdle = (data: RenderSample): void => {
    send({ type: 'statistics', mapId: this.mapId, data });
    if (this.view.playing && this.trial) {
      this.monitor!.reset(this.trial);
      send({ type: 'idle', mapId: this.mapId, run: this.run });
    }
  };
}

const app = new RenderWorker();
self.onmessage = ({ data }: MessageEvent<MainToWorkerMsg>) => app.handle(data);
