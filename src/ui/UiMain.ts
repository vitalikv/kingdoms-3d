import { ContextSingleton } from '@/core/ContextSingleton';
import { TYPES, SIZES, type MapSettings } from '@/core/MapSettings';
import { ResourceManager } from '@/core/ResourceManager';
import { WorkerManager } from '@/threeApp/worker/WorkerManager';
import type { OrderState, WorkerToMainMsg } from '@/threeApp/worker/WorkerTypes';
import { bindResourceBar, showSource } from './ResourceBar';
import { showUnit } from './UnitCard';
import { InventoryPanel } from './InventoryPanel';
import { StylePicker } from './StylePicker';
import { readSettlement } from '@/core/Benchmark';
import { BenchmarkPanel } from './BenchmarkPanel';
import { WebGLStats } from './WebGLStats';
import { PlacementPanel } from './PlacementPanel';
import { VillagePanel } from './VillagePanel';
import { readSave, type SaveGame } from '@/threeApp/units/SaveGame';

const saveKey = 'kingdoms-3d.v1';

const sizes = ['Малая', 'Средняя', 'Большая'];

function element<T extends Element = HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error('Не найден элемент ' + selector);
  return node;
}

export class UiMain extends ContextSingleton {
  private readonly stage = element('#stage');
  private readonly canvas = element<HTMLCanvasElement>('#view');
  private readonly menu = element('#menu');
  private readonly play = element<HTMLButtonElement>('#play');
  private readonly busy = element('#busy');
  private readonly seed = element<HTMLInputElement>('#seed');
  private readonly settings: MapSettings = { type: 0, size: SIZES[1], seed: Number(this.seed.value) };
  private readonly worker = WorkerManager.inst();
  private readonly inventory = new InventoryPanel((msg) => this.worker.send(msg));
  private readonly stylePicker = new StylePicker((msg) => this.worker.send(msg));
  private showPopulation!: ReturnType<typeof bindResourceBar>;
  private readonly orderText: Record<OrderState, string> = {
    blocked: 'Сюда нельзя пройти',
    empty: 'Запас исчерпан',
    walking: 'В пути',
    idle: 'Укажите точку на земле',
  };
  private requestId = 0;
  private openWhenReady = false;
  private overview = false;
  private pointerOnLeft = false;
  private benchmark?: BenchmarkPanel;
  private readonly statistics = new WebGLStats();
  private readonly placement = new PlacementPanel(msg => this.worker.send(msg));
  private readonly village = new VillagePanel(msg => this.worker.send(msg));

  public init(): void {
    try {
      this.worker.init({
        canvas: this.canvas,
        mini: element<HTMLCanvasElement>('#mini'),
        guide: element<HTMLCanvasElement>('#marks'),
        menu: this.menu,
        onMessage: (msg) => this.handleMessage(msg),
      });
      this.bindControls();
      this.bindFullscreen();
      this.showPopulation = bindResourceBar(element('#settlement'));
      const options = readSettlement(location.search);
      if (options) this.benchmark = new BenchmarkPanel(options, msg => this.worker.send(msg), () => this.generate());
      if (!options) this.bindSave();
      this.generate();
    } catch (error) {
      this.showError(error);
    }
  }

  private handleMessage(msg: WorkerToMainMsg): void {
    switch (msg.type) {
      case 'ready':
        if (msg.id !== this.requestId) return;
        ResourceManager.inst().reset();
        this.village.reset(msg.id);
        this.placement.setMap(msg.id, msg.placing);
        this.showPopulation(msg.population, msg.capacity);
        this.statistics.ready(msg.readyMs);
        this.play.disabled = false;
        this.busy.hidden = true;
        if (this.openWhenReady) this.changeMode(true);
        break;
      case 'placement':
        if (msg.mapId === this.requestId) this.placement.update(msg);
        break;
      case 'founded':
        if (msg.mapId !== this.requestId) return;
        this.showPopulation(msg.population, msg.capacity);
        this.placement.founded();
        break;
      case 'stock':
        if (msg.mapId === this.requestId) {
          ResourceManager.inst().set(msg.kind, msg.amount);
          this.village.refresh();
        }
        break;
      case 'village':
        if (msg.mapId !== this.requestId) return;
        this.showPopulation(msg.data.population, msg.data.capacity);
        this.village.update(msg.data);
        break;
      case 'notice':
        if (msg.mapId === this.requestId) this.village.notice(msg.text);
        break;
      case 'saved':
        if (msg.mapId !== this.requestId) return;
        try {
          localStorage.setItem(saveKey, JSON.stringify(msg.data));
          this.bindSave();
          this.village.notice('Поселение сохранено в браузере');
        } catch {
          this.village.notice('Не удалось записать сохранение в браузер');
        }
        break;
      case 'loadFailed':
        if (msg.mapId === this.requestId) {
          this.loadError();
          this.generate();
        }
        break;
      case 'statistics':
        if (msg.mapId === this.requestId) this.statistics.update(msg.data);
        break;
      case 'measurement':
        if (msg.mapId === this.requestId) this.benchmark?.update(msg.run, msg.data);
        break;
      case 'idle':
        if (msg.mapId === this.requestId) this.benchmark?.idle(msg.run);
        break;
      case 'menu':
        this.changeMode(false);
        break;
      case 'cursor':
        if (msg.mapId !== this.requestId) return;
        this.canvas.classList.toggle('hold', msg.cursor === 'drag');
        this.canvas.classList.toggle('rotate', msg.cursor === 'rotate');
        break;
      case 'order':
        if (msg.mapId !== this.requestId) return;
        this.stage.classList.toggle('selected', !!msg.unit);
        showSource(element('#source'), msg.source, this.benchmark ? msg.hallPlaces : undefined);
        if (msg.unit && msg.inventory && !msg.result) {
          this.stage.classList.toggle('unit-on-left', this.pointerOnLeft);
        }
        showUnit(element('#unit'), msg, this.orderText[msg.state]);
        this.inventory.update(msg);
        this.stylePicker.update(msg.mapId, msg.unit);
        break;
      case 'error':
        this.showError(msg.message);
        break;
    }
  }

