import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { CameraManager } from '../src/threeApp/scene/CameraManager.ts';
import { InputManager } from '../src/threeApp/interaction/InputManager.ts';
import type { PointerMessage } from '../src/threeApp/worker/WorkerTypes.ts';

const viewport = { width: 900, height: 600, menuRight: 350, pixelRatio: 2 };

function setup() {
  const view = CameraManager.inst();
  view.setViewport(viewport);
  view.setMap(
    {
      env: { size: 512, startX: -5, start: { x: 2, z: 3, yaw: 0, workers: [] } },
      at: () => 1,
    },
    0
  );
  view.setViewport(viewport, true);
  view.update();
  return { view, input: InputManager.inst() };
}

afterEach(() => {
  InputManager.destroyAllInstances();
  CameraManager.destroyAllInstances();
});

test('при выходе из меню первый клик до отрисовки кадра попадает в отряд', () => {
  const { view } = setup();
  view.setViewport(viewport, false);
  view.update();
  view.setViewport(viewport, true);
  assert.ok(view.rayAt(450, 300).ray.distanceToPoint(view.focus) < 1e-8);
});

test('луч через центр кадра проходит через точку фокуса после изменения размера', () => {
  const { view } = setup();
  assert.ok(view.rayAt(450, 300).ray.distanceToPoint(view.focus) < 1e-8);
  view.locate(0.75, 0.25);
  view.setViewport({ ...viewport, width: 390, height: 800 });
  view.update();
  assert.equal(view.focus.x, 128);
  assert.equal(view.focus.z, -128);
  assert.ok(view.rayAt(195, 400).ray.distanceToPoint(view.focus) < 1e-8);
  view.setViewport(viewport, false);
  assert.equal(view.focus.x, -5);
});

test('клик отличается от поворота камеры и отменённого захвата', () => {
  const { input, view } = setup();
  const down: PointerMessage = {
    type: 'pointerdown',
    pointerType: 'mouse',
    pointerId: 1,
    button: 0,
    x: 70,
    y: 80,
  };
  input.pointer(down);
  assert.equal(input.pointer({ ...down, type: 'pointerup', x: 72 }), 'select');
  input.pointer(down);
  input.pointer({ ...down, type: 'pointercancel' });
  assert.equal(input.pointer({ ...down, type: 'pointerup' }), null);
  const position = view.camera.position.clone();
  input.pointer(down);
  assert.equal(input.pointer({ ...down, type: 'pointermove', x: 95 }), 'move');
  assert.equal(input.dragging, true);
  assert.equal(input.pointer({ ...down, type: 'pointerup' }), null);
  assert.equal(input.dragging, false);
  view.update();
  assert.ok(position.distanceTo(view.camera.position) > 0.1);
});

test('клик ПКМ отдаёт приказ, перетаскивание ПКМ только сдвигает камеру', () => {
  const { input, view } = setup();
  const down: PointerMessage = {
    type: 'pointerdown',
    pointerType: 'mouse',
    pointerId: 1,
    button: 2,
    x: 70,
    y: 80,
  };
  input.pointer(down);
  assert.equal(input.pointer({ ...down, type: 'pointerup', x: 73 }), 'command');
  input.pointer(down);
  assert.equal(input.pointer({ ...down, type: 'pointercancel' }), null);

  const focus = view.focus.clone();
  input.pointer(down);
  assert.equal(input.pointer({ ...down, type: 'pointermove', button: -1, x: 105 }), 'move');
  assert.ok(view.focus.distanceTo(focus) > 0);
  assert.equal(input.pointer({ ...down, type: 'pointerup', x: 105 }), null);

  input.pointer({ ...down, button: 1 });
  assert.equal(input.pointer({ ...down, type: 'pointerup', button: 1 }), null);
});

