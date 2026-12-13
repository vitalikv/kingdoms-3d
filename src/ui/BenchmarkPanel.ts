import { distances, populations, standardTrial, type Recording, type SettlementSettings, type Trial } from '@/core/Benchmark';
import type { MapSettings } from '@/core/MapSettings';
import type { Measurement } from '@/threeApp/benchmark/Metrics';
import type { MainToWorkerMsg } from '@/threeApp/worker/WorkerTypes';
import './benchmark.css';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const format = (n: number) => number.format(n);
const mib = (bytes: number) => format(bytes / 1048576);

function field(key: string, label: string, variants: readonly number[] | Record<string, string>) {
  const values = Array.isArray(variants) ? variants.map(n => [n, format(n)]) : Object.entries(variants);
  return `<label>${label}<select name="${key}">${values.map(([id, name]) =>
    `<option value="${id}">${name}</option>`).join('')}</select></label>`;
}

export class BenchmarkPanel {
  private readonly root = document.createElement('details');
  private readonly form = document.createElement('form');
  private readonly title = document.createElement('summary');
  private readonly rate = document.createElement('span');
  private readonly output = document.createElement('output');
  private readonly status = document.createElement('div');
  private readonly reports: object[] = [];
  private readonly send: (msg: MainToWorkerMsg) => void;
  private mapId = 0;
  private map!: MapSettings;
  private run = 0;
  private left = 0;
  private recording?: Recording;
  public settlement: SettlementSettings;

