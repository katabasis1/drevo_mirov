import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FX_BUDGET, RateLimiter, Vibration, coinCount, defaultJuiceSettings, particleCount } from '../src/fx/model/settings.ts';

test('по умолчанию всё включено; «меньше движения» выключает тряску и вспышки', () => {
  assert.deepEqual(defaultJuiceSettings(), { shake: true, vibration: true, flash: true, quality: 'high' });
  const calm = defaultJuiceSettings(true);
  assert.equal(calm.shake, false);
  assert.equal(calm.flash, false);
});

test('бюджет: качество «выключено» — без частиц, но одна монета всё равно летит', () => {
  assert.equal(particleCount('off', 12), 0);
  assert.equal(particleCount('medium', 12), 6);
  assert.equal(particleCount('high', 12), 12);
  assert.equal(coinCount('off', 20), 1);
  assert.equal(coinCount('high', 20), FX_BUDGET.high.coins);
  assert.equal(coinCount('high', 0), 1);
});

test('ограничитель частоты: не больше N за окно', () => {
  const r = new RateLimiter(3, 1000);
  assert.ok(r.take(0) && r.take(10) && r.take(20));
  assert.equal(r.take(30), false);
  assert.ok(r.take(1001));
});

test('вибрация: выключается, касания ограничены, важное проходит', () => {
  const sent: number[][] = [];
  const v = new Vibration((p) => {
    sent.push([...p]);
    return true;
  });
  for (let i = 0; i < 20; i++) v.play('tap', i * 10);
  assert.equal(sent.length, 8);
  assert.ok(v.play('tier', 200));
  v.enabled = false;
  assert.equal(v.play('buy', 300), false);
  assert.equal(new Vibration(null).play('tap', 0), false);
});
