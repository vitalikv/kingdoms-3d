import { ContextSingleton } from '../../core/ContextSingleton.ts';
import { CameraManager } from '../scene/CameraManager.ts';
import type { PointerMessage } from '../worker/WorkerTypes';

export type ClickAction = 'select' | 'command' | 'tap';

interface Pointer {
  x: number;
  y: number;
  button: number;
  drag: boolean;
}

const dragThreshold = 6;

export class InputManager extends ContextSingleton {
  private readonly pointers = new Map<number, Pointer>();
  private readonly keys = new Set<string>();

  public get moving(): boolean {
    return this.keys.size > 0;
  }

  public get dragging(): boolean {
    for (const pointer of this.pointers.values()) if (pointer.drag) return true;
    return false;
  }

  public clear(): void {
    this.pointers.clear();
    this.keys.clear();
  }

  public pointer(event: PointerMessage): ClickAction | 'move' | null {
    const { pointerId, x, y, button, type } = event;
    if (type === 'pointerdown') {
      this.pointers.set(pointerId, { x, y, button, drag: false });
      if (this.pointers.size > 1) {
        for (const pointer of this.pointers.values()) pointer.drag = true;
      }
      return null;
    }

    const pos = this.pointers.get(pointerId);
    if (!pos) return null;
    const dx = x - pos.x,
      dy = y - pos.y;
    const tap = !pos.drag && Math.hypot(dx, dy) < dragThreshold;
    if (type !== 'pointermove') {
      this.pointers.delete(pointerId);
      if (type !== 'pointerup' || !tap || button !== pos.button) return null;
      if (event.pointerType !== 'mouse') return button === 0 ? 'tap' : null;
      if (button === 0) return 'select';
      return button === 2 ? 'command' : null;
    }
    if (tap) return null;

    pos.drag = true;
    const camera = CameraManager.inst();
    if (this.pointers.size === 2) {
      for (const other of this.pointers.values()) {
        if (other === pos) continue;
        const old = Math.hypot(pos.x - other.x, pos.y - other.y);
        camera.zoom(Math.max(5, old) / Math.max(5, Math.hypot(x - other.x, y - other.y)));
      }
    } else if (pos.button === (event.pointerType === 'mouse' ? 0 : 2) || pos.button === 1) {
      camera.turn(-dx * 0.005, dy * 0.005);
    } else {
      camera.pan(dx, dy);
    }
    pos.x = x;
    pos.y = y;
    return 'move';
  }

  public key(code: string, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  public update(dt: number): void {
    const camera = CameraManager.inst();
    const key = (a: string, b?: string) => Number(this.keys.has(a) || (!!b && this.keys.has(b)));
    const dx = key('KeyD', 'ArrowRight') - key('KeyA', 'ArrowLeft');
    const dz = key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown');
    const amount = (dt * camera.distance * 0.58) / Math.max(1, Math.hypot(dx, dz));
    const turn = key('KeyE') - key('KeyQ');
    if (turn) camera.turn(turn * dt * 1.65);
    if (dx || dz) camera.move(dx * amount, dz * amount);
  }
}
