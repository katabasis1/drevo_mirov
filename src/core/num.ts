/**
 * Большое число для idle-экономики: мантисса m ∈ [1, 10) (со знаком) и целый порядок e.
 * Значение = m · 10^e. Ноль — m = 0, e = 0. Неизменяемое: все операции возвращают новое число.
 *
 * Точность — около 15 значащих цифр, как у number. Для idle этого хватает: важны порядок
 * и первые 3–4 цифры. Диапазон порядка — до ±9·10^15, что далеко за пределами любой игры.
 */

const POW10: number[] = [];
for (let k = -323; k <= 308; k++) POW10[k + 323] = Number(`1e${k}`);

/** 10^k для целого k с точностью, лучшей, чем Math.pow. */
export function pow10(k: number): number {
  if (k < -323) return 0;
  if (k > 308) return Infinity;
  return POW10[k + 323]!;
}

/** Разница порядков, после которой меньшее слагаемое не влияет на сумму. */
const MAX_DIGITS = 17;

export type NumLike = Num | number | string;

export class Num {
  readonly m: number;
  readonly e: number;

  private constructor(m: number, e: number) {
    this.m = m;
    this.e = e;
  }

  static readonly ZERO = new Num(0, 0);
  static readonly ONE = new Num(1, 0);

  /** Нормализует пару (мантисса, порядок) так, что 1 ≤ |m| < 10. */
  static normalize(m: number, e: number): Num {
    if (m === 0 || !Number.isFinite(m)) {
      if (Number.isNaN(m)) throw new RangeError('Num: NaN');
      if (m === 0) return Num.ZERO;
      throw new RangeError('Num: бесконечная мантисса');
    }
    let shift = Math.floor(Math.log10(Math.abs(m)));
    let mm = m / pow10(shift);
    if (!Number.isFinite(mm)) {
      // Очень маленькая мантисса: делим в два шага, чтобы не уйти в бесконечность.
      mm = (m * 1e300) / pow10(shift + 300);
    }
    // Поправка на погрешность log10 у границ (9.9999… и 10.000…).
    if (Math.abs(mm) >= 10) {
      mm /= 10;
      shift += 1;
    } else if (Math.abs(mm) < 1) {
      mm *= 10;
      shift -= 1;
    }
    return new Num(mm, e + shift);
  }

  static from(x: NumLike): Num {
    if (x instanceof Num) return x;
    if (typeof x === 'number') return Num.normalize(x, 0);
    return Num.parse(x);
  }

  /** Число по десятичному логарифму: 10^L. */
  static fromLog10(l: number): Num {
    if (!Number.isFinite(l)) {
      if (l === -Infinity) return Num.ZERO;
      throw new RangeError('Num.fromLog10: ' + l);
    }
    const e = Math.floor(l);
    return Num.normalize(Math.pow(10, l - e), e);
  }

  /** Разбор строки вида "123", "1.5e300", "-2.25e-7". Обратная операция к toString(). */
  static parse(s: string): Num {
    const match = /^\s*(-?\d+(?:\.\d+)?)(?:e([+-]?\d+))?\s*$/i.exec(s);
    if (!match) throw new RangeError(`Num.parse: «${s}»`);
    return Num.normalize(Number(match[1]), match[2] === undefined ? 0 : Number(match[2]));
  }

  isZero(): boolean {
    return this.m === 0;
  }

  isNegative(): boolean {
    return this.m < 0;
  }

  neg(): Num {
    return this.m === 0 ? this : new Num(-this.m, this.e);
  }

  abs(): Num {
    return this.m < 0 ? new Num(-this.m, this.e) : this;
  }

  add(other: NumLike): Num {
    const b = Num.from(other);
    if (b.m === 0) return this;
    if (this.m === 0) return b;
    const [big, small] = this.e >= b.e ? [this as Num, b] : [b, this as Num];
    const diff = big.e - small.e;
    if (diff > MAX_DIGITS) return big;
    return Num.normalize(big.m + small.m / pow10(diff), big.e);
  }

