import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CounterModel } from '../src/ui/model/counter.ts';
import { Num } from '../src/core/num.ts';

test('докрутка: монотонно от старого к новому за durationMs', () => {
  const c = new CounterModel(100, { durationMs: 400 });
  assert.equal(c.set(200, 0), true);
  let prev = 100;
  for (let t = 0; t <= 400; t += 40) {
    const v = c.value(t).toNumber();
    assert.ok(v >= prev - 1e-9 && v <= 200 + 1e-9, `t=${t} v=${v}`);
    prev = v;
  }
  assert.equal(c.value(400).toNumber(), 200);
  assert.equal(c.animating(500), false);
});

test('мелкий прирост (доход за кадр) показывается сразу', () => {
  const c = new CounterModel(1e6);
  assert.equal(c.set(1e6 + 100, 0), false);
  assert.equal(c.value(0).toNumber(), 1e6 + 100);
});

test('большой разрыв крутится в логарифмической шкале', () => {
  const c = new CounterModel(10, { durationMs: 400 });
  c.set(Num.fromLog10(30), 0);
  const mid = c.value(200).log10();
  assert.ok(mid > 5 && mid < 30, `середина ${mid}`);
  assert.ok(Math.abs(c.value(400).log10() - 30) < 1e-9);
});

test('новая цель во время докрутки стартует с текущего показанного значения', () => {
  const c = new CounterModel(0, { durationMs: 400 });
  c.set(1000, 0);
  const shown = c.value(200).toNumber();
  c.set(500, 200);
  assert.ok(Math.abs(c.value(200).toNumber() - shown) < 1e-6, 'без скачка');
  assert.equal(c.value(600).toNumber(), 500);
  c.jump(7);
  assert.equal(c.value(601).toNumber(), 7);
});
