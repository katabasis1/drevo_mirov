import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Num } from '../src/core/num.ts';
import { FLOAT, bezier, flightTotalMs, floatFrame, floatJitter, floatStartY, planFlight, splitReward } from '../src/fx/model/flight.ts';
import { Pool } from '../src/fx/model/pool.ts';

test('кривая Безье начинается и заканчивается в своих точках', () => {
  const a = { x: 0, y: 0 };
  const c = { x: 50, y: -80 };
  const b = { x: 100, y: 0 };
  assert.deepEqual(bezier(a, c, b, 0), a);
  assert.deepEqual(bezier(a, c, b, 1), b);
  assert.ok(bezier(a, c, b, 0.5).y < 0);
});

test('полёт монет: все летят в цель, старт рядом с источником, задержки растут', () => {
  const from = { x: 360, y: 1100 };
  const to = { x: 120, y: 60 };
  const plans = planFlight(from, to, 8, 42);
  assert.equal(plans.length, 8);
  for (const p of plans) {
    assert.deepEqual(p.to, to);
    assert.ok(Math.hypot(p.from.x - from.x, p.from.y - from.y) <= 36 + 1e-9);
    assert.ok(p.duration >= 300 && p.duration <= 1200, `длительность ${p.duration}`);
  }
  for (let i = 1; i < plans.length; i++) assert.ok(plans[i]!.delay >= plans[i - 1]!.delay);
  assert.ok(flightTotalMs(plans) < 1600);
});

test('полёт монет детерминирован по сиду, дуги в разные стороны', () => {
  const a = planFlight({ x: 0, y: 500 }, { x: 0, y: 0 }, 4, 7);
  assert.deepEqual(a, planFlight({ x: 0, y: 500 }, { x: 0, y: 0 }, 4, 7));
  const sides = a.map((p) => Math.sign(p.ctrl.x - (p.from.x + p.to.x) / 2));
  assert.ok(sides.includes(1) && sides.includes(-1));
});

test('награда делится на части, сумма сходится точно', () => {
  const parts = splitReward(1000, 3);
  assert.equal(parts.length, 3);
  assert.equal(parts.reduce((s, p) => s.add(p), Num.ZERO).toNumber(), 1000);
  assert.deepEqual(parts.map((p) => p.toNumber()), [333, 333, 334]);
  const big = Num.parse('1.5e40');
  const bp = splitReward(big, 7);
  assert.ok(bp.reduce((s, p) => s.add(p), Num.ZERO).div(big).sub(1).abs().lt(1e-9));
  assert.equal(splitReward(5, 0).length, 1);
});

test('всплывающее число: поднимается, вспыхивает размером и гаснет', () => {
  const a = floatFrame(0);
  const m = floatFrame(0.12);
  const e = floatFrame(1);
  assert.equal(a.dy, 0);
  assert.ok(m.scale > 1.1);
  assert.equal(e.dy, -FLOAT.rise);
  assert.equal(e.alpha, 0);
  assert.equal(floatFrame(0.5).alpha, 1);
  assert.equal(floatJitter(0), 0);
  assert.notEqual(floatJitter(1), floatJitter(2));
});

test('пул: переиспользует свободные и не растёт сверх предела', () => {
  let made = 0;
  const resets: number[] = [];
  const pool = new Pool(() => ({ id: made++ }), 3, (o) => resets.push(o.id));
  const a = pool.acquire();
  const b = pool.acquire();
  pool.release(a);
  assert.equal(pool.acquire(), a, 'свободный берётся снова');
  pool.acquire();
  const stolen = pool.acquire();
  assert.equal(pool.size, 3);
  // Порядок выдачи: b, a (повторно), c — самый старый занятый теперь b.
  assert.equal(stolen, b, 'при нехватке берётся самый старый');
  assert.ok(resets.includes(b.id));
  pool.release(a);
  pool.release(a);
  assert.equal(pool.active, 2);
});

test('всплывающее число у верхнего края стартует ниже, чтобы не уйти за экран', () => {
  // Обычная точка в середине экрана не двигается.
  assert.equal(floatStartY(400, 90, 50, 0), 400);
  // У счётчика наверху: к концу подъёма верх текста ровно на краю безопасной зоны.
  const y = floatStartY(30, 90, 50, 24);
  assert.equal(y, 164);
  assert.ok(y - 90 - 50 >= 24);
});