  sub(other: NumLike): Num {
    return this.add(Num.from(other).neg());
  }

  mul(other: NumLike): Num {
    const b = Num.from(other);
    if (this.m === 0 || b.m === 0) return Num.ZERO;
    return Num.normalize(this.m * b.m, this.e + b.e);
  }

  div(other: NumLike): Num {
    const b = Num.from(other);
    if (b.m === 0) throw new RangeError('Num: деление на ноль');
    if (this.m === 0) return Num.ZERO;
    return Num.normalize(this.m / b.m, this.e - b.e);
  }

  /** Десятичный логарифм. Для нуля — −∞, для отрицательных — NaN. */
  log10(): number {
    if (this.m === 0) return -Infinity;
    if (this.m < 0) return NaN;
    return this.e + Math.log10(this.m);
  }

  /** Степень с вещественным показателем. Отрицательное основание — только при целом показателе. */
  pow(p: number): Num {
    if (p === 0) return Num.ONE;
    if (this.m === 0) {
      if (p < 0) throw new RangeError('Num: 0 в отрицательной степени');
      return Num.ZERO;
    }
    if (p === 1) return this;
    const negative = this.m < 0;
    if (negative && !Number.isInteger(p)) throw new RangeError('Num: дробная степень отрицательного числа');
    const result = Num.fromLog10(this.abs().log10() * p);
    return negative && Math.abs(p) % 2 === 1 ? result.neg() : result;
  }

  sqrt(): Num {
    return this.pow(0.5);
  }

  /** −1, 0 или 1. */
  cmp(other: NumLike): number {
    const b = Num.from(other);
    if (this.m === 0 || b.m === 0 || Math.sign(this.m) !== Math.sign(b.m)) {
      return Math.sign(this.m - b.m);
    }
    const sign = Math.sign(this.m);
    if (this.e !== b.e) return this.e > b.e ? sign : -sign;
    return this.m === b.m ? 0 : this.m > b.m ? 1 : -1;
  }

  eq(other: NumLike): boolean {
    return this.cmp(other) === 0;
  }
  gt(other: NumLike): boolean {
    return this.cmp(other) > 0;
  }
  gte(other: NumLike): boolean {
    return this.cmp(other) >= 0;
  }
  lt(other: NumLike): boolean {
    return this.cmp(other) < 0;
  }
  lte(other: NumLike): boolean {
    return this.cmp(other) <= 0;
  }

  max(other: NumLike): Num {
    const b = Num.from(other);
    return this.gte(b) ? this : b;
  }

  min(other: NumLike): Num {
    const b = Num.from(other);
    return this.lte(b) ? this : b;
  }

  /** Округление вниз. Числа от 10^15 уже целые с точностью мантиссы — возвращаются как есть. */
  floor(): Num {
    if (this.m === 0 || this.e >= 15) return this;
    if (this.e < 0) return this.m < 0 ? Num.from(-1) : Num.ZERO;
    return Num.from(Math.floor(this.toNumber()));
  }

  /** Обычное число. Больше ~1.8e308 — Infinity. */
  toNumber(): number {
    if (this.m === 0) return 0;
    if (this.e > 308) return this.m > 0 ? Infinity : -Infinity;
    if (this.e < -323) return 0;
    if (this.e < -300) return (this.m * pow10(this.e + 300)) / 1e300;
    return this.m * pow10(this.e);
  }

  /** Компактная строка для сохранения: "1.2345e67". Читается обратно через Num.parse. */
  toString(): string {
    if (this.m === 0) return '0';
    if (this.e >= -6 && this.e < 15) {
      const n = this.toNumber();
      if (Number.isInteger(n)) return String(n);
    }
    const mantissa = Number(this.m.toPrecision(15));
    return `${mantissa}e${this.e}`;
  }

  toJSON(): string {
    return this.toString();
  }
}

/** Короткая запись: num(5), num('1e100'). */
export function num(x: NumLike): Num {
  return Num.from(x);
}
