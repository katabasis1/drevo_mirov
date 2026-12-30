/**
 * Игровой цикл экономики: время игры идёт по часам (now), а не по дельте кадра.
 *
 *   now − lastTickAt ≤ maxFrame (5 с) — обычный кадр: досчитываем шагами по 0,1 с (tickEconomy);
 *   больше — игра была свёрнута, закрыта или подвисла: начисляем доход в отсутствие (offline.ts).
 *   Меньше нуля — часы перевели назад: экономика не останавливается, отсчёт идёт от now,
 *   а доход в отсутствие не начислится, пока часы не догонят прежнюю отметку (stats['clock.max']).
 *
 * Без Phaser и браузера: вызывает сцена или main.ts каждый кадр.
 */
import { applyOffline, noteClock, type OfflineReport } from './offline.ts';
import { tickEconomy, type Rates } from './production.ts';
import type { GameState } from './state.ts';

export interface LoopResult {
  /** Сколько шагов экономики сделано. */
  steps: number;
  /** Доход в отсутствие, если он начислялся в этом кадре. */
  offline: OfflineReport | null;
  /** Скорости после последнего шага (null, если шагов не было). */
  rates: Rates | null;
}

export class EconomyLoop {
  readonly state: GameState;
  readonly stepMs: number;
  readonly maxFrameMs: number;

  constructor(state: GameState, stepSeconds = 0.1, maxFrameSeconds = 5) {
    if (!(stepSeconds > 0) || !(maxFrameSeconds >= stepSeconds)) throw new RangeError('EconomyLoop: неверные параметры');
    this.state = state;
    this.stepMs = stepSeconds * 1000;
    this.maxFrameMs = maxFrameSeconds * 1000;
  }

  /**
   * Досчитать обычные шаги до now перед записью при уходе со страницы. Большой разрыв не трогаем:
   * доход в отсутствие начислится при следующем запуске, и игрок увидит окно.
   */
  settle(now: number): void {
    const gap = now - this.state.lastTickAt;
    if (Number.isFinite(gap) && gap >= 0 && gap <= this.maxFrameMs) this.update(now);
  }

  update(now: number): LoopResult {
    const s = this.state;
    if (!Number.isFinite(now)) return { steps: 0, offline: null, rates: null };
    const gap = now - s.lastTickAt;
    if (gap < 0) {
      // Часы назад: продолжаем от now; отметка clock.max не даёт заработать на этом.
      noteClock(s, s.lastTickAt);
      s.lastTickAt = now;
      return { steps: 0, offline: null, rates: null };
    }
    if (gap > this.maxFrameMs) return { steps: 0, offline: applyOffline(s, now), rates: null };

    let steps = 0;
    let rates: Rates | null = null;
    const dt = this.stepMs / 1000;
    // Шаг ставит lastTickAt = время шага; остаток (< шага) переносится на следующий кадр.
    while (now - s.lastTickAt + 1e-6 >= this.stepMs) {
      rates = tickEconomy(s, dt, s.lastTickAt + this.stepMs);
      steps++;
    }
    if (steps > 0) noteClock(s, s.lastTickAt);
    return { steps, offline: null, rates };
  }
}
