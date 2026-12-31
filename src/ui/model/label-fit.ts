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
  return Math.min(1, room.w / text.w, room.h / text.h);
}

/** one — размер в одну строку, two — в две (null, если разбить нельзя), room — место на плашке. */
export function fitLabel(one: Size, two: Size | null, room: Size, minScale = LABEL_MIN_SCALE): LabelFit {
  const s1 = scaleFor(one, room);
  if (s1 >= minScale || !two) return { lines: 1, scale: s1 };
  const s2 = scaleFor(two, room);
  return s2 > s1 ? { lines: 2, scale: s2 } : { lines: 1, scale: s1 };
}
