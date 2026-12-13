import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RenderStatistics } from '../src/threeApp/scene/RenderStatistics.ts';

test('FPS учитывает интервалы отрисованных кадров и пропуски игрового ограничителя', () => {
  const stats = new RenderStatistics();
  const counts = { calls: 184, triangles: 1735642 };
  assert.deepEqual(stats.sample(0, counts), { fps: null, ...counts });
  for (let i = 1; i < 30; i++) assert.equal(stats.sample(i * 1000 / 30, counts), undefined);
  assert.deepEqual(stats.sample(1000, counts), { fps: 30, ...counts });
  assert.equal(stats.sample(1500, counts), undefined);
  assert.deepEqual(stats.sample(2300, counts), { fps: 2, ...counts });
});

test('числа команд и треугольников берутся из последнего кадра и не задерживают новый FPS', () => {
  const stats = new RenderStatistics();
  const counts = { calls: 337, triangles: 2400347 };
  const initial = stats.sample(10, counts);
  counts.calls = 921;
  counts.triangles = 6005791;
  assert.equal(initial?.calls, 337);
  assert.equal(stats.sample(120, counts), undefined);
  assert.deepEqual(stats.sample(260, counts), { fps: null, ...counts });
  counts.calls++;
  assert.deepEqual(stats.sample(980, counts), { fps: null, ...counts });
  assert.deepEqual(stats.sample(1010, counts), { fps: 4, ...counts });
});

test('отдельные запросы при повороте камеры считаются до секунды без отрисовки', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stats = new RenderStatistics();
  const counts = { calls: 100, triangles: 500 };
  const pauses: unknown[] = [];
  for (let i = 0; i <= 50; i++) {
    if (i) t.mock.timers.tick(20);
    const sample = stats.sample(i * 20, counts);
    if (i === 50) assert.equal(sample?.fps, 50);
    stats.scheduleIdle(counts, sample => pauses.push(sample));
  }
  t.mock.timers.tick(999);
  assert.deepEqual(pauses, []);
  t.mock.timers.tick(1);
  assert.deepEqual(pauses, [{ fps: 0, ...counts }]);
  assert.deepEqual(stats.sample(10000, counts), { fps: null, ...counts });
});

test('продолжение отрисовки и смена карты отменяют отложенное сообщение о паузе', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stats = new RenderStatistics();
  const counts = { calls: 100, triangles: 500 };
  const stale = () => assert.fail('устаревшее сообщение о паузе');
  stats.sample(0, counts);
  stats.scheduleIdle(counts, stale);
  t.mock.timers.tick(500);
  stats.sample(500, counts);
  t.mock.timers.tick(500);
  assert.equal(stats.sample(1000, counts)?.fps, 2);
  stats.scheduleIdle(counts, stale);
  stats.reset();
  t.mock.timers.tick(1500);
  assert.deepEqual(stats.sample(2500, counts), { fps: null, ...counts });
});
