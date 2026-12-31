/**
 * Отладочное ускорение и пропуск времени (S2.8). Только для отладочной панели и тестов.
 *
 * Часы игры (серверное время Яндекса) не трогаем: иначе сломались бы автосохранение, защита
 * от перевода часов и доход в отсутствие. Вместо этого сдвигаем назад все отметки времени
 * в состоянии — как будто всё случилось раньше. Тогда обычный EconomyLoop сам досчитает
 * «лишнее» время: ресурсы, обереги, грядки, playSeconds — всё по тем же правилам, что в игре.
 *
 *   shiftTime(state, ms)   — сдвинуть всё на ms назад (пропуск времени; больше 5 с — доход в отсутствие)
 *   TimeWarp.advance(...)  — вызывать каждый кадр перед loop.update(now): при скорости ×N
 *                            добавляет (N − 1) × длину кадра порциями по chunkMs и после каждой
 *                            зовёт update(now). Порция меньше 5 с (maxFrame в EconomyLoop), поэтому
 *                            доход в отсутствие не включается даже при медленных кадрах.
 */
import { CLOCK_MAX_STAT } from './offline.ts';
import type { GameState } from './state.ts';

/** Скорости, которые предлагает отладочная панель. */
export const WARP_SPEEDS = [1, 10, 100] as const;

/** Сдвинуть все отметки времени состояния на ms назад. ms ≤ 0, NaN, ∞ — ничего не делаем. */
export function shiftTime(state: GameState, ms: number): void {
  if (!Number.isFinite(ms) || ms <= 0) return;
  state.lastTickAt -= ms;
  state.createdAt -= ms;
  const max = state.stats[CLOCK_MAX_STAT];
  if (max !== undefined) state.stats[CLOCK_MAX_STAT] = max - ms;
  for (const p of state.plots) if (p.crop !== null) p.plantedAt -= ms;
  for (const id of Object.keys(state.charms)) state.charms[id]! -= ms;
}

export class TimeWarp {
  /** Множитель скорости: 1 — обычная игра. */
  speed = 1;
  /** Всего добавлено времени, мс (для панели). */
  totalMs = 0;
  /** Кадр длиннее этого (вкладка свёрнута, пауза, подвисание) не ускоряем. */
  readonly maxRealFrameMs: number;
  /** Порция сдвига: вместе с кадром (≤ maxRealFrameMs) и остатком шага должна быть < 5 с. */
  readonly chunkMs: number;
  /** Больше этого за кадр не добавляем (×1000 при кадре 1 с — 999 с, это ~10 000 шагов). */
  readonly maxPerFrameMs: number;
  private last: number | null = null;

  constructor(maxRealFrameMs = 1000, chunkMs = 3000, maxPerFrameMs = 1_000_000) {
    this.maxRealFrameMs = maxRealFrameMs;
    this.chunkMs = chunkMs;
    this.maxPerFrameMs = maxPerFrameMs;
  }

  setSpeed(n: number): void {
    this.speed = Number.isFinite(n) && n >= 1 ? Math.min(n, 1000) : 1;
  }

  /** Пропустить отсчёт (после паузы): следующий кадр ускорения не получит. */
  skip(): void {
    this.last = null;
  }

  /**
   * Перед обычным loop.update(now). Сдвигает время порциями и после каждой зовёт update(now)
   * (это и есть loop.update). Возвращает, сколько мс добавлено в этом кадре.
   */
  advance(state: GameState, now: number, update: (now: number) => void): number {
    const prev = this.last;
    this.last = Number.isFinite(now) ? now : null;
    if (this.speed <= 1 || prev === null || this.last === null) return 0;
    const real = now - prev;
    if (!(real > 0) || real > this.maxRealFrameMs) return 0;
    const extra = Math.min(real * (this.speed - 1), this.maxPerFrameMs);
    for (let left = extra; left > 0; left -= this.chunkMs) {
      shiftTime(state, Math.min(left, this.chunkMs));
      update(now);
    }
    this.totalMs += extra;
    return extra;
  }
}
