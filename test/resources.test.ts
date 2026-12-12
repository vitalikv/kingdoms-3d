import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ResourceManager, resourceKinds } from '../src/core/ResourceManager.ts';

test('запасы начинаются с нуля и сбрасываются при смене карты', () => {
  const stock = new ResourceManager();
  assert.deepEqual(resourceKinds, ['food', 'wood', 'stone', 'clay', 'ironOre', 'gold']);
  const changes: [string, number][] = [];
  stock.onChange = (kind, amount) => changes.push([kind, amount]);
  for (const kind of resourceKinds) assert.equal(stock.get(kind), 0);

  stock.set('wood', 20);
  stock.set('wood', 20);
  stock.set('stone', 5);
  assert.equal(stock.get('wood'), 20);
  assert.equal(stock.get('stone'), 5);
  stock.reset();
  assert.deepEqual(changes, [['wood', 20], ['stone', 5], ['wood', 0], ['stone', 0]]);
  for (const kind of resourceKinds) assert.equal(stock.get(kind), 0);
});

test('некорректное количество не меняет запас и не вызывает обновление панели', () => {
  const stock = new ResourceManager();
  stock.set('food', 10);
  stock.onChange = () => assert.fail('Лишнее обновление');
  for (const amount of [-1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => stock.set('food', amount), RangeError);
  }
  assert.equal(stock.get('food'), 10);
});
