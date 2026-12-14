import { MathUtils } from 'three';
import { kinds, plans, mealInterval } from '@/core/Buildings';
import { professions } from '@/core/Residents';
import { recipeFor, station } from '../units/Village';
import { saveGame } from '../units/SaveGame';
import type { VillageAction, VillageReport } from './WorkerTypes';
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
  private settings?: Generation['settings'];
  private draft = 0;
  private lastReport = '';
  private reportAt = 0;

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
          case 'village':
            if (msg.mapId !== this.mapId || !this.world.village || !this.world.env.hall) return;
            if (this.advanceGame()) this.appearanceChanged = true;
            this.villageCommand(this.world, msg);
            this.updateOrder(false);
            this.startGame();
            break;
          case 'placement': {
            const { placement } = this.world;
            if (!placement || this.world.site || this.mapId !== msg.mapId) return;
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
              if (this.world.site) {
                this.world.cancel();
                this.clearInput();
                break;
              }
              if (!this.world.party.selected && !this.world.source && !this.world.hallSelected && !this.world.selectedBuilding)
                return send({ type: 'menu' });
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

  private villageCommand(world: Landscape, cmd: VillageAction) {
    const village = world.village!;
    const { party } = world;
    const notice = (text: string) => send({ type: 'notice', mapId: this.mapId, text });
    const building = 'building' in cmd ? village.buildings.find(b => b.id === cmd.building) : undefined;
    if ('building' in cmd && !building) return;
    if (world.site && !['build', 'cancel', 'turn'].includes(cmd.action)) return;
    let error: string | undefined;
    switch (cmd.action) {
      case 'autopilot':
        village.ai.setEnabled(cmd.enabled, cmd.growth === true);
        break;
      case 'begin':
        if (!kinds.includes(cmd.kind)) return;
        this.clearInput();
        this.draft++;
        world.begin(cmd.kind, this.view.focus);
        this.view.reset();
        break;
      case 'turn':
        world.site?.turn();
        break;
      case 'cancel':
        world.cancel();
        this.clearInput();
        break;
      case 'build': {
        if (!world.site || this.draft !== cmd.draft) return;
        this.view.update();
        const site = this.view.siteVisible && world.site.confirm(cmd.revision);
        if (!site) return notice('Участок изменился. Проверьте место ещё раз');
        error = village.build(site, cmd.builder);
        if (!error) {
          this.clearInput();
          world.cancel();
          this.appearanceChanged = true;
          notice('Начато строительство · ' + plans[site.kind].title);
        }
        break;
      }
      case 'idle': {
        const unit = village.nextIdle();
        if (!unit) return notice('Все жители заняты');
        world.deselect();
        party.select(unit);
        this.view.focus.copy(unit.position);
        this.view.distance = Math.min(this.view.distance, 19);
        break;
      }
      case 'center':
        world.selectBuilding(0);
        this.view.reset();
        break;
      case 'upgrade':
        if (!world.hallSelected || cmd.level !== village.center.level || cmd.resume !== !!village.center.upgrade) return;
        error = village.improve(cmd.builder);
        break;
      case 'pauseUpgrade':
        if (world.hallSelected && cmd.level === village.center.level && village.center.upgrade)
          village.pause(village.center.upgrade);
        break;
      case 'invite':
        if (!world.hallSelected || cmd.population !== village.units.length) return;
        error = village.invite(cmd.role);
        if (!error) {
          notice('В поселении новый житель');
          this.appearanceChanged = true;
        }
        break;
      case 'speed':
        this.clock.cycleSpeed();
        break;
      case 'save':
        send({ type: 'saved', mapId: this.mapId, data: saveGame(village, this.settings!, this.clock.speed) });
        break;
      case 'pause':
        village.pause(building!);
        break;
      case 'enable':
        if (building!.progress === 1 && (recipeFor(building!.site) || station(building!.site)))
          building!.enabled = true;
        break;
      case 'locate':
        world.selectBuilding(building!.id);
        this.view.focus.set(building!.site.x, building!.site.y, building!.site.z);
        this.view.distance = 22;
        break;
      case 'resume': {
        const unit = village.units.find(u => u.id === cmd.builder);
        if (unit) error = village.resume(building!, unit);
        break;
      }
      case 'trade':
        error = village.trade(building!, cmd.deal);
        if (!error) notice('Обмен завершён');
        break;
    }
    if (error) notice(error);
  }

  private reportVillage(now: number, force = false) {
    const world = this.world, v = world?.village;
    if (!world?.env.hall || !v || !this.view.playing || (!force && now < this.reportAt)) return;
    this.reportAt = now + 200;
    const site = world.site;
    const builders = v.units.filter(u => v.builder(u)).map(u => {
      const r = v.party.residents.get(u.id)!;
      return { id: u.id, label: r.givenName + ' · ' + professions[r.profession], free: v.idle(u) };
    });
    const { level, upgrade } = v.center;
    const builder = upgrade && v.worker(upgrade);
    const data: VillageReport = {
      speed: this.clock.speed,
      center: { level, percent: upgrade && Math.floor(100 * upgrade.progress),
        worker: builder && v.party.residents.get(builder.id)!.givenName },
      autopilot: { enabled: v.ai.enabled, goal: v.ai.goal, growth: v.ai.growth?.report,
        completed: new Set(v.buildings.filter(b => b.progress === 1).map(b => b.site.kind)).size },
      population: v.units.length, capacity: v.capacity, idle: v.units.filter(u => v.idle(u)).length,
      builders, products: v.products, hungry: v.hungry, mealIn: Math.ceil(mealInterval - v.mealTime),
      draft: site && { id: this.draft, revision: site.revision, kind: site.current.site.kind,
        issue: this.view.siteVisible ? site.current.issue : 'offscreen' },
      selected: world.hallSelected ? 0 : world.selectedBuilding,
      buildings: v.buildings.map(b => {
        const worker = v.worker(b);
        return { id: b.id, kind: b.site.kind, percent: Math.floor(100 * b.progress), enabled: b.enabled,
          worker: worker && v.party.residents.get(worker.id)!.givenName, farm: b.site.kind !== 'field' || v.hasFarm(b),
          cycle: Math.floor(b.cycle), waiting: !v.ai.permits(b) };
      }),
    };
    const next = JSON.stringify(data);
    if (this.lastReport === next) return;
    this.lastReport = next;
    send({ type: 'village', mapId: this.mapId, data });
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
        this.world = this.renderer.setMap(data, settings.type, extra, levels, options?.detail, request.saved);
        this.settings = settings;
        this.lastReport = '';
      } catch (error) {
        if (this.terrain === task) {
          if (request.saved) send({ type: 'loadFailed', mapId: request.id });
          else reportError(error);
        }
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
      this.clock = new GameClock(request.saved?.speed);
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
        send({ type: 'ready', id: request.id, population, placing,
          capacity: placing ? 0 : this.world?.village?.capacity ?? population, readyMs });
        if (request.saved) for (const [kind, amount] of Object.entries(request.saved.stock)) {
          send({ type: 'stock', mapId: request.id, kind: kind as keyof typeof request.saved.stock, amount });
        }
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
    const village = this.world?.village;
    const hallPlaces = this.world?.hallSelected ? village?.centerPlan.places ?? townHallPlaces : undefined;
    const work = selected ? party.gathering.info(selected.id) : undefined;
    const assignment = selected && village?.jobs.get(selected);
    let task: string | undefined;
    if (assignment) {
      const plan = 'site' in assignment ? plans[assignment.site.kind] : village!.nextLevel!;
      if (assignment.progress < 1) task = (selected!.path.length ? 'Идёт на стройку' : 'Строит') + ' · ' + plan.title;
      else if ('site' in assignment && !station(assignment.site))
        task = (selected!.path.length ? 'Идёт на работу' : 'Работает') + ' · ' + plan.title;
    } else if (selected && village?.ai.enabled && village.idle(selected) && !work?.stage && this.blockedTimer === undefined) {
      task = work?.amount ? 'Ждёт разгрузки' : village.ai.idleTask(selected);
    }
    const lastWork = this.order?.work;
    const state: OrderState =
      this.blockedTimer !== undefined && party ? party.rejection : selected?.path.length ? 'walking' : 'idle';
    const previous = this.order?.source;
    const changed = this.order?.mapId !== this.mapId || this.order?.unit?.id !== selected?.id;
    if (
      !changed && !result && this.order?.state === state && this.order.task === task && this.order.hallPlaces === hallPlaces &&
      work?.stage === lastWork?.stage && work?.resource === lastWork?.resource && work?.amount === lastWork?.amount &&
      previous?.kind === source?.kind && previous?.remaining === source?.remaining &&
      previous?.capacity === source?.capacity
    ) return;
    const unit = selected ? party.residents.info(selected.id) : null;
    this.order = { type: 'order', mapId: this.mapId, unit, state, work, source, hallPlaces, task };
    // Маршрут меняет только подсказку. Рюкзак нужен при выборе и в ответ на команду.
    if (selected && (changed || result)) {
      const key = selected.outfit.portraitKey;
      const portrait = changed || this.portraitKey !== key ? this.renderer.portrait(selected) : undefined;
      this.portraitKey = key;
      send({ ...this.order, inventory: party.residents.get(selected.id)!.inventory, portrait, result });
    } else send(this.order);
  }

  private reportPlacement(): void {
    const placement = this.world?.hallPlacement;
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
    const v = this.world!.village;
    let changed = false;
    this.clock.advance(performance.now(), dt => {
      const active = v ? v.update(dt, !this.world!.site) : this.world!.party.update(dt);
      changed ||= active;
      return active || !!v?.ticking;
    });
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
    if (walking && !this.dirty && this.world.site && now >= this.reportAt && this.world.site.checkOccupants())
      this.dirty = true;
    if (running || this.dirty || this.appearanceChanged) {
      monitor?.beginRender();
      this.renderer.render(this.time, this.dirty || moving, walking || this.appearanceChanged);
      if (this.world.placement) {
        this.reportPlacement();
        if (this.dirty || moving) this.updateCursor();
      }
      this.reportVillage(now, this.dirty);
      const data = monitor?.finish(this.world.party, movementMs, this.world.distant);
      if (data) send({ type: 'measurement', mapId: this.mapId, run: this.run, data });
      const sample = this.statistics.sample(now, this.renderer.frameCounts);
      if (sample) send({ type: 'statistics', mapId: this.mapId, data: sample });
      this.appearanceChanged = false;
      this.dirty = false;
    } else if (this.world.village) this.reportVillage(now);
    if (!this.clock.running && !running && this.world.village) this.reportVillage(now, true);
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
