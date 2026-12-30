/**
 * Разметка геймплея (GameplayAPI.start/stop) без SDK: решает, когда звать start и stop, чтобы
 * не было лишних и повторных вызовов. Правила из документации Яндекса:
 *
 * - до LoadingAPI.ready() геймплея нет;
 * - stop — при паузе, меню, рекламе, уходе со вкладки; start — при возвращении;
 * - на game_api_pause платформа сама вызывает stop, на game_api_resume — start, но только если
 *   до паузы геймплей шёл. Поэтому помним, что платформа «думает» (sent), и досылаем только разницу.
 */
import type { StopReason } from './types.ts';

export interface GameplayStatus {
  ready: boolean;
  /** Что сейчас знает платформа: true — после start, false — после stop. */
  active: boolean;
  /** Пауза от платформы (game_api_pause до game_api_resume). */
  platformPaused: boolean;
  /** Наши причины остановки. */
  reasons: StopReason[];
  starts: number;
  stops: number;
}

export interface GameplaySink {
  start(): void;
  stop(): void;
}

export class GameplayTracker {
  private readonly sink: GameplaySink;
  private ready = false;
  private sent = false;
  private paused = false;
  private activeBeforePause = false;
  private readonly reasons = new Set<StopReason>();
  private starts = 0;
  private stops = 0;

  constructor(sink: GameplaySink) {
    this.sink = sink;
  }

  /** Игра готова (сразу после LoadingAPI.ready). */
  markReady(): void {
    this.ready = true;
    this.sync();
  }

  setStopped(reason: StopReason, stopped: boolean): void {
    if (stopped) this.reasons.add(reason);
    else this.reasons.delete(reason);
    this.sync();
  }

  /** game_api_pause: платформа уже вызвала stop сама. */
  platformPause(): void {
    if (this.paused) return;
    this.paused = true;
    this.activeBeforePause = this.sent;
    this.sent = false;
  }

  /** game_api_resume: платформа сама вызвала start, если до паузы геймплей шёл. */
  platformResume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.sent = this.activeBeforePause;
    this.sync();
  }

  /** Должен ли сейчас идти геймплей. */
  get wanted(): boolean {
    return this.ready && !this.paused && this.reasons.size === 0;
  }

  status(): GameplayStatus {
    return {
      ready: this.ready,
      active: this.sent,
      platformPaused: this.paused,
      reasons: [...this.reasons].sort(),
      starts: this.starts,
      stops: this.stops,
    };
  }

  private sync(): void {
    // Во время паузы платформы молчим: start пришлёт она сама, а stop уже прислала.
    if (this.paused) return;
    const want = this.wanted;
    if (want === this.sent) return;
    this.sent = want;
    if (want) {
      this.starts++;
      this.sink.start();
    } else {
      this.stops++;
      this.sink.stop();
    }
  }
}
