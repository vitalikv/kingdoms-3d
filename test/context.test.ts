import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContextSingleton } from '../src/core/ContextSingleton.ts';

test('менеджеры изолированы по классу и контексту', () => {
  class Camera extends ContextSingleton {
    get context() {
      return this._contextName;
    }
  }
  class Scene extends ContextSingleton {}

  assert.equal(Camera.hasInstance(), false);
  const main = Camera.inst();
  assert.equal(Camera.inst('main'), main);
  assert.notEqual(Scene.inst(), main);

  Camera.setDefaultContext('preview');
  const preview = Camera.inst();
  assert.equal(preview.context, 'preview');
  assert.notEqual(preview, main);
  assert.equal(Camera.inst('preview'), preview);
  assert.equal(Camera.inst('main'), main);

  const replacement = new Camera();
  Camera.setInstance('preview', replacement);
  assert.equal(Camera.inst(), replacement);
  assert.equal(replacement.context, 'preview');
  Camera.destroyInstance();
  assert.equal(Camera.hasInstance('preview'), false);
  assert.equal(Camera.hasInstance('main'), true);

  Camera.destroyAllInstances();
  assert.equal(Camera.hasInstance('main'), false);
  assert.equal(Camera.inst().context, 'main');
  assert.equal(Scene.hasInstance(), true);
});
