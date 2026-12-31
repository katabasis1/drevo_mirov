/**
 * Шрифты по арт-библии (раздел 9), S2.9.
 *
 * Файлы — в public/fonts (WOFF, урезаны до латиницы, кириллицы и знаков; лицензия OFL рядом):
 *   Ruslan Display — заголовки; Nunito — всё остальное, переменная жирность 400–900.
 * Phaser рисует текст на canvas один раз: если шрифт ещё не загружен, текст так и останется
 * запасным. Поэтому main.ts ждёт loadFonts() до создания игры, но не дольше FONT_TIMEOUT_MS:
 * медленная сеть не должна держать загрузку — тогда работают запасные шрифты из списков ниже.
 * Пересобрать файлы: tools/fonts/subset.py (нужен python3 с fonttools).
 */
export const FONT_TITLE = '"Ruslan Display", "Georgia", serif';
export const FONT_UI = '"Nunito", "Trebuchet MS", "Segoe UI", sans-serif';

export const FONT_TIMEOUT_MS = 3000;

interface FontFile {
  family: string;
  file: string;
  weight: string;
}

const FILES: readonly FontFile[] = [
  { family: 'Ruslan Display', file: 'fonts/ruslan-display.woff', weight: '400' },
  { family: 'Nunito', file: 'fonts/nunito.woff', weight: '400 900' },
];

export interface FontsResult {
  loaded: string[];
  failed: string[];
  timedOut: boolean;
  ms: number;
}

/** Загрузить шрифты игры. Никогда не бросает и не ждёт дольше timeoutMs. */
export async function loadFonts(timeoutMs = FONT_TIMEOUT_MS): Promise<FontsResult> {
  const t0 = performance.now();
  const res: FontsResult = { loaded: [], failed: [], timedOut: false, ms: 0 };
  if (typeof FontFace === 'undefined' || !document.fonts) {
    res.failed = FILES.map((f) => f.family);
    return res;
  }
  const all = Promise.all(
    FILES.map(async (f) => {
      try {
        const face = new FontFace(f.family, `url(${f.file}) format("woff")`, { weight: f.weight, display: 'swap' });
        document.fonts.add(await face.load());
        res.loaded.push(f.family);
      } catch {
        res.failed.push(f.family);
      }
    }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((r) => {
    timer = setTimeout(() => r('timeout'), timeoutMs);
  });
  res.timedOut = (await Promise.race([all, timeout])) === 'timeout';
  clearTimeout(timer);
  res.ms = Math.round(performance.now() - t0);
  return res;
}
