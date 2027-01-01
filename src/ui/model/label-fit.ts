/**
 * Как уместить надпись на кнопке (S3.1, доводка в S3.2). Сначала надпись ужимается. Если
 * в одну строку она стала бы мельче minScale, её разбивают на две строки по пробелу ближе
 * к середине и ужимают уже их. Чистые функции: размеры текста меряет вызывающий.
 */

export interface Size {
  readonly w: number;
  readonly h: number;
}

export interface LabelFit {
  readonly lines: 1 | 2;
  readonly scale: number;
}

/** Ниже этого масштаба надпись в одну строку читается плохо: пробуем две строки. */
export const LABEL_MIN_SCALE = 0.8;

/**
 * Мельче надпись не ужимается никогда. Раньше при отрицательном месте (узкая кнопка, широкие
 * резные концы) масштаб уходил ниже нуля, и Phaser рисовал текст вверх ногами.
 */
export const LABEL_FLOOR = 0.3;

/** Масштаб надписи: не больше 1 и не меньше LABEL_FLOOR, даже если места нет совсем. */
export function clampScale(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(LABEL_FLOOR, v)) : 1;
}

/** Срез nine-slice плашки в пикселях текстуры: [left, right, top, bottom]. */
export type PlateSlice = readonly [number, number, number, number];

/** Сколько пикселей текстуры оставить между срезами, чтобы середина плашки не пропадала. */
export const PLATE_MID = 40;

/**
 * Масштаб рисунка плашки (S3.2, доводка). Кнопка ниже или уже, чем два среза вместе,
 * раньше сминала резные концы в ромбы и шестиугольники. Теперь такая кнопка рисуется
 * уменьшенной копией плашки: срезы уменьшаются вместе с кнопкой, форма концов та же.
 * w, h — размер кнопки в логических единицах, texScale — пикселей текстуры на единицу.
 */
export function plateScale(w: number, h: number, slice: PlateSlice, texScale: number): number {
  const [l, r, t, b] = slice;
  const kh = (h * texScale) / (t + b + PLATE_MID);
  const kw = (w * texScale) / (l + r + PLATE_MID);
  const k = Math.min(1, kh, kw);
  return Number.isFinite(k) && k > 0 ? k : 1;
}

/** Какую долю среза плашки занимает резной конец вместе с внутренней каймой. */
export const PLATE_CAP = 0.8;

/**
 * Ширина, доступная надписи на плашке. Резной конец с каймой и выемкой посередине высоты —
 * внешние ~80 % среза (при 60 % «МАКС» касался острия конца), но место никогда не меньше
 * половины кнопки: надпись на узкой кнопке ужимается, а не переворачивается.
 */
export function plateTextRoom(w: number, k: number, slice: PlateSlice, texScale: number): number {
  const cap = (slice[0] / texScale) * k * PLATE_CAP + 5;
  return Math.max(w * 0.5, w - 2 * cap);
}

/** Две строки: разрыв на пробеле, ближайшем к середине. Без пробелов — null. */
export function splitInTwo(s: string): string | null {
  const mid = (s.length - 1) / 2;
  let best = -1;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  }
  return best < 0 ? null : `${s.slice(0, best)}\n${s.slice(best + 1)}`;
}

function scaleFor(text: Size, room: Size): number {
  if (text.w <= 0 || text.h <= 0) return 1;
  return clampScale(Math.min(room.w / text.w, room.h / text.h));
}

/** one — размер в одну строку, two — в две (null, если разбить нельзя), room — место на плашке. */
export function fitLabel(one: Size, two: Size | null, room: Size, minScale = LABEL_MIN_SCALE): LabelFit {
  const s1 = scaleFor(one, room);
  if (s1 >= minScale || !two) return { lines: 1, scale: s1 };
  const s2 = scaleFor(two, room);
  return s2 > s1 ? { lines: 2, scale: s2 } : { lines: 1, scale: s1 };
}
