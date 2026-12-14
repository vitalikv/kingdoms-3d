import { ContextSingleton } from '@/core/ContextSingleton';
import grass from '@/assets/sparse_grass_diff_1k.jpg';
import scree from '@/assets/gray_rocks_diff_1k.jpg';
import cliff from '@/assets/rocky_terrain_diff_1k.jpg';
import rock from '@/assets/rock_3_diff_1k.jpg';
import models from '@/assets/wardrobe.glb?url';
import lod1 from '@/assets/wardrobe-lod1.glb?url';
import lod2 from '@/assets/wardrobe-lod2.glb?url';
import scenery from '@/assets/scenery.glb?url';
import hall from '@/assets/town-hall.glb?url';
import village from '@/assets/village.glb?url';
import RenderWorker from './RenderWorker.ts?worker';
import type { MainToWorkerMsg, WorkerToMainMsg, PointerMessage, Viewport } from './WorkerTypes';

interface WorkerOptions {
  canvas: HTMLCanvasElement;
  mini: HTMLCanvasElement;
  guide: HTMLCanvasElement;
  menu: HTMLElement;
  onMessage: (msg: WorkerToMainMsg) => void;
}

/** Основной поток владеет DOM. Холсты передаются воркеру один раз при запуске. */
export class WorkerManager extends ContextSingleton {
  private worker!: Worker;
  private canvas!: HTMLCanvasElement;
  private menu!: HTMLElement;
  private playing = false;

  public init({ canvas, mini, guide, menu, onMessage }: WorkerOptions): void {
    this.canvas = canvas;
    this.menu = menu;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const view = canvas.transferControlToOffscreen();
    const minimap = mini.transferControlToOffscreen();
    this.worker = new RenderWorker({ name: 'render' });
    this.worker.onmessage = ({ data }: MessageEvent<WorkerToMainMsg>) => onMessage(data);
    this.worker.onerror = (event) =>
      onMessage({ type: 'error', message: event.message || 'Ошибка запуска воркера рендера' });
    this.send({
      type: 'init',
      canvas: view,
      mini: minimap,
      guide: guide.transferControlToOffscreen(),
      assets: { grass, scree, cliff, rock, models, scenery, hall, village, lod: [lod1, lod2] },
      viewport: this.viewport(),
      reducedMotion: motion.matches,
    });

    motion.addEventListener('change', () => this.send({ type: 'motion', reducedMotion: motion.matches }));
    window.addEventListener('resize', () => this.send({ type: 'resize', viewport: this.viewport() }));
    window.addEventListener('blur', () => this.send({ type: 'blur' }));
    this.bindCanvas(canvas);
    this.bindMinimap(mini);
    this.bindKeyboard();
  }

  public send(msg: MainToWorkerMsg): void {
    if (msg.type === 'init') this.worker.postMessage(msg, [msg.canvas, msg.mini, msg.guide]);
    else this.worker.postMessage(msg);
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
    this.canvas.classList.remove('hold', 'rotate');
    this.send({ type: 'mode', playing, viewport: this.viewport() });
  }

  private viewport(): Viewport {
    const rect = this.canvas.getBoundingClientRect();
    return {
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
      pixelRatio: window.devicePixelRatio,
      menuRight: this.menu.getBoundingClientRect().right - rect.left,
    };
  }

  private bindCanvas(canvas: HTMLCanvasElement): void {
    const stage = canvas.parentElement!;
    const forward = (type: PointerMessage['type'], event: PointerEvent) => {
      if (!this.playing) return;
      const { pointerId, pointerType, button, offsetX: x, offsetY: y } = event;
      this.send({ type, pointerId, pointerType, button, x, y });
    };

    canvas.addEventListener('contextmenu', (event) => event.preventDefault());
    canvas.addEventListener(
      'wheel',
      (event) => {
        if (!this.playing) return;
        event.preventDefault();
        this.send({ type: 'wheel', deltaY: event.deltaY });
      },
      { passive: false }
    );
    canvas.addEventListener('pointerdown', (event) => {
      if (!this.playing) return;
      canvas.setPointerCapture(event.pointerId);
      forward('pointerdown', event);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (canvas.hasPointerCapture(event.pointerId) ||
          (event.pointerType === 'mouse' && stage.classList.contains('placing'))) forward('pointermove', event);
    });
    canvas.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && stage.classList.contains('placing')) forward('pointerleave', event);
    });
    canvas.addEventListener('pointerup', (event) => forward('pointerup', event));
    canvas.addEventListener('pointercancel', (event) => forward('pointercancel', event));
    canvas.addEventListener('lostpointercapture', (event) => forward('pointercancel', event));
  }

  private bindMinimap(mini: HTMLCanvasElement): void {
    const locate = (event: PointerEvent) => {
      const rect = mini.getBoundingClientRect();
      this.send({
        type: 'locate',
        x: (event.clientX - rect.x) / rect.width,
        y: (event.clientY - rect.y) / rect.height,
      });
    };
    mini.addEventListener('pointerdown', (event) => {
      mini.setPointerCapture(event.pointerId);
      locate(event);
    });
    mini.addEventListener('pointermove', (event) => {
      if (mini.hasPointerCapture(event.pointerId)) locate(event);
    });
  }

  private bindKeyboard(): void {
    const movement = /^(Arrow(Left|Right|Up|Down)|Key[WASDQE])$/;
    window.addEventListener('keydown', (event) => {
      if (!this.playing || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.target instanceof HTMLSelectElement && event.code !== 'Escape') return;
      const { code, repeat } = event;
      if (movement.test(code)) {
        event.preventDefault();
        if (repeat) return;
      } else if (!['Escape', 'Home', 'Minus', 'Equal'].includes(code) || (code === 'Escape' && repeat)) return;
      this.send({ type: 'keydown', code });
    });
    window.addEventListener('keyup', (event) => {
      if (this.playing && movement.test(event.code)) this.send({ type: 'keyup', code: event.code });
    });
  }
}
