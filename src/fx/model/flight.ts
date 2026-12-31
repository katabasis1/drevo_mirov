/**
 * Полёт монет к счётчику (S3.2) и всплывающие числа — расчёт траекторий без Phaser.
 *
 * Монеты летят по квадратичной кривой Безье с вершиной в сторону от прямой, с разбросом
 * старта и небольшими задержками «веером». Сумма награды делится между монетами так, чтобы
 * счётчик рос по мере прилёта и в конце сошёлся ровно к сумме (Num, большие числа).
 */
import { Num, type NumLike } from '../../core/num.ts';

export interface Pt {
  x: number;
  y: number;
}

export interface CoinPlan {
  /** Задержка старта, мс. */
  delay: number;
  /** Время полёта, мс. */
  duration: number;
  from: Pt;
  ctrl: Pt;
  to: Pt;
}

export interface FlightConfig {
  /** Разброс точки старта, логические единицы. */
  spread: number;
  /** Задержка между монетами, мс. */
  stagger: number;
  /** Время полёта, мс: минимум и прибавка на каждые 1000 единиц пути. */
  baseMs: number;
  perKiloMs: number;
  /** Насколько дуга уходит вбок, доля длины пути. */
  arc: number;
}

export const FLIGHT_DEFAULTS: FlightConfig = { spread: 36, stagger: 45, baseMs: 420, perKiloMs: 260, arc: 0.28 };

/** Детерминированный генератор случайных чисел (mulberry32): одинаковый сид — одинаковый полёт. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function bezier(p0: Pt, p1: Pt, p2: Pt, t: number): Pt {
  const u = 1 - t;
  return { x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x, y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y };
}

/** Разгон к цели: монета стартует мягко и «втягивается» в счётчик. */
export function easeInCubicOut(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

export function planFlight(from: Pt, to: Pt, count: number, seed = 1, cfg: Partial<FlightConfig> = {}): CoinPlan[] {
  const c = { ...FLIGHT_DEFAULTS, ...cfg };
  const r = rng(seed);
  const n = Math.max(0, Math.floor(count));
  const plans: CoinPlan[] = [];
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const rad = c.spread * Math.sqrt(r());
    const start = { x: from.x + Math.cos(a) * rad, y: from.y + Math.sin(a) * rad };
    const dx = to.x - start.x;
    const dy = to.y - start.y;
    const len = Math.hypot(dx, dy) || 1;
    // Вершина дуги — от середины пути вбок (перпендикуляр), сторона чередуется.
    const side = (i % 2 === 0 ? 1 : -1) * (0.6 + 0.4 * r());
    const bend = len * c.arc * side;
    const ctrl = { x: start.x + dx * 0.5 + (-dy / len) * bend, y: start.y + dy * 0.5 + (dx / len) * bend };
    const duration = Math.round((c.baseMs + (len / 1000) * c.perKiloMs) * (0.9 + 0.2 * r()));
    plans.push({ delay: Math.round(i * c.stagger * (0.8 + 0.4 * r())), duration, from: start, ctrl, to: { ...to } });
  }
  return plans;
}

/** Время, когда прилетит последняя монета, мс. */
export function flightTotalMs(plans: readonly CoinPlan[]): number {
  return plans.reduce((m, p) => Math.max(m, p.delay + p.duration), 0);
}

/** Разделить сумму на count частей: равные доли, остаток — последней, сумма частей равна total. */
export function splitReward(total: NumLike, count: number): Num[] {
  const n = Math.max(1, Math.floor(count));
  const t = Num.from(total);
  if (n === 1) return [t];
  // Пока сумма точно представима обычным числом — делим целочисленно, без ошибки округления.
  if (t.abs().lt(Number.MAX_SAFE_INTEGER)) {
    const v = Math.floor(t.toNumber());
    const q = Math.floor(v / n);
    return [...Array.from({ length: n - 1 }, () => Num.from(q)), Num.from(v - q * (n - 1))];
  }
  const share = t.div(n).floor();
  const parts: Num[] = [];
  for (let i = 0; i < n - 1; i++) parts.push(share);
  parts.push(t.sub(share.mul(n - 1)));
  return parts;
}

/** Всплывающее число: подъём, проявление и угасание по нормированному времени 0…1. */
export interface FloatFrame {
  dy: number;
  alpha: number;
  scale: number;
}

export const FLOAT = { rise: 90, ms: 900 } as const;

export function floatFrame(t: number, rise: number = FLOAT.rise): FloatFrame {
  const c = Math.min(1, Math.max(0, t));
  const dy = rise * (Math.pow(1 - c, 3) - 1);
  // Короткий «выстрел» в начале: 0,6 → 1,15 → 1.
  const scale = c < 0.12 ? 0.6 + (1.15 - 0.6) * (c / 0.12) : c < 0.25 ? 1.15 - 0.15 * ((c - 0.12) / 0.13) : 1;
  const alpha = c < 0.6 ? 1 : 1 - (c - 0.6) / 0.4;
  return { dy, alpha: Math.max(0, alpha), scale };
}

/**
 * Где начать число, чтобы оно не улетело за верх экрана: к концу подъёма его верх (низ текста
 * минус высота) должен остаться ниже top. Число у самого счётчика наверху стартует ниже точки.
 */
export function floatStartY(y: number, rise: number, height: number, top: number): number {
  return Math.max(y, top + rise + height);
}

/** Сдвиг вбок для n-го числа подряд, чтобы частые числа в одной точке не слипались. */
export function floatJitter(n: number, width = 44): number {
  const seq = [0, 1, -1, 0.5, -0.5, 0.8, -0.8];
  return (seq[n % seq.length] ?? 0) * width;
}
