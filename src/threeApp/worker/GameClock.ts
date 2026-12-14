const speeds = [1, 2, 4, 8] as const;
export type GameSpeed = typeof speeds[number];

/** Время поселения на одной карте. Вход в меню сохраняет долю шага. */
export class GameClock {
  private last?: number;
  private fraction = 0;
  private speedIndex: number;

  constructor(speed: GameSpeed = 1) {
    this.speedIndex = Math.max(0, speeds.indexOf(speed));
  }

  public get speed(): GameSpeed {
    return speeds[this.speedIndex];
  }

  public cycleSpeed(): void {
    this.speedIndex = (this.speedIndex + 1) % speeds.length;
  }

  public get running(): boolean {
    return this.last !== undefined;
  }

  public start(now: number): void {
    this.last ??= now;
  }

  public pause(): void {
    this.last = undefined;
  }

  public advance(now: number, update: (seconds: number) => boolean): boolean {
    if (this.last === undefined || now <= this.last) return false;
    this.fraction += (now - this.last) * this.speed * 60 / 1000;
    this.last = now;
    const steps = Math.floor(this.fraction + 1e-9);
    this.fraction -= steps;
    let changed = false;
    for (let i = 0; i < steps; i++) {
      if (!update(1 / 60)) {
        this.pause();
        this.fraction = 0;
        break;
      }
      changed = true;
    }
    return changed;
  }
}
