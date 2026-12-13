import type { RenderSample } from '@/threeApp/scene/RenderStatistics';
import './webgl-stats.css';

const integer = new Intl.NumberFormat('ru-RU');
const seconds = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export class WebGLStats {
  private readonly button = document.querySelector<HTMLButtonElement>('#stats-button')!;
  private readonly panel = document.querySelector<HTMLElement>('#stats-panel')!;
  private readonly values = document.querySelectorAll<HTMLElement>('#webgl-stats [data-stat]');

  constructor() {
    const { button, panel } = this;
    const toggle = () => {
      panel.hidden = !panel.hidden;
      button.setAttribute('aria-expanded', String(!panel.hidden));
      panel.style.inset = '';
      if (panel.hidden && panel.contains(document.activeElement)) button.focus();
    };
    button.onclick = toggle;
    panel.querySelector('button')!.onclick = toggle;
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !panel.getClientRects().length || document.querySelector('dialog[open], .show-tip')) return;
      event.stopPropagation();
      toggle();
    });

    const header = panel.querySelector('header')!;
    let offsetX = 0, offsetY = 0;
    header.onpointerdown = event => {
      if (event.button !== 0 || !event.isPrimary || (event.target as Element).closest('button')) return;
      const bounds = panel.getBoundingClientRect();
      offsetX = event.clientX - bounds.left;
      offsetY = event.clientY - bounds.top;
      header.setPointerCapture(event.pointerId);
    };
    header.onpointermove = event => {
      if (!header.hasPointerCapture(event.pointerId)) return;
      const x = Math.max(0, Math.min(event.clientX - offsetX, innerWidth - panel.offsetWidth));
      const y = Math.max(0, Math.min(event.clientY - offsetY, innerHeight - panel.offsetHeight));
      panel.style.inset = `${y}px auto auto ${x}px`;
    };
    window.addEventListener('resize', () => panel.style.inset = '');
  }

  public ready(ms: number): void {
    for (const value of this.values) {
      value.textContent = value.dataset.stat === 'ready' ? seconds.format(ms / 1000) + ' с' : '—';
    }
  }

  public update({ fps, calls, triangles }: RenderSample): void {
    const text = {
      fps: fps === null ? '—' : integer.format(fps),
      calls: integer.format(calls),
      triangles: integer.format(triangles),
    };
    for (const value of this.values) {
      const key = value.dataset.stat;
      if (key === 'fps' || key === 'calls' || key === 'triangles') value.textContent = text[key];
    }
  }
}
