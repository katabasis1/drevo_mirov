/**
 * Формулы стоимости. Цена уровня k (с нуля): base · growth^k.
 * Цена покупки count уровней начиная с owned — сумма геометрической прогрессии.
 */
import { Num, type NumLike } from './num.ts';

export interface CostCurve {
  /** Цена первого уровня. */
  base: NumLike;
  /** Во сколько раз дорожает каждый следующий уровень (≥ 1). */
  growth: number;
}

/** Режим кнопки покупки: ×1, ×10 или «Макс.». */
export type BuyMode = 1 | 10 | 'max';

export interface BuyQuote {
  /** Сколько уровней покупаем (для «Макс.» без денег — 1, чтобы показать цену). */
  count: number;
  cost: Num;
  affordable: boolean;
}

/** Предел одной покупки «Макс.»: защита от бесконечных циклов при огромном бюджете. */
export const MAX_BULK = 100_000;

export function costAt(curve: CostCurve, level: number): Num {
  return Num.from(curve.base).mul(Num.from(curve.growth).pow(level));
}

export function costOfBulk(curve: CostCurve, owned: number, count: number): Num {
  if (count <= 0) return Num.ZERO;
  const first = costAt(curve, owned);
  if (curve.growth === 1) return first.mul(count);
  // first · (r^count − 1) / (r − 1)
  const rPow = Num.from(curve.growth).pow(count);
  return first.mul(rPow.sub(1)).div(curve.growth - 1);
}

/** Наибольшее число уровней, которое можно купить на budget (0, если не хватает даже на один). */
export function maxAffordable(curve: CostCurve, owned: number, budget: NumLike): number {
  const money = Num.from(budget);
  const first = costAt(curve, owned);
  if (money.lt(first)) return 0;
  let n: number;
  if (curve.growth === 1) {
    n = Math.floor(money.div(first).toNumber());
  } else {
    const x = money.mul(curve.growth - 1).div(first).add(1);
    n = Math.floor(x.log10() / Math.log10(curve.growth));
  }
  n = Math.min(Math.max(n, 1), MAX_BULK);
  // Поправка на погрешность логарифма: не больше пары шагов в каждую сторону.
  while (n > 1 && costOfBulk(curve, owned, n).gt(money)) n--;
  while (n < MAX_BULK && costOfBulk(curve, owned, n + 1).lte(money)) n++;
  return n;
}

export function quoteBuy(curve: CostCurve, owned: number, budget: NumLike, mode: BuyMode): BuyQuote {
  const money = Num.from(budget);
  if (mode === 'max') {
    const n = maxAffordable(curve, owned, money);
    const count = Math.max(n, 1);
    return { count, cost: costOfBulk(curve, owned, count), affordable: n > 0 };
  }
  const cost = costOfBulk(curve, owned, mode);
  return { count: mode, cost, affordable: money.gte(cost) };
}
