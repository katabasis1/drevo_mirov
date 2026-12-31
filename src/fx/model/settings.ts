/**
 * Настройки «сочности» (S3.2) и бюджет эффектов по качеству графики. Сохранение и экран
 * настроек — на S3.4; здесь только модель: что включено и сколько частиц можно.
 *
 * Чек-лист «сочности»: «Всё отключаемо: вибрация, тряска, качество эффектов».
 * Если система просит меньше движения (prefers-reduced-motion), тряска и вспышки выключены
 * по умолчанию.
 */

export type FxQuality = 'high' | 'medium' | 'off';

export interface JuiceSettings {
  shake: boolean;
  vibration: boolean;
  /** Вспышки экрана (отдельно от тряски: светочувствительным игрокам). */
  flash: boolean;
  quality: FxQuality;
}

export function defaultJuiceSettings(reducedMotion = false): JuiceSettings {
  return { shake: !reducedMotion, vibration: true, flash: !reducedMotion, quality: 'high' };
}

export interface FxBudget {
  /** Множитель числа частиц в вспышках искр. */
  particles: number;
  /** Сколько монет летит к счётчику (наибольшее). */
  coins: number;
  /** Шлейф у монет. */
  trails: boolean;
  /** Одновременно живых всплывающих чисел. */
  floats: number;
}

export const FX_BUDGET: Readonly<Record<FxQuality, FxBudget>> = {
  high: { particles: 1, coins: 10, trails: true, floats: 24 },
  medium: { particles: 0.5, coins: 6, trails: false, floats: 14 },
  // «Выключено» — без частиц и шлейфов, но награда всё равно видна: одна монета и числа.
  off: { particles: 0, coins: 1, trails: false, floats: 8 },
};

/** Сколько монет показать для награды: больше награда — больше монет, но не больше бюджета. */
export function coinCount(quality: FxQuality, requested: number): number {
  return Math.max(1, Math.min(FX_BUDGET[quality].coins, Math.floor(requested)));
}

/** Сколько частиц в вспышке с учётом качества (0 — не показывать). */
export function particleCount(quality: FxQuality, base: number): number {
  return Math.round(base * FX_BUDGET[quality].particles);
}

/**
 * Ограничитель частоты: не больше max событий за окно windowMs.
 * Вибрация (не жужжать на каждое касание) и вспышки (не мигать чаще 3 раз в секунду —
 * правило для светочувствительных игроков).
 */
export class RateLimiter {
  private times: number[] = [];

  readonly max: number;
  readonly windowMs: number;

  constructor(max: number, windowMs: number) {
    this.max = max;
    this.windowMs = windowMs;
  }

  /** Можно ли сейчас, и если да — засчитать событие. */
  take(now: number): boolean {
    this.times = this.times.filter((t) => now - t < this.windowMs);
    if (this.times.length >= this.max) return false;
    this.times.push(now);
    return true;
  }
}

/** Узоры вибрации, мс (Android; на iOS в браузере вибрации нет). */
export const VIBRATION = {
  tap: [8],
  buy: [14],
  deny: [10, 40, 10],
  hit: [22],
  tier: [30, 60, 45],
} as const satisfies Record<string, readonly number[]>;

export type VibrationKind = keyof typeof VIBRATION;

export class Vibration {
  /** Касания частые: не чаще 8 раз в секунду, остальное молча пропускаем. */
  private limiter = new RateLimiter(8, 1000);
  enabled = true;

  private readonly device: ((pattern: readonly number[]) => boolean) | null;

  constructor(device: ((pattern: readonly number[]) => boolean) | null) {
    this.device = device;
  }

  get supported(): boolean {
    return this.device !== null;
  }

  /** Возвращает true, если вибрация отправлена устройству. */
  play(kind: VibrationKind, now: number): boolean {
    if (!this.enabled || !this.device) return false;
    // Важные события (ярус, отказ) не съедаются ограничителем касаний.
    if (kind === 'tap' && !this.limiter.take(now)) return false;
    return this.device(VIBRATION[kind]);
  }
}
