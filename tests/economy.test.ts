import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_BULK, costAt, costOfBulk, maxAffordable, quoteBuy, type CostCurve } from '../src/core/economy.ts';
import { num } from '../src/core/num.ts';

const curve: CostCurve = { base: 10, growth: 1.15 };

function bruteSum(c: CostCurve, owned: number, count: number): number {
  let s = 0;
  for (let k = owned; k < owned + count; k++) s += Number(c.base) * c.growth ** k;
  return s;
}

function near(a: number, b: number, rel = 1e-9): void {
  assert.ok(Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b)), `${a} ≉ ${b}`);
}

test('цена уровня и сумма прогрессии совпадают с перебором', () => {
  near(costAt(curve, 0).toNumber(), 10);
  near(costAt(curve, 3).toNumber(), 10 * 1.15 ** 3);
  for (const [owned, count] of [[0, 1], [0, 10], [7, 25], [100, 3]] as const) {
    near(costOfBulk(curve, owned, count).toNumber(), bruteSum(curve, owned, count));
  }
  assert.ok(costOfBulk(curve, 5, 0).isZero());
  near(costOfBulk({ base: 3, growth: 1 }, 9, 4).toNumber(), 12);
});

test('«Макс.» — ровно столько, сколько по карману', () => {
  for (const budget of [9, 10, 21.5, 100, 12345, 1e9]) {
    for (const owned of [0, 4, 50]) {
      const n = maxAffordable(curve, owned, budget);
      if (n > 0) assert.ok(costOfBulk(curve, owned, n).lte(budget), `n=${n} дороже бюджета`);
      assert.ok(costOfBulk(curve, owned, n + 1).gt(budget), `n+1=${n + 1} тоже по карману`);
    }
  }
  assert.equal(maxAffordable(curve, 0, 9.99), 0);
  assert.equal(maxAffordable({ base: 2, growth: 1 }, 0, 11), 5);
});

test('огромный бюджет не зависает и упирается в предел', () => {
  const n = maxAffordable({ base: 1, growth: 1.0001 }, 0, num('1e300'));
  assert.equal(n, MAX_BULK);
  const big = maxAffordable(curve, 0, num('1e3000'));
  near(big, Math.floor((3000 + Math.log10(0.15 / 10)) / Math.log10(1.15)), 1e-3);
});

test('котировка покупки ×1, ×10, «Макс.»', () => {
  const q1 = quoteBuy(curve, 0, 15, 1);
  assert.equal(q1.count, 1);
  assert.ok(q1.affordable);
  const q10 = quoteBuy(curve, 0, 15, 10);
  assert.equal(q10.count, 10);
  assert.ok(!q10.affordable);
  near(q10.cost.toNumber(), bruteSum(curve, 0, 10));
  const qMaxPoor = quoteBuy(curve, 0, 5, 'max');
  assert.equal(qMaxPoor.count, 1);
  assert.ok(!qMaxPoor.affordable);
  const qMax = quoteBuy(curve, 0, 1000, 'max');
  assert.ok(qMax.affordable && qMax.count > 1 && qMax.cost.lte(1000));
});
