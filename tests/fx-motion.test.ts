import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPRING, Spring } from '../src/fx/model/spring.ts';
import { Shake, TRAUMA, noise1 } from '../src/fx/model/shake.ts';
import { HITSTOP, HitStop } from '../src/fx/model/hitstop.ts';

function run(s: Spring, seconds: number, fps: number): { max: number; end: number } {
  let max = s.value;
  const n = Math.round(seconds * fps);
  for (let i = 0; i < n; i++) max = Math.max(max, s.step(1 / fps));
  return { max, end: s.value };
}

test('пружина возвращается к цели и останавливается', () => {
  const s = new Spring(1, SPRING.pop).displace(-0.12);
  const { end } = run(s, 1.5, 60);
  assert.equal(end, 1);
  assert.ok(s.settled);
});

test('пружина с отскоком перелетает цель, а при сильном затухании — нет', () => {
  assert.ok(run(new Spring(1, SPRING.tap).displace(-0.1), 0.6, 60).max > 1.01);
  const stiff = { stiffness: 400, damping: 2 * Math.sqrt(400) * 1.05, rest: 0.0005 };
  assert.ok(run(new Spring(1, stiff).displace(-0.1), 1, 60).max <= 1 + 1e-9);
});

/** Положение пружины через 0,1 с после толчка при заданной частоте кадров. */
function springAt(fps: number): number {
  const s = new Spring(1, SPRING.pop).displace(-0.12);
  for (let i = 0; i < Math.round(0.1 * fps); i++) s.step(1 / fps);
  return s.value;
}

test('пружина почти не зависит от частоты кадров', () => {
  const slow = springAt(30);
  const fast = springAt(144);
  assert.ok(Math.abs(slow - fast) < 0.01, `${slow} vs ${fast}`);
});

test('пружина: частые толчки складываются, но не дальше предела', () => {
  const s = new Spring(1, SPRING.tap);
  for (let i = 0; i < 30; i++) s.displace(-0.09, 0.25);
  assert.ok(Math.abs(s.value - 0.75) < 1e-9, `${s.value}`);
  // Отпущенная из предела пружина перелетает цель умеренно и успокаивается.
  const { max, end } = run(s, 2, 60);
  assert.ok(max < 1.25 && end === 1, `max ${max}, end ${end}`);
  // Скорость прыжка тоже ограничена.
  const y = new Spring(0, SPRING.pop);
  for (let i = 0; i < 30; i++) y.kick(-400, 600);
  assert.equal(y.velocity, -600);
  // Без предела — как раньше: просто сумма.
  assert.ok(Math.abs(new Spring(1).displace(-0.1).displace(-0.1).value - 0.8) < 1e-9);
});

test('пружина: долгая пауза (вкладка в фоне) не раскачивает', () => {
  const s = new Spring(1, SPRING.tap).kick(5);
  const v = s.step(30);
  assert.ok(Number.isFinite(v) && Math.abs(v - 1) < 0.2);
});

test('тряска: без травмы смещения нет, травма убывает до нуля', () => {
  const sh = new Shake();
  assert.deepEqual(sh.step(0.016), { x: 0, y: 0, angle: 0 });
  sh.add(TRAUMA.heavy);
  let moved = 0;
  for (let i = 0; i < 30; i++) {
    const o = sh.step(1 / 60);
    moved = Math.max(moved, Math.hypot(o.x, o.y));
    assert.ok(Math.abs(o.x) <= sh.cfg.maxOffset && Math.abs(o.y) <= sh.cfg.maxOffset);
  }
  assert.ok(moved > 0.5, `смещение ${moved}`);
  for (let i = 0; i < 120; i++) sh.step(1 / 60);
  assert.equal(sh.level, 0);
  assert.deepEqual(sh.offset(), { x: 0, y: 0, angle: 0 });
});

test('тряска: удары складываются, но не больше 1; выключенная не копит', () => {
  const sh = new Shake().add(0.7).add(0.7);
  assert.equal(sh.level, 1);
  const off = new Shake();
  off.enabled = false;
  off.add(1);
  assert.equal(off.level, 0);
});

test('шум гладкий и в пределах [-1, 1]', () => {
  let prev = noise1(7, 0);
  for (let t = 0.01; t < 20; t += 0.01) {
    const v = noise1(7, t);
    assert.ok(v >= -1 && v <= 1);
    assert.ok(Math.abs(v - prev) < 0.1);
    prev = v;
  }
});

test('стоп-кадр: замирает на время удара и отпускает', () => {
  const h = new HitStop();
  assert.ok(h.request(HITSTOP.hit, 1000));
  assert.equal(h.scale(1000), 0);
  assert.equal(h.scale(1044), 0);
  assert.equal(h.scale(1045), 1);
});

test('стоп-кадр: перекрытие берёт больший, длина ограничена, после — пауза', () => {
  const h = new HitStop({ maxMs: 120, cooldownMs: 90 });
  h.request(40, 0);
  h.request(60, 20);
  assert.ok(h.active(79) && !h.active(80));
  assert.equal(h.request(50, 100), false, 'в паузе после стоп-кадра');
  assert.ok(h.request(500, 200));
  assert.ok(!h.active(321), 'не дольше maxMs');
});

test('замедление: множитель между 0 и 1, выключенный стоп-кадр не срабатывает', () => {
  const h = new HitStop();
  h.request(HITSTOP.slowmo, 0, 0.25);
  assert.equal(h.scale(100), 0.25);
  const off = new HitStop();
  off.enabled = false;
  assert.equal(off.request(50, 0), false);
  assert.equal(off.scale(10), 1);
});