  private showError(error: unknown): void {
    console.error(error);
    this.busy.hidden = false;
    this.busy.classList.remove('updating');
    this.busy.textContent = this.benchmark
      ? 'Не удалось запустить испытание. ' + (error instanceof Error ? error.message : String(error))
      : 'Не удалось создать карту. Проверьте поддержку WebGL 2 и OffscreenCanvas и обновите страницу.';
  }

  private loadError() {
    const status = element('#load-status');
    status.hidden = false;
    status.textContent = 'Не удалось прочитать сохранение. Можно начать новую игру.';
  }

  private bindSave() {
    const button = element<HTMLButtonElement>('#load-game');
    try {
      const raw = localStorage.getItem(saveKey);
      if (!raw) return;
      const data = readSave(raw);
      element('#load-status').hidden = true;
      button.hidden = false;
      button.textContent = 'Загрузить · ' + TYPES[data.settings.type] + ' · жителей ' + data.residents.length;
      button.onclick = () => {
        Object.assign(this.settings, data.settings);
        this.seed.value = String(this.settings.seed);
        element('#load-status').hidden = true;
        this.generate(data);
      };
    } catch { this.loadError(); }
  }

  private generate(saved?: SaveGame): void {
    const { type, size } = this.settings;
    element('#type').textContent = TYPES[type];
    element('#size').textContent = sizes[SIZES.indexOf(size)] + ' · ' + size + ' × ' + size;
    element('#map-name').textContent = TYPES[type];
    this.openWhenReady = !!saved || !!this.benchmark && (this.requestId === 0 || this.menu.hidden);
    this.busy.classList.toggle('updating', !this.play.disabled);
    this.busy.hidden = false;
    this.worker.send({ type: 'generate', id: ++this.requestId, settings: this.settings, settlement: this.benchmark?.settlement, saved });
  }

  private applySeed(): void {
    if (!this.seed.value.trim()) this.seed.value = String(this.settings.seed);
    const next = Number(this.seed.value);
    if (next === this.settings.seed) return;
    this.settings.seed = next;
    this.generate();
  }

  private changeMode(playing: boolean): void {
    if (playing) this.applySeed();
    if (!this.busy.hidden) {
      this.openWhenReady = playing;
      return;
    }
    this.openWhenReady = false;
    this.stage.classList.toggle('playing', playing);
    this.menu.hidden = playing;
    this.placement.dismiss();
    element('#hud').hidden = !playing;
    element('#overview').hidden = playing;
    this.setOverview(false);
    this.worker.setPlaying(playing);
    if (playing) this.benchmark?.play(this.requestId, this.settings);
    else this.benchmark?.stop();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  private setOverview(enabled: boolean): void {
    this.overview = enabled;
    element('#overview span').textContent = enabled ? 'К ландшафту' : 'Вся карта';
    element('#overview use').setAttribute('href', enabled ? '#focus' : '#map');
  }

  private bindControls(): void {
    this.canvas.addEventListener('pointerdown', ({ pointerType, offsetX }) => {
      this.pointerOnLeft = offsetX < this.canvas.clientWidth / 2;
      this.orderText.idle = pointerType === 'mouse' ? 'ПКМ по источнику — добывать · по земле — идти' : 'Коснитесь источника или земли';
    });
    document.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((button) => {
      button.addEventListener('click', () => {
        const dir = Number(button.dataset.step);
        const { type, size } = this.settings;
        if (button.dataset.key === 'size') {
          this.settings.size = SIZES[(SIZES.indexOf(size) + dir + SIZES.length) % SIZES.length];
        } else {
          this.settings.type = (type + dir + TYPES.length) % TYPES.length;
        }
        this.generate();
      });
    });
    this.seed.addEventListener('input', () => {
      this.seed.value = this.seed.value.replace(/\D/g, '').slice(0, 8);
    });
    this.seed.addEventListener('change', () => this.applySeed());
    this.seed.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this.seed.blur();
    });
    element('#generate').onclick = () => {
      const code = (crypto.getRandomValues(new Uint32Array(1))[0] % 90000) + 10000;
      this.seed.value = String(code === this.settings.seed ? code + 1 : code);
      this.applySeed();
    };
    this.play.onclick = () => this.changeMode(true);
    element('#back').onclick = () => this.changeMode(false);
    element('#unit-close').onclick = element('#source-close').onclick = () => this.worker.send({ type: 'deselect' });
    element('#overview').onclick = () => {
      this.setOverview(!this.overview);
      this.worker.send({ type: 'overview', enabled: this.overview });
    };
    element('#center').onclick = () => this.worker.send({ type: 'center' });
    element('#north').onclick = () => this.worker.send({ type: 'north' });
    element('#in').onclick = () => this.worker.send({ type: 'zoom', factor: 0.8 });
    element('#out').onclick = () => this.worker.send({ type: 'zoom', factor: 1.25 });
  }

  private bindFullscreen(): void {
    const button = element('#full');
    button.hidden = !document.fullscreenEnabled;
    button.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        button.hidden = true;
      }
    };
    document.addEventListener('fullscreenchange', () => {
      const full = !!document.fullscreenElement;
      element('#full use').setAttribute('href', full ? '#fold' : '#expand');
      button.title = full ? 'Выйти из полноэкранного режима' : 'На весь экран';
      button.setAttribute('aria-label', button.title);
    });
  }
}