  constructor(options: SettlementSettings, send: (msg: MainToWorkerMsg) => void, regenerate: () => void) {
    this.send = send;
    this.settlement = options;
    this.root.id = 'benchmark';
    this.root.open = window.innerWidth > 760;
    this.title.append('Поселение', this.rate);
    this.form.innerHTML = `
      <fieldset>
        ${field('population', 'Жителей', populations)}
        ${field('placement', 'Размещение', { compact: 'Вместе', spread: 'По карте' })}
        ${field('variety', 'Комплекты', { mixed: 'Смешанные', repeat: 'Повторы', unique: 'Уникальные' })}
        ${field('detail', 'Детализация', { auto: 'Авто', original: 'Исходная', lod1: 'Только LOD 1', lod2: 'Только LOD 2' })}
        ${field('distance', 'Дистанция', distances)}
        ${field('walking', 'В пути', { 0: 'Стоят', one: 'Один', 25: '25 %', 50: '50 %', 100: 'Все' })}
        ${field('continuous', 'Кадры', { true: 'Без лимита', false: 'Игровые' })}
        ${field('omit', 'Исключить', {
          none: 'Ничего', poses: 'Анимацию поз', units: 'Всех жителей', cast: 'Тени жителей',
          shadows: 'Все тени', reflection: 'Отражение', minimap: 'Мини-карту',
        })}
      </fieldset>
      <fieldset>
        ${field('warmup', 'Прогрев, с', [1, 2, 5, 10])}
        ${field('duration', 'Замер, с', [3, 5, 10, 20, 60])}
        ${field('repeat', 'Повторов', [1, 3, 5])}
      </fieldset>
      <div class="bench-actions">
        <button type="submit">Записать</button>
        <button type="button" name="save" disabled>JSON</button>
      </div>`;
    this.root.append(this.title, this.output, this.form, this.status);
    document.querySelector('#hud')!.append(this.root);
    for (const [name, value] of Object.entries({ ...options, ...standardTrial, warmup: 5, duration: 20, repeat: 3 })) {
      this.control(name).value = String(value);
    }
    this.root.addEventListener('keydown', event => {
      if (event.key !== 'Escape') event.stopPropagation();
    });
    this.form.onchange = event => {
      const field = event.target as HTMLSelectElement;
      const name = field.name;
      if (name in this.settlement) {
        this.settlement = {
          population: Number(this.control('population').value) as SettlementSettings['population'],
          placement: this.control('placement').value as SettlementSettings['placement'],
          variety: this.control('variety').value as SettlementSettings['variety'],
          detail: this.control('detail').value as SettlementSettings['detail'],
        };
        this.lock(true);
        this.status.textContent = 'Создаём поселение…';
        regenerate();
      } else if (name in standardTrial) this.apply();
    };
    this.form.onsubmit = event => {
      event.preventDefault();
      if (this.left) {
        this.stop();
        this.apply();
        return;
      }
      this.recording = { warmup: Number(this.control('warmup').value), duration: Number(this.control('duration').value) };
      this.left = Number(this.control('repeat').value);
      this.lock(true);
      this.form.querySelector('button')!.textContent = 'Остановить';
      this.apply();
    };
    this.control('save').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(this.reports, null, 2)], { type: 'application/json' }));
      a.download = 'kingdoms-' + this.map.seed + '.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }

  private control(name: string) {
    return this.form.elements.namedItem(name) as HTMLSelectElement | HTMLButtonElement;
  }

  private lock(value: boolean): void {
    this.form.querySelectorAll('fieldset').forEach(field => field.disabled = value);
  }

  public stop(): void {
    this.lock(false);
    this.left = 0;
    this.recording = undefined;
    this.form.querySelector('button')!.textContent = 'Записать';
    this.status.textContent = this.reports.length ? 'Записано замеров · ' + this.reports.length
      : 'Запись и смена полей «В пути» или «Исключить» сбрасывают маршруты';
  }

  public play(mapId: number, map: MapSettings): void {
    this.mapId = mapId;
    this.map = { ...map };
    this.stop();
    this.apply();
  }

  private apply(): void {
    const value = (name: string) => this.control(name).value;
    const trial: Trial = {
      walking: value('walking') === 'one' ? 'one' : Number(value('walking')) as Trial['walking'],
      distance: Number(value('distance')), continuous: value('continuous') === 'true',
      omit: value('omit') as Trial['omit'],
    };
    this.output.textContent = 'Подготовка…';
    if (this.left) this.status.textContent = 'Прогрев…';
    this.send({ type: 'trial', mapId: this.mapId, trial, run: ++this.run, recording: this.recording });
  }

  public idle(run: number): void {
    if (run !== this.run) return;
    this.stop();
    this.rate.textContent = ' · Пауза';
    this.output.textContent = 'Игра остановила отрисовку в покое. Для замера выберите «Без лимита».';
  }

  public update(run: number, data: Measurement): void {
    if (run !== this.run) return;
    const { frame, cpu, gpu, total, passes, memory, wardrobe } = data;
    this.rate.textContent = ` · ${format(data.fps)} FPS`;
    const pass = (p: typeof total) => format(Math.round(p.calls));
    this.output.textContent = [
      `В кадре ${Math.round(passes.main.residents)} из ${data.population} · Идут ${data.walking}`,
      `Кадр ${format(frame.mean)} мс · P95 ${format(frame.p95)}`,
      `CPU ${format(cpu.mean)} мс · GPU ${gpu ? format(gpu.mean) + ' мс' : 'н/д'}`,
      `Вызовы ${pass(total)} · △ ${format(Math.round(total.triangles))}`,
      `Мир ${pass(passes.main)} · Тени ${pass(passes.shadow)} · Вода ${pass(passes.reflection)}`,
      `Полные сборки ${wardrobe.active} · ${mib(wardrobe.activeBytes)} МиБ`,
      `Кости и LOD · ${mib(memory.boneBytes + memory.batchBytes + memory.lodBytes)} МиБ`,
      `LOD 0 / 1 / 2 · ${data.lod.join(' / ')}`,
    ].join('\n');
    if (!this.left) return;
    if (data.recording !== 'complete') {
      this.status.textContent = (data.recording === 'warmup' ? 'Прогрев' : 'Запись') +
        ' · ' + Math.ceil(data.remaining / 1000) + ' с · Осталось ' + this.left;
      return;
    }
    const report = {
      map: this.map, settlement: this.settlement, settings: this.recording,
      browser: navigator.userAgent, dpr: window.devicePixelRatio, viewport: [innerWidth, innerHeight],
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, ...data,
    };
    this.reports.push(report);
    this.control('save').disabled = false;
    this.root.dispatchEvent(new CustomEvent('measurement', { detail: report }));
    if (--this.left) this.apply();
    else this.stop();
  }
}
