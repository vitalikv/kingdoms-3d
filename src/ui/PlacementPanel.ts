import type { MainToWorkerMsg, WorkerToMainMsg } from '@/threeApp/worker/WorkerTypes';
import './placement.css';

type PlacementMessage = Extract<WorkerToMainMsg, { type: 'placement' }>;
const messages: Record<NonNullable<PlacementMessage['issue']>, [string, string]> = {
  water: ['Здесь вода', 'Перенесите ратушу на сушу'],
  border: ['Здесь край карты', 'Сместите ратушу ближе к центру'],
  slope: ['Слишком крутой склон', 'Выберите более ровную площадку'],
  occupied: ['Площадка занята', 'Выберите место без деревьев и камней'],
  entry: ['Вход перекрыт', 'Поверните или перенесите ратушу'],
  crowd: ['Мало места для жителей', 'Поверните или перенесите ратушу'],
  offscreen: ['Место за краем экрана', 'Вернитесь к зданию или смените место'],
};

export class PlacementPanel {
  private readonly stage = document.querySelector<HTMLElement>('#stage')!;
  private readonly panel = document.querySelector<HTMLElement>('#placing')!;
  private readonly settlement = document.querySelector<HTMLElement>('#settlement')!;
  private readonly notice = document.querySelector<HTMLElement>('#established')!;
  private readonly confirm = document.querySelector<HTMLButtonElement>('#confirm')!;
  private readonly reset = document.querySelector<HTMLButtonElement>('#safe')!;
  private mapId = 0;
  private revision = 0;
  private issue: PlacementMessage['issue'] | null = null;
  private timer?: number;

  constructor(send: (message: MainToWorkerMsg) => void) {
    const turn = document.querySelector<HTMLButtonElement>('#turn')!;
    turn.onclick = () => send({ type: 'placement', mapId: this.mapId, action: 'turn' });
    this.reset.onclick = () => send({ type: 'placement', mapId: this.mapId, action: 'reset' });
    this.confirm.onclick = () => {
      this.confirm.disabled = true;
      send({ type: 'found', mapId: this.mapId, revision: this.revision });
    };
    window.addEventListener('keydown', event => {
      if (event.code !== 'KeyR' || event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
          this.panel.hidden || !this.stage.classList.contains('playing')) return;
      turn.click();
    });
    this.stage.addEventListener('pointerdown', () => {
      if (!this.notice.hidden) this.dismiss();
    });
  }

  public dismiss(): void {
    clearTimeout(this.timer);
    this.notice.hidden = true;
  }

  public setMap(mapId: number, placing: boolean): void {
    this.mapId = mapId;
    this.issue = null;
    this.dismiss();
    this.stage.classList.toggle('placing', placing);
    this.panel.hidden = !placing;
    this.settlement.hidden = placing;
    this.confirm.disabled = this.reset.hidden = true;
    const center = document.querySelector<HTMLButtonElement>('#center')!;
    center.title = placing ? 'К выбранному месту · Home' : 'К исходной точке · Home';
    center.setAttribute('aria-label', center.title);
  }

  public update({ mapId, revision, suggested, issue }: PlacementMessage): void {
    if (this.panel.hidden || mapId !== this.mapId) return;
    this.revision = revision;
    this.reset.hidden = suggested && issue !== 'offscreen';
    this.confirm.disabled = !!issue;
    // Угол меняется с каждым движением мыши, текст — только при смене результата проверки.
    if (issue === this.issue) return;
    this.issue = issue;
    this.panel.querySelector('#tools')!.classList.toggle('blocked', !!issue);
    this.panel.querySelector('.sign use')!.setAttribute('href', issue ? '#bad' : '#check');
    const [title, detail] = issue ? messages[issue] : [
      'Место подходит',
      matchMedia('(pointer:coarse)').matches ? 'Коснитесь карты, чтобы сменить место' : 'Нажмите на карту, чтобы сменить место'
    ];
    const status = this.panel.querySelector('#status')!;
    status.classList.toggle('long', title.length > 20);
    status.textContent = title;
    this.panel.querySelector('#detail')!.textContent = detail;
  }

  public founded(): void {
    this.setMap(this.mapId, false);
    if (!this.stage.classList.contains('playing')) return;
    this.notice.hidden = false;
    this.timer = window.setTimeout(() => this.dismiss(), 3200);
  }
}
