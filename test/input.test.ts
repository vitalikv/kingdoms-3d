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
