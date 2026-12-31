/**
 * Плавный счётчик (S3.1): число на плашке не прыгает, а докручивается до нового значения
 * (чек-лист «сочности»: «числа меняются плавно, без скачков»).
 *
 * Работает с Num: при большом разрыве (больше чем в 1000 раз) крутит в логарифмической шкале,
 * иначе — линейно. Время снаружи, без таймеров.
 */
import { Num, type NumLike } from '../../core/num.ts';

export interface CounterConfig {
  /** Длительность докрутки, мс. */
  readonly durationMs: number;
  /** Рост меньше этой доли от текущего значения показывается сразу (пассивный доход каждый кадр). */
  readonly snapRatio: number;
}

export const COUNTER_DEFAULTS: CounterConfig = { durationMs: 450, snapRatio: 0.002 };

export class CounterModel {
  readonly cfg: CounterConfig;
  private from: Num;
  private to: Num;
  private t0 = 0;
  private log = false;

  constructor(initial: NumLike = 0, cfg: Partial<CounterConfig> = {}) {
    this.cfg = { ...COUNTER_DEFAULTS, ...cfg };
    this.from = Num.from(initial);
    this.to = this.from;
  }

  get target(): Num {
    return this.to;
  }

  /** Новая цель. Возвращает true, если началась анимация (можно вспыхнуть цветом). */
  set(value: NumLike, now: number): boolean {
    const next = Num.from(value);
    if (next.eq(this.to)) return false;
    const cur = this.value(now);
    const diff = next.sub(cur).abs();
    if (cur.isZero() ? next.isZero() : diff.lte(cur.abs().mul(this.cfg.snapRatio))) {
      // Мелкий прирост (доход за кадр): без анимации, но если идёт докрутка — цель сдвигается.
      if (this.animating(now)) this.to = next;
      else this.from = this.to = next;
      return false;
    }
    this.from = cur;
    this.to = next;
    this.t0 = now;
    const a = cur.abs().max(1).log10();
    const b = next.abs().max(1).log10();
    this.log = !cur.isNegative() && !next.isNegative() && Math.abs(a - b) > 3;
    return true;
  }

  /** Сразу показать значение, без анимации. */
  jump(value: NumLike): void {
    this.from = this.to = Num.from(value);
  }

  animating(now: number): boolean {
    return !this.from.eq(this.to) && now - this.t0 < this.cfg.durationMs;
  }

  /** Что показывать сейчас. */
  value(now: number): Num {
    if (this.from.eq(this.to)) return this.to;
    const p = (now - this.t0) / this.cfg.durationMs;
    if (p >= 1) {
      this.from = this.to;
      return this.to;
    }
    const k = 1 - (1 - Math.max(0, p)) ** 3;
    if (this.log) {
      const a = this.from.max(1).log10();
      const b = this.to.max(1).log10();
      return Num.fromLog10(a + (b - a) * k);
    }
    return this.from.add(this.to.sub(this.from).mul(k));
  }
}
