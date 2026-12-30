import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canAfford, createState, gain, getLevel, getRes, spend } from '../src/core/state.ts';
import { SAVE_VERSION } from '../src/core/version.ts';

test('новое состояние', () => {
  const s = createState(1_000);
  assert.equal(s.version, SAVE_VERSION);
  assert.equal(s.tiers, 1);
  assert.ok(getRes(s, 'zhiva').isZero());
  assert.equal(getLevel(s, 'heart'), 0);
});

test('начисление учитывает цикл и всё время', () => {
  const s = createState(0);
  gain(s, 'zhiva', 150);
  gain(s, 'zhiva', 50);
  assert.ok(getRes(s, 'zhiva').eq(200));
  assert.ok(s.earnedRun['zhiva']!.eq(200));
  assert.ok(s.earnedTotal['zhiva']!.eq(200));
  assert.throws(() => gain(s, 'zhiva', -1));
});

test('покупка в нескольких ресурсах — всё или ничего', () => {
  const s = createState(0);
  gain(s, 'zhiva', 100);
  gain(s, 'skazy', 3);
  assert.ok(!canAfford(s, { zhiva: 50, skazy: 5 }));
  assert.ok(!spend(s, { zhiva: 50, skazy: 5 }));
  assert.ok(getRes(s, 'zhiva').eq(100), 'при неудаче ничего не списано');
  assert.ok(spend(s, { zhiva: 60, skazy: 3 }));
  assert.ok(getRes(s, 'zhiva').eq(40));
  assert.ok(getRes(s, 'skazy').isZero());
  assert.ok(s.earnedRun['zhiva']!.eq(100), 'траты не уменьшают заработанное');
});
