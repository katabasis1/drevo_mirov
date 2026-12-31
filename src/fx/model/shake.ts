/**
 * Тряска камеры (S3.2) по модели «травмы»: каждый удар добавляет травму (0…1), она убывает
 * с постоянной скоростью, а смещение пропорционально квадрату травмы. Поэтому слабые удары
 * почти не трясут, сильные — заметно, а серия ударов не раскачивает экран без предела.
 *
 * Смещение — гладкий детерминированный шум, а не случайные скачки каждый кадр: экран
 * дрожит, но не «рябит». Чистая модель без Phaser; время в секундах снаружи.
 */

export interface ShakeConfig {
  /** Наибольшее смещение, логические единицы. */
  readonly maxOffset: number;
  /** Наибольший поворот, радианы (0 — без поворота). */
  readonly maxAngle: number;
  /** Убывание травмы в секунду. */
  readonly decay: number;
  /** Частота шума, колебаний в секунду. */
  readonly frequency: number;
}

export const SHAKE_DEFAULTS: ShakeConfig = { maxOffset: 18, maxAngle: 0, decay: 1.6, frequency: 22 };

/** Сила удара по смыслу: касание почти не трясёт, удар по пелене — заметно. */
export const TRAUMA = { light: 0.25, medium: 0.45, heavy: 0.7 } as const;

export interface ShakeOffset {
  x: number;
  y: number;
  angle: number;
}

/** Гладкий шум на отрезке [-1, 1]: значения в целых точках из хеша, между ними — сглаженная интерполяция. */
export function noise1(seed: number, t: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash(seed, i), hash(seed, i + 1), u);
}

function hash(seed: number, i: number): number {
  let h = Math.imul(i ^ Math.imul(seed, 0x9e3779b1), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class Shake {
  readonly cfg: ShakeConfig;
  private trauma = 0;
  private time = 0;
  enabled = true;

  constructor(cfg: Partial<ShakeConfig> = {}) {
    this.cfg = { ...SHAKE_DEFAULTS, ...cfg };
  }

  get level(): number {
    return this.trauma;
  }

  /** Добавить травму. Выключенная тряска удары не копит. */
  add(amount: number): this {
    if (this.enabled) this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
    return this;
  }

  stop(): this {
    this.trauma = 0;
    return this;
  }

  /** Продвинуть на dt секунд и вернуть смещение для этого кадра. */
  step(dt: number): ShakeOffset {
    const d = Math.max(0, dt);
    this.time += d;
    this.trauma = Math.max(0, this.trauma - this.cfg.decay * d);
    return this.offset();
  }

  offset(): ShakeOffset {
    if (!this.enabled || this.trauma <= 0) return { x: 0, y: 0, angle: 0 };
    const k = this.trauma * this.trauma;
    const t = this.time * this.cfg.frequency;
    return {
      x: this.cfg.maxOffset * k * noise1(1, t),
      y: this.cfg.maxOffset * k * noise1(2, t),
      angle: this.cfg.maxAngle * k * noise1(3, t),
    };
  }
}
