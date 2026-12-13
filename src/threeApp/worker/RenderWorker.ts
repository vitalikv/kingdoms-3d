import { MathUtils } from 'three';
import type { InventoryResult, StyleResult } from '@/core/Residents';
import { InputManager } from '../interaction/InputManager';
import { CameraManager } from '../scene/CameraManager';
import { RendererManager } from '../scene/RendererManager';
import type { Environment } from '../terrain/TerrainTypes';
import type { Landscape } from '../scene/Landscape';
import TerrainWorker from './TerrainWorker.ts?worker&inline';
import type { MainToWorkerMsg, WorkerToMainMsg, OrderState } from './WorkerTypes';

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
  private blockedTimer?: number;
  private order?: Extract<WorkerToMainMsg, { type: 'order' }>;

  public handle(msg: MainToWorkerMsg): void {
    switch (msg.type) {
      case 'init':
        this.reducedMotion = msg.reducedMotion;
        this.renderer.init(msg.canvas, msg.mini, msg.viewport);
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
        this.clearInput();
        this.world?.deselect();
        this.updateOrder(false);
        this.view.setViewport(msg.viewport, msg.playing);
        break;
      case 'blur':
        this.clearInput();
        return;
      default:
        if (!this.view.playing || !this.world || this.pending) return;
        switch (msg.type) {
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
              if (!this.world.party.selected && !this.world.source) return send({ type: 'menu' });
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
          case 'pointercancel': {
            const dragging = this.input.dragging;
            const action = this.input.pointer(msg);
            if (dragging !== this.input.dragging) send({ type: 'drag', active: this.input.dragging });
            if (!action) return;
            if (action !== 'move') {
              const accepted = this.world.click(this.view.rayAt(msg.x, msg.y), action);
              this.updateOrder(!accepted);
            }
            break;
          }
        }
    }
    this.requestFrame(true);
  }

  private clearInput(): void {
    if (this.input.dragging) send({ type: 'drag', active: false });
    this.input.clear();
  }

  private generate(request: Generation): void {
    this.pending = request;
    if (!this.loaded) return;
    if (this.frameId !== undefined) cancelAnimationFrame(this.frameId);
    this.frameId = undefined;
    this.terrain?.terminate();
    // Новый код карты отменяет только генерацию. WebGL и загруженные модели остаются в памяти.
    const task = new TerrainWorker({ name: 'terrain' });
    this.terrain = task;
    task.onerror = (event) => {
      if (this.terrain === task) reportError(event.message || 'Ошибка генерации карты');
    };
    task.onmessage = ({ data }: MessageEvent<Environment>) => {
      task.terminate();
      if (this.terrain !== task) return;
      this.terrain = undefined;
      this.world = this.renderer.setMap(data, request.settings.type);
      this.mapId = request.id;
      const population = this.world.party.residents.size;
      this.updateOrder(false);
      this.pending = undefined;
      this.lastFrame = performance.now();
      this.renderer.render(this.time, true, false);
      this.renderer.whenFrameReady(() => {
        send({ type: 'ready', id: request.id, population });
        this.requestFrame();
      });
    };
    task.postMessage(request.settings);
  }

  private updateOrder(blocked?: boolean, result?: InventoryResult | StyleResult): void {
    if (blocked !== undefined) {
      clearTimeout(this.blockedTimer);
      this.blockedTimer = blocked ? setTimeout(() => this.updateOrder(false), 1550) : undefined;
    }
    const party = this.world?.party;
    const selected = party?.selected;
    const source = this.world?.source ?? null;
    const state: OrderState =
      this.blockedTimer !== undefined ? 'blocked' : selected?.path.length ? 'walking' : 'idle';
    const previous = this.order?.source;
    const changed = this.order?.mapId !== this.mapId || this.order?.unit?.id !== selected?.id;
    if (
      !changed && !result && this.order?.state === state &&
      previous?.kind === source?.kind && previous?.remaining === source?.remaining &&
      previous?.capacity === source?.capacity
    ) return;
    const unit = selected ? party.residents.info(selected.id) : null;
    this.order = { type: 'order', mapId: this.mapId, unit, state, source };
    // Маршрут меняет только подсказку. Рюкзак нужен при выборе и в ответ на команду.
    if (selected && (changed || result)) {
      const key = selected.outfit.portraitKey;
      const portrait = changed || this.portraitKey !== key ? this.renderer.portrait(selected) : undefined;
      this.portraitKey = key;
      send({ ...this.order, inventory: party.residents.get(selected.id)!.inventory, portrait, result });
    } else send(this.order);
  }

  private requestFrame(dirty = false): void {
    if (!this.world || this.pending) return;
    this.dirty ||= dirty;
    if (this.frameId === undefined) this.frameId = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.frameId = undefined;
    if (!this.world || this.pending) return;
    const { playing, distance } = this.view;
    const moving = playing && this.input.moving;
    if (!this.dirty && !this.appearanceChanged && !moving && now - this.lastFrame < 1000 / (playing ? 40 : 26)) {
      this.requestFrame();
      return;
    }
    const dt = Math.min(0.09, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    if (!this.reducedMotion) this.time += dt;
    if (moving) this.input.update(dt);
    const walking = playing && this.world.party.update(dt);
    if (walking) this.updateOrder();
    const animateWater = !this.reducedMotion && distance <= 720;
    if (this.dirty || moving || walking || this.appearanceChanged || animateWater) {
      this.renderer.render(this.time, this.dirty || moving, walking || this.appearanceChanged);
      this.appearanceChanged = false;
      this.dirty = false;
    }
    if (moving || walking || animateWater) this.requestFrame();
  };
}

const app = new RenderWorker();
self.onmessage = ({ data }: MessageEvent<MainToWorkerMsg>) => app.handle(data);
