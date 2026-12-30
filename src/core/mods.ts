/**
 * Сбор эффектов в модификаторы. Итог любой цели: (база + Σadd) · (1 + Σpct) · Πmul.
 * Множители копятся обычным произведением, пока оно умещается в number (так ×5 остаётся ровно 5),
 * и параллельно суммой log10 — на случай, когда ×2 в тысячной степени переполнит number.
 *
 * Источники: улучшения и исследования (по уровню), отметки генераторов, активные обереги,
 * работы домовят. Сила работы (`job:<id>`) считается до эффектов самих работ — без циклов.
 */
import { CONTENT, type Effect, type Target } from '../content/index.ts';
import { Num } from './num.ts';
import { getLevel, type GameState } from './state.ts';

interface Acc {
  add: number;
  pct: number;
  prod: number;
  log: number;
}

const SAFE = 1e300;

function mulOf(a: Acc): Num {
  return Number.isFinite(a.prod) && a.prod < SAFE && a.prod > 1 / SAFE ? Num.from(a.prod) : Num.fromLog10(a.log);
}

export class Mods {
  private readonly map = new Map<string, Acc>();

  private acc(target: string): Acc {
    let a = this.map.get(target);
    if (!a) {
      a = { add: 0, pct: 0, prod: 1, log: 0 };
      this.map.set(target, a);
    }
    return a;
  }

  /** Добавить эффект `times` раз: add и pct умножаются, mul возводится в степень. */
  apply(e: Effect, times = 1): void {
    if (!(times > 0)) return;
    const a = this.acc(e.target);
    if (e.op === 'add') a.add += e.value * times;
    else if (e.op === 'pct') a.pct += e.value * times;
    else {
      a.prod *= e.value ** times;
      a.log += Math.log10(e.value) * times;
    }
  }

  /** Итог для небольших величин (часы, грядки, доли): обычное число. */
  value(target: Target, base: number): number {
    const a = this.map.get(target);
    if (!a) return base;
    return (base + a.add) * (1 + a.pct) * mulOf(a).toNumber();
  }

  /** Множитель без базы и add: (1 + Σpct) · Πmul — для производства в больших числах. */
  factor(target: Target): Num {
    const a = this.map.get(target);
    if (!a) return Num.ONE;
    return mulOf(a).mul(1 + a.pct);
  }

  /** Сумма add по цели (например, доля Живы/с в касании). */
  added(target: Target): number {
    return this.map.get(target)?.add ?? 0;
  }
}

/** Оберег действует, если время окончания ещё не наступило. */
export function charmActive(state: GameState, id: string, now: number): boolean {
  return (state.charms[id] ?? 0) > now;
}

/** Сила работы домовят: 1 без улучшений. */
export function jobStrength(mods: Mods, jobId: string): number {
  return mods.value(`job:${jobId}`, 1);
}

/** Все модификаторы для состояния на момент now (обереги зависят от времени). */
export function collectMods(state: GameState, now: number): Mods {
  const mods = new Mods();
  for (const u of CONTENT.upgrades) {
    const lvl = getLevel(state, u.id);
    if (lvl > 0) for (const e of u.effects) mods.apply(e, lvl);
  }
  for (const u of CONTENT.research) {
    const lvl = getLevel(state, u.id);
    if (lvl > 0) for (const e of u.effects) mods.apply(e, lvl);
  }
  for (const c of CONTENT.charms) {
    if (charmActive(state, c.id, now)) for (const e of c.effects) mods.apply(e);
  }
  // Работы — последними: их сила зависит от собранного выше.
  for (const j of CONTENT.jobs) {
    const n = state.assign[j.id] ?? 0;
    if (n <= 0 || !j.effects) continue;
    const k = n * jobStrength(mods, j.id);
    for (const e of j.effects) mods.apply(e, k);
  }
  return mods;
}