test('ЛКМ на макете вращает его в обе стороны вокруг центра, даже за контуром', () => {
  const { input, view } = setup();
  const before = view.camera.matrixWorld.clone();
  let yaw = 0;
  const target = { turn(radians: number) { yaw += radians; } };
  const pick = () => target;
  const down: PointerMessage = {
    type: 'pointerdown', pointerType: 'mouse', pointerId: 1, button: 0, x: 450, y: 300,
  };
  const move = { ...down, type: 'pointermove' as const, button: -1 };
  input.pointer(move, pick);
  assert.equal(input.cursor(pick), 'rotate');
  input.pointer(down, pick);
  assert.equal(input.pointer({ ...move, x: 453 }), null);
  assert.equal(input.pointer({ ...down, type: 'pointerup', x: 453 }), null);
  assert.equal(yaw, 0);

  input.pointer(down, pick);
  assert.equal(input.pointer({ ...move, x: 515, y: 265 }), 'move');
  assert.equal(input.cursor(() => undefined), 'rotate');
  assert.ok(yaw > 0 && yaw < Math.PI / 2);
  const first = yaw;
  input.pointer({ ...move, x: 515, y: 321 });
  assert.equal(yaw, first);
  input.pointer({ ...move, x: 385 });
  assert.ok(Math.abs(yaw + first) < 1e-10);
  assert.equal(input.pointer({ ...down, type: 'pointerup', x: 385 }), null);
  assert.equal(input.cursor(() => undefined), 'default');
  input.pointer(move, pick);
  assert.ok(Math.abs(yaw + first) < 1e-10);
  view.update();
  assert.deepEqual(view.camera.matrixWorld, before);
});

test('пересечение макета во время поворота камеры не меняет цель перетаскивания', () => {
  const { input, view } = setup();
  const position = view.camera.position.clone();
  const pick = () => ({ turn() { assert.fail('Макет не захвачен'); } });
  const down: PointerMessage = {
    type: 'pointerdown', pointerType: 'mouse', pointerId: 1, button: 0, x: 170, y: 180,
  };
  input.pointer(down, () => undefined);
  input.pointer({ ...down, type: 'pointermove', x: 450, y: 300 }, pick);
  assert.equal(input.cursor(pick), 'drag');
  assert.equal(input.pointer({ ...down, type: 'pointerup', x: 450, y: 300 }, pick), null);
  assert.equal(input.cursor(pick), 'rotate');
  view.update();
  assert.ok(position.distanceTo(view.camera.position) > .1);
  input.pointer({ ...down, type: 'pointerleave' });
  assert.equal(input.cursor(pick), 'default');
  input.pointer(down, pick);
  input.pointer({ ...down, type: 'pointercancel' });
  assert.equal(input.cursor(pick), 'default');
  input.pointer(down, pick);
  input.clear();
  assert.equal(input.pointer({ ...down, type: 'pointermove', x: 250 }, pick), null);
  assert.equal(input.pointer({ ...down, type: 'pointerup', x: 250 }, pick), null);
});

test('ПКМ и сенсорные жесты над моделью сохраняют управление картой', () => {
  const { input, view } = setup();
  const pick = () => { assert.fail('Для поворота нужна ЛКМ'); };
  const mouse: PointerMessage = {
    type: 'pointerdown', pointerType: 'mouse', pointerId: 1, button: 2, x: 450, y: 300,
  };
  const focus = view.focus.clone();
  input.pointer(mouse, pick);
  input.pointer({ ...mouse, type: 'pointermove', x: 505 }, pick);
  assert.ok(view.focus.distanceTo(focus) > 0);
  input.pointer({ ...mouse, type: 'pointerup', x: 505 }, pick);
  const touch = { ...mouse, pointerType: 'touch', button: 0 };
  input.pointer(touch, pick);
  assert.equal(input.pointer({ ...touch, type: 'pointerup' }, pick), 'tap');
});

test('жест двумя пальцами меняет масштаб без клика, потеря фокуса останавливает движение', () => {
  const { input, view } = setup();
  const first: PointerMessage = {
    type: 'pointerdown',
    pointerType: 'touch',
    pointerId: 1,
    button: 0,
    x: 20,
    y: 10,
  };
  const second = { ...first, pointerId: 2, x: 120 };
  input.pointer(first);
  assert.equal(input.pointer({ ...first, type: 'pointerup' }), 'tap');
  input.pointer(first);
  input.pointer(second);
  const distance = view.distance;
  input.pointer({ ...second, type: 'pointermove', x: 145 });
  assert.equal(view.distance, distance * 0.8);
  assert.equal(input.pointer({ ...first, type: 'pointerup' }), null);
  assert.equal(input.pointer({ ...second, type: 'pointerup', x: 145 }), null);

  input.key('KeyW', true);
  input.update(0.1);
  assert.ok(view.focus.z < 3);
  const focus = view.focus.clone();
  input.clear();
  input.update(0.1);
  assert.equal(input.moving, false);
  assert.deepEqual(view.focus, focus);
});
