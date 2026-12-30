import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FixedStep } from '../src/core/tick.ts';

test('шаги не зависят от частоты кадров', () => {
  for (const fps of [30, 60, 144]) {
    const fs = new FixedStep(0.1, 5);
    let steps = 0;
    for (let i = 0; i < fps * 10; i++) steps += fs.advance(1 / fps, () => {}).steps;
    assert.ok(Math.abs(steps - 100) <= 1, `${fps} к/с → ${steps} шагов`);
  }
});

test('длинный кадр обрезается, остаток уходит в overflow', () => {
  const fs = new FixedStep(0.1, 5);
  let simulated = 0;
  const r = fs.advance(3600, (dt) => (simulated += dt));
  assert.equal(r.steps, 50);
  assert.ok(Math.abs(simulated - 5) < 1e-9);
  assert.ok(Math.abs(r.overflow - 3595) < 1e-9);
});

test('мусорный dt игнорируется, alpha в диапазоне', () => {
  const fs = new FixedStep();
  for (const dt of [Number.NaN, -1, Infinity, 0]) assert.equal(fs.advance(dt, () => {}).steps, 0);
  const r = fs.advance(0.25, () => {});
  assert.equal(r.steps, 2);
  assert.ok(r.alpha >= 0 && r.alpha < 1);
  assert.throws(() => new FixedStep(0));
});
