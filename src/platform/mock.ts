/**
 * Заглушка платформы для локальной разработки и тестов: ведёт себя как Яндекс (готовность,
 * разметка геймплея, пауза от платформы), но ничего не загружает. Время — часы устройства.
 * Без браузера: параметры из адреса разбирает index.ts.
 *
 * Реклама при запуске: Яндекс сам показывает её при входе в игру и присылает game_api_pause, а
 * после закрытия — game_api_resume. Здесь это имитирует startupAdMs.
 */
import { GameplayTracker } from './gameplay.ts';
import { resolveLang, type Lang } from './lang.ts';
import type { GameClock } from './clock.ts';
import type { Platform, PlatformStatus, StopReason } from './types.ts';

export interface MockOptions {
  /** Язык «платформы», как его прислал бы SDK. */
  lang?: string;
  clock: GameClock;
  /** Имитировать рекламу при запуске: пауза сразу, снятие через столько мс. */
  startupAdMs?: number;
  /** Почему заглушка, а не SDK (для статуса и консоли). */
  fallback?: string | null;
  /** Таймер для startupAdMs (в браузере — setTimeout, в тестах — ручной). */
  setTimer?: (fn: () => void, ms: number) => void;
}

export type MockCall = 'ready' | 'start' | 'stop' | 'pause' | 'resume';

export class MockPlatform implements Platform {
  readonly kind = 'mock' as const;
  readonly lang: Lang;
  /** Что «ушло в SDK» — для проверок. */
  readonly calls: MockCall[] = [];
  private readonly rawLang: string;
  private readonly clock: GameClock;
  private readonly fallback: string | null;
  private readonly tracker: GameplayTracker;
  private readonly listeners = new Set<(paused: boolean) => void>();
  private ready = false;

  constructor(opts: MockOptions) {
    this.rawLang = opts.lang ?? 'ru';
    this.lang = resolveLang(this.rawLang);
    this.clock = opts.clock;
    this.clock.setSource(null);
    this.fallback = opts.fallback ?? null;
    this.tracker = new GameplayTracker({
      start: () => this.calls.push('start'),
      stop: () => this.calls.push('stop'),
    });
    if (opts.startupAdMs !== undefined && opts.startupAdMs > 0 && opts.setTimer) {
      this.pause();
      opts.setTimer(() => this.resume(), opts.startupAdMs);
    }
  }

  now(): number {
    return this.clock.now();
  }

  markReady(): void {
    if (this.ready) return;
    this.ready = true;
    this.calls.push('ready');
    this.tracker.markReady();
  }

  setStopped(reason: StopReason, stopped: boolean): void {
    this.tracker.setStopped(reason, stopped);
  }

  onPause(fn: (paused: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Как game_api_pause. */
  pause(): void {
    if (this.tracker.status().platformPaused) return;
    this.calls.push('pause');
    this.tracker.platformPause();
    for (const fn of this.listeners) fn(true);
  }

  /** Как game_api_resume. */
  resume(): void {
    if (!this.tracker.status().platformPaused) return;
    this.calls.push('resume');
    this.tracker.platformResume();
    for (const fn of this.listeners) fn(false);
  }

  status(): PlatformStatus {
    return {
      kind: this.kind,
      lang: this.lang,
      rawLang: this.rawLang,
      clock: 'device',
      clockOffsetMs: 0,
      initMs: 0,
      fallback: this.fallback,
      gameplay: this.tracker.status(),
    };
  }
}
