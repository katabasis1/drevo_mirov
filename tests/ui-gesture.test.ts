import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EVENT_CLOCK_SLACK_MS, GestureTracker, pickEventTime } from '../src/ui/model/gesture.ts';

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

test('время жеста — из события: старое время кадра не превращает быстрое касание в долгое нажатие', () => {
  // Кадр 600 мс (слабый телефон, Computer). Нажатие в 1000 по часам события, а последний кадр
  // начался в 520: со временем кадра update(1120) насчитал бы 600 мс и «долгое нажатие».
  const stale = new GestureTracker({ longPressMs: 450 });
  stale.down(0, 0, 520);
  assert.equal(stale.update(1120), 'long-press');
  assert.equal(stale.up(0, 0, 1120), 'hold-end'); // касание потеряно

  const g = new GestureTracker({ longPressMs: 450 });
  g.down(0, 0, pickEventTime(1000, 1003));
  assert.equal(g.update(1120), 'none');
  assert.equal(g.up(0, 0, pickEventTime(1120, 1125)), 'tap');
});

test('pickEventTime: время события, если оно на часах страницы; иначе — сейчас', () => {
  assert.equal(pickEventTime(1234.5, 1300), 1234.5);
  assert.equal(pickEventTime(5000, 5000 + EVENT_CLOCK_SLACK_MS), 5000); // минута очереди — ещё те же часы
  assert.equal(pickEventTime(undefined, 900), 900);
  assert.equal(pickEventTime(0, 900), 900); // старые WebView
  assert.equal(pickEventTime(Number.NaN, 900), 900);
  assert.equal(pickEventTime(1_767_200_000_000, 900), 900); // время в эпохе Unix (старый Safari)
});
