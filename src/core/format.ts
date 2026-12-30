/**
 * Формат чисел и времени для интерфейса. Вызывается каждый кадр — без аллокаций сверх строки результата.
 * Числа усекаются вниз (не округляются), чтобы «1,99 тыс.» не показывалось как «2 тыс.»,
 * когда на покупку за 2000 ещё не хватает.
 */
import { Num, pow10, type NumLike } from './num.ts';

export type Locale = 'ru' | 'en';

/** short — «1,5M» (по умолчанию, как в плане: K, M, B, T, затем aa, ab…); words — «1,5 млн» (только ru); sci — «1,5e6». */
export type Notation = 'words' | 'short' | 'sci';

export interface FormatOptions {
  locale?: Locale;
  notation?: Notation;
  /** Числа меньше 1000 показывать без дробной части. */
  integer?: boolean;
}

const RU_WORDS = ['', 'тыс.', 'млн', 'млрд', 'трлн', 'квдрлн', 'квинтлн', 'секстлн', 'септлн', 'октлн', 'нонлн', 'дцлн'];
const SHORT = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const NBSP = '\u00a0';
const MINUS = '\u2212';

function trunc(value: number, digits: number): string {
  const f = pow10(digits);
  // Небольшой допуск: 1.15 * 100 = 114.999… не должно стать 1.14.
  const t = Math.floor(value * f + 1e-9) / f;
  return t.toFixed(digits).replace(/\.?0+$/, '');
}

function sep(s: string, locale: Locale): string {
  return locale === 'ru' ? s.replace('.', ',') : s;
}

function smallNumber(v: number, integer: boolean): string {
  if (integer || v >= 100) return String(Math.floor(v + 1e-9));
  return trunc(v, v >= 10 ? 1 : 2);
}

function letterSuffix(index: number): string | undefined {
  if (index >= LETTERS.length * LETTERS.length) return undefined;
  return LETTERS[Math.floor(index / LETTERS.length)]! + LETTERS[index % LETTERS.length]!;
}

export function formatNum(x: NumLike, options: FormatOptions = {}): string {
  const locale = options.locale ?? 'ru';
  const notation = options.notation ?? 'short';
  const n = Num.from(x);
  if (n.isNegative()) return MINUS + formatNum(n.neg(), options);
  if (n.lt(1000)) return sep(smallNumber(n.toNumber(), options.integer ?? false), locale);

  if (notation === 'sci') return sep(trunc(n.m, 2), locale) + 'e' + n.e;

  const group = Math.floor(n.e / 3);
  const scaled = n.m * pow10(n.e - group * 3);
  const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  const body = sep(trunc(scaled, digits), locale);
  const list = notation === 'words' && locale === 'ru' ? RU_WORDS : SHORT;
  const suffix = group < list.length ? list[group] : letterSuffix(group - list.length);
  if (suffix === undefined) return sep(trunc(n.m, 2), locale) + 'e' + n.e;
  return list === RU_WORDS && group < list.length ? body + NBSP + suffix : body + suffix;
}

const UNITS = {
  ru: { d: 'д', h: 'ч', m: 'мин', s: 'с', space: NBSP },
  en: { d: 'd', h: 'h', m: 'm', s: 's', space: '' },
} as const;

/** Длительность: «45 с», «12 мин 05 с», «2 ч 05 мин», «3 д 4 ч» (en: «2h 05m»). */
export function formatDuration(seconds: number, locale: Locale = 'ru'): string {
  const u = UNITS[locale];
  const total = Math.max(0, Math.floor(seconds));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const part = (v: number, unit: string, pad: boolean): string => (pad ? String(v).padStart(2, '0') : String(v)) + u.space + unit;
  if (d > 0) return h > 0 ? `${part(d, u.d, false)} ${part(h, u.h, false)}` : part(d, u.d, false);
  if (h > 0) return `${part(h, u.h, false)} ${part(m, u.m, true)}`;
  if (m > 0) return `${part(m, u.m, false)} ${part(s, u.s, true)}`;
  return part(s, u.s, false);
}

/** Таймер в виде часов: «05:09», «1:05:09». */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
