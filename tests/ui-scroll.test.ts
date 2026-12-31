import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScrollModel, rubberBand, rubberBandInverse } from '../src/ui/model/scroll.ts';

/** Прогнать модель до остановки кадрами по 1/60 с; вернуть число кадров. */
function settle(s: ScrollModel, maxFrames = 600): number {
  let n = 0;
  while (s.moving && n < maxFrames) {
    s.step(1 / 60);
    n++;
  }
  return n;
}

/** Палец ведёт от a до b за ms миллисекунд кадрами по 16 мс и отпускает. */
function swipe(s: ScrollModel, a: number, b: number, ms: number, t0 = 0): number {
  s.beginDrag(a, t0);
  const steps = Math.max(1, Math.round(ms / 16));
  for (let i = 1; i <= steps; i++) s.drag(a + ((b - a) * i) / steps, t0 + (ms * i) / steps);
  s.endDrag(t0 + ms);
  return t0 + ms;
}

test('резинка: обратная функция и предел смещения', () => {
  for (const x of [0, 10, 100, 1000, 10000]) {
    const y = rubberBand(x, 800, 0.55);
    assert.ok(y < 800 && y <= x + 1e-9);
    assert.ok(Math.abs(rubberBandInverse(y, 800, 0.55) - x) < 1e-6 * Math.max(1, x));
  }
});

test('перетаскивание внутри границ идёт за пальцем один к одному', () => {
  const s = new ScrollModel();
  s.setSize(600, 2000);
  s.beginDrag(500, 0);
  s.drag(300, 100);
  assert.equal(s.pos, 200);
  assert.equal(s.phase, 'drag');
});

test('за краем — сопротивление, после отпускания — возврат к краю без колебаний', () => {
  const s = new ScrollModel();
  s.setSize(600, 2000);
  s.beginDrag(100, 0);
  s.drag(400, 500); // тянем вниз на 300 — список уходит за начало
  assert.ok(s.pos < 0 && s.pos > -300, `pos ${s.pos}`);
  s.endDrag(700); // палец стоял — без броска
  assert.equal(s.phase, 'spring');
  let min = s.pos;
  let overshoot = 0;
  for (let i = 0; i < 240 && s.moving; i++) {
    s.step(1 / 60);
    min = Math.min(min, s.pos);
    overshoot = Math.max(overshoot, s.pos);
  }
  assert.equal(s.phase, 'idle');
  assert.equal(s.pos, 0);
  assert.ok(overshoot < 0.5, `перелёт через край ${overshoot}`);
});

test('бросок: инерция затухает, путь растёт со скоростью', () => {
  const travel = (ms: number): number => {
    const s = new ScrollModel();
    s.setSize(600, 100000);
    swipe(s, 800, 600, ms); // 200 единиц за ms
    assert.equal(s.phase, 'fling');
    const frames = settle(s);
    assert.ok(frames < 600, 'инерция должна остановиться');
    return s.pos;
  };
  const slow = travel(200);
  const fast = travel(50);
  assert.ok(fast > slow * 2, `быстрый ${fast}, медленный ${slow}`);
  // Путь по инерции ≈ v / decay: 200 ед за 0,05 с = 4000 ед/с → ~1250 + 200 под пальцем.
  assert.ok(fast > 1000 && fast < 1800, `fast ${fast}`);
});

test('палец остановился перед отпусканием — инерции нет', () => {
  const s = new ScrollModel();
  s.setSize(600, 5000);
  s.beginDrag(800, 0);
  s.drag(600, 50);
  s.endDrag(300);
  assert.equal(s.phase, 'idle');
  assert.equal(s.pos, 200);
});

test('бросок за конец списка: улетает не дальше предела и возвращается к max', () => {
  const s = new ScrollModel();
  s.setSize(600, 1600);
  swipe(s, 900, 100, 40); // очень быстро
  let maxPos = s.pos;
  for (let i = 0; i < 600 && s.moving; i++) {
    s.step(1 / 60);
    maxPos = Math.max(maxPos, s.pos);
  }
  assert.equal(s.pos, s.max);
  assert.ok(maxPos <= s.max + 600 * 0.25 + 1e-9, `перелёт ${maxPos - s.max}`);
  assert.ok(maxPos > s.max, 'у края должен быть заметный отскок');
});

test('касание ловит летящий список', () => {
  const s = new ScrollModel();
  s.setSize(600, 100000);
  swipe(s, 800, 600, 50);
  s.step(0.1);
  const p = s.pos;
  s.beginDrag(500, 1000);
  assert.equal(s.velocity, 0);
  s.endDrag(1200);
  assert.equal(s.phase, 'idle');
  assert.equal(s.pos, p);
});

test('колесо и scrollTo: плавно к цели в границах; ensureVisible — минимальный сдвиг', () => {
  const s = new ScrollModel();
  s.setSize(500, 1500);
  s.wheel(300);
  s.wheel(300); // второй щелчок прибавляется к цели, а не к текущей позиции
  settle(s);
  assert.equal(s.pos, 600);
  s.wheel(5000);
  settle(s);
  assert.equal(s.pos, 1000);
  s.scrollTo(-50, false);
  assert.equal(s.pos, 0);
  s.ensureVisible(700, 800, 10);
  settle(s);
  assert.equal(s.pos, 310);
  s.ensureVisible(400, 450, 10); // уже видно — не двигаемся
  assert.equal(s.phase, 'idle');
  assert.equal(s.pos, 310);
});

test('короткое содержимое не прокручивается; смена размеров держит позицию в границах', () => {
  const s = new ScrollModel();
  s.setSize(600, 400);
  assert.equal(s.scrollable, false);
  s.wheel(100);
  assert.equal(s.pos, 0);
  s.setSize(600, 2000);
  s.scrollTo(1400, false);
  s.setSize(600, 1000);
  assert.equal(s.pos, 400);
  const th = s.thumb();
  assert.equal(th.offset, 1);
  assert.ok(Math.abs(th.size - 0.6) < 1e-9);
});

test('длинный кадр не ломает пружину', () => {
  const s = new ScrollModel();
  s.setSize(600, 2000);
  s.beginDrag(0, 0);
  s.drag(500, 100);
  s.endDrag(500);
  s.step(5); // вкладку свернули на 5 секунд
  for (let i = 0; i < 300 && s.moving; i++) s.step(1 / 60);
  assert.ok(Number.isFinite(s.pos));
  assert.equal(s.pos, 0);
});
