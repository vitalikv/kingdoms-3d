interface DrawCounts {
  calls: number;
  triangles: number;
}

export interface RenderSample extends DrawCounts {
  fps: number | null;
}

/** Учитываем только нарисованные кадры. Ожидание лимитера входит в интервал FPS. */
export class RenderStatistics {
  private start?: number;
  private frames = 0;
  private lastUpdate = 0;
  private last?: RenderSample;
  private idleTimer?: ReturnType<typeof setTimeout>;

  public reset(): void {
    this.cancelIdle();
    this.start = undefined;
    this.frames = 0;
    this.last = undefined;
  }

  private cancelIdle(): void {
    if (this.idleTimer === undefined) return;
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }

  // При отключённой анимации воды каждый поворот мышью запрашивает отдельный кадр.
  // Подтверждаем паузу только после секунды без кадров. Рендер для этого не нужен.
  public scheduleIdle({ calls, triangles }: DrawCounts, onIdle: (sample: RenderSample) => void): void {
    this.cancelIdle();
    this.idleTimer = setTimeout(() => {
      this.reset();
      onIdle({ fps: 0, calls, triangles });
    }, 1000);
  }

  public sample(now: number, { calls, triangles }: DrawCounts): RenderSample | undefined {
    this.cancelIdle();
    if (this.start === undefined) this.start = now;
    else this.frames++;

    const elapsed = now - this.start;
    let fps = this.last?.fps ?? null;
    if (elapsed >= 1000) {
      fps = Math.round(this.frames * 1000 / elapsed);
      this.start = now;
      this.frames = 0;
    }
    // Передаём числа последнего кадра до четырёх раз в секунду при изменении вида.
    if (this.last && fps === this.last.fps &&
        (now - this.lastUpdate < 250 || (calls === this.last.calls && triangles === this.last.triangles))) return;
    this.lastUpdate = now;
    this.last = { fps, calls, triangles };
    return this.last;
  }
}
