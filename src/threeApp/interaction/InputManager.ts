import type { Raycaster } from 'three';
import { ContextSingleton } from '../../core/ContextSingleton.ts';
import { CameraManager } from '../scene/CameraManager.ts';
import type { MapCursor, PointerMessage } from '../worker/WorkerTypes';

export type ClickAction = 'select' | 'command' | 'tap';
type TurnTarget = { turn(radians: number): void };
type PickBuilding = (caster: Raycaster) => TurnTarget | undefined;

interface Pointer {
  x: number;
  y: number;
  button: number;
  drag: boolean;
  building?: TurnTarget;
}

const dragThreshold = 6;
const radiansPerPixel = Math.PI / 360;

export class InputManager extends ContextSingleton {
  private readonly pointers = new Map<number, Pointer>();
  private readonly keys = new Set<string>();
  private mouse?: PointerMessage;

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
    this.mouse = undefined;
  }

  public cursor(pick?: PickBuilding): MapCursor {
    for (const pointer of this.pointers.values()) {
      if (pointer.building) return 'rotate';
      if (pointer.drag) return 'drag';
    }
    if (this.mouse && !this.pointers.size && pick?.(CameraManager.inst().rayAt(this.mouse.x, this.mouse.y)))
      return 'rotate';
    return 'default';
  }

  public pointer(event: PointerMessage, pick?: PickBuilding): ClickAction | 'move' | null {
    const { pointerId, x, y, button, type } = event;
    if (event.pointerType === 'mouse') {
      if (type === 'pointerleave') this.mouse = undefined;
      else if (type !== 'pointercancel') this.mouse = event;
    }
    if (type === 'pointerleave') return null;
    if (type === 'pointerdown') {
      // Захватываем цель один раз. Выход за контур не передаёт жест камере.
      const building = event.pointerType === 'mouse' && button === 0
        ? pick?.(CameraManager.inst().rayAt(x, y)) : undefined;
      this.pointers.set(pointerId, { x, y, button, drag: false, building });
      if (this.pointers.size > 1) {
        for (const pointer of this.pointers.values()) {
          pointer.building = undefined;
          pointer.drag = true;
        }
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
      if (type !== 'pointerup' || button !== pos.button) {
        this.mouse = undefined;
        return null;
      }
    }

    if (pos.building) {
      if (tap) return null;
      pos.drag = true;
      pos.x = x;
      pos.y = y;
      if (!dx) return null;
      pos.building.turn(dx * radiansPerPixel);
      return 'move';
    }
    if (type === 'pointerup') {
      if (!tap) return null;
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
