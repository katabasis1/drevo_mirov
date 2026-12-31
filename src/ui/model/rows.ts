/**
 * Раскладка строк списка (S3.1): где лежит каждая строка и какие видны в окне прокрутки.
 * Чистая модель без Phaser: список (kit/ScrollList.ts) по ней ставит строки, прячет
 * невидимые (меньше работы отрисовке) и прокручивает к строке с фокусом.
 *
 * Строки разной высоты, между ними gap, сверху и снизу отступы pad.
 */

export interface RowSpan {
  readonly top: number;
  readonly bottom: number;
}

export class RowLayout {
  private heights: number[] = [];
  private tops: number[] = [];
  private gap: number;
  private padTop: number;
  private padBottom: number;

  constructor(o: { gap?: number; padTop?: number; padBottom?: number } = {}) {
    this.gap = Math.max(0, o.gap ?? 0);
    this.padTop = Math.max(0, o.padTop ?? 0);
    this.padBottom = Math.max(0, o.padBottom ?? 0);
  }

  get count(): number {
    return this.heights.length;
  }

  /** Добавить строку высотой h. Возвращает её номер. */
  add(h: number): number {
    const i = this.heights.length;
    const hh = Number.isFinite(h) ? Math.max(0, h) : 0;
    const top = i === 0 ? this.padTop : this.tops[i - 1]! + this.heights[i - 1]! + this.gap;
    this.heights.push(hh);
    this.tops.push(top);
    return i;
  }

  /** Поменять высоту строки (строка раскрылась): строки ниже сдвигаются. */
  setHeight(i: number, h: number): void {
    if (i < 0 || i >= this.heights.length) return;
    this.heights[i] = Number.isFinite(h) ? Math.max(0, h) : 0;
    for (let k = i + 1; k < this.heights.length; k++) this.tops[k] = this.tops[k - 1]! + this.heights[k - 1]! + this.gap;
  }

  clear(): void {
    this.heights = [];
    this.tops = [];
  }

  span(i: number): RowSpan {
    const top = this.tops[i] ?? this.padTop;
    return { top, bottom: top + (this.heights[i] ?? 0) };
  }

  /** Полная высота содержимого с отступами. */
  get contentHeight(): number {
    const n = this.heights.length;
    if (n === 0) return this.padTop + this.padBottom;
    return this.tops[n - 1]! + this.heights[n - 1]! + this.padBottom;
  }

  /**
   * Какие строки хоть частью видны в окне [pos, pos + viewport] (с запасом margin сверху и снизу).
   * Возвращает [first, last] включительно или null, если не видно ни одной.
   */
  visible(pos: number, viewport: number, margin = 0): [number, number] | null {
    const n = this.heights.length;
    if (n === 0 || viewport <= 0) return null;
    const lo = pos - margin;
    const hi = pos + viewport + margin;
    // Первая строка, нижний край которой ниже lo (бинарный поиск: tops растут).
    let a = 0;
    let b = n;
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.tops[m]! + this.heights[m]! <= lo) a = m + 1;
      else b = m;
    }
    if (a >= n || this.tops[a]! >= hi) return null;
    let last = a;
    while (last + 1 < n && this.tops[last + 1]! < hi) last++;
    return [a, last];
  }

  /** Строка под точкой y содержимого, или -1 (промежуток между строками, отступы). */
  rowAt(y: number): number {
    for (let i = 0; i < this.heights.length; i++) {
      const t = this.tops[i]!;
      if (y >= t && y < t + this.heights[i]!) return i;
    }
    return -1;
  }
}
