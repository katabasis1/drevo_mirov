import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GestureTracker } from '../src/ui/model/gesture.ts';

test('касание: нажали и отпустили на месте', () => {
  const g = new GestureTracker();
  g.down(100, 100, 0);
  assert.equal(g.move(105, 103, 50), 'none');
  assert.equal(g.up(105, 103, 120), 'tap');
  assert.equal(g.phase, 'idle');
});

test('сдвиг дальше порога — перетаскивание, касания нет', () => {
  const g = new GestureTracker({ slop: 14 });
  g.down(100, 100, 0);
  assert.equal(g.move(100, 120, 30), 'drag-start');
  assert.equal(g.move(100, 160, 40), 'drag');
  assert.equal(g.up(100, 100, 80), 'drag-end'); // вернули палец на место — всё равно не касание
});

test('долгое нажатие приходит из update и не даёт касания при отпускании', () => {
  const g = new GestureTracker({ longPressMs: 450 });
  g.down(0, 0, 1000);
  assert.equal(g.update(1300), 'none');
  assert.equal(g.update(1460), 'long-press');
  assert.equal(g.update(1500), 'none'); // один раз
  assert.equal(g.move(50, 50, 1600), 'none'); // после долгого нажатия палец можно вести
  assert.equal(g.up(50, 50, 1700), 'hold-end');
});

test('долгое нажатие без кадров (вкладка тормозила) — по времени отпускания', () => {
  const g = new GestureTracker({ longPressMs: 450 });
  g.down(0, 0, 0);
  assert.equal(g.up(0, 0, 900), 'hold-end');
});

test('ось y: горизонтальный сдвиг не отменяет касание в списке', () => {
  const g = new GestureTracker({ axis: 'y', slop: 14 });
  g.down(0, 0, 0);
  assert.equal(g.move(40, 5, 20), 'none');
  assert.equal(g.up(40, 5, 60), 'tap');
  g.down(0, 0, 100);
  assert.equal(g.move(0, 20, 120), 'drag-start');
});

test('отмена: окно открылось поверх — ни касания, ни перетаскивания', () => {
  const g = new GestureTracker();
  g.down(0, 0, 0);
  assert.equal(g.cancel(), 'cancel');
  assert.equal(g.up(0, 0, 10), 'none');
  assert.equal(g.cancel(), 'none');
});
