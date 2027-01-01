/**
 * Раскладка ряда плашек переключателя (×1 / ×10 / МАКС) без Phaser — чтобы проверять тестами.
 */

/** Зазор между плашками, логические единицы. */
export const SEGMENT_GAP = 6;

/** Ширина одной плашки, если весь ряд шириной w и в нём n плашек. */
export function segmentWidth(w: number, n: number, gap = SEGMENT_GAP): number {
  const k = Math.max(1, n);
  return Math.max(0, (w - gap * (k - 1)) / k);
}

/** Центр плашки i относительно центра ряда. */
export function segmentCenter(i: number, w: number, n: number, gap = SEGMENT_GAP): number {
  const sw = segmentWidth(w, n, gap);
  return -w / 2 + sw / 2 + i * (sw + gap);
}
