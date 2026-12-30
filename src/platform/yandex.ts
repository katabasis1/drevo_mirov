/**
 * Платформа Яндекс Игр поверх SDK v2. SDK подключается динамически по относительному пути
 * /sdk.js — так требует документация для архива, загруженного через Консоль разработчика.
 *
 * Что делает:
 * - язык — ysdk.environment.i18n.lang (требование 2.14);
 * - часы — ysdk.serverTime() вместо часов устройства (защита от перевода часов);
 * - LoadingAPI.ready() — по markReady(), когда сцены готовы и экрана загрузки нет;
 * - GameplayAPI.start/stop — через GameplayTracker (без повторов, с учётом пауз платформы);
 * - game_api_pause / game_api_resume — наружу через onPause (останов цикла, звука, запись).
 */
import { GameplayTracker } from './gameplay.ts';
import { resolveLang, type Lang } from './lang.ts';
import type { GameClock } from './clock.ts';
import type { Platform, PlatformStatus, StopReason } from './types.ts';
import type { YaGamesGlobal, YandexSdk } from './yandex-sdk.ts';

export const SDK_URL = '/sdk.js';

/** Загрузить /sdk.js и дождаться YaGames.init(). Бросает при ошибке или по таймауту. */
export async function loadYandexSdk(timeoutMs: number): Promise<YandexSdk> {
  const w = window as unknown as { YaGames?: YaGamesGlobal };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error(`SDK не ответил за ${timeoutMs} мс`)), timeoutMs);
  });
  const load = async (): Promise<YandexSdk> => {
    if (!w.YaGames) {
      await new Promise<void>((ok, fail) => {
        const s = document.createElement('script');
        s.src = SDK_URL;
        s.async = true;
        s.addEventListener('load', () => ok());
        s.addEventListener('error', () => fail(new Error(`Не загрузился ${SDK_URL}`)));
        document.head.append(s);
      });
    }
    if (!w.YaGames) throw new Error(`${SDK_URL} загружен, но YaGames нет`);
    return w.YaGames.init();
  };
  try {
    return await Promise.race([load(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export class YandexPlatform implements Platform {
  readonly kind = 'yandex' as const;
  readonly lang: Lang;
  private readonly sdk: YandexSdk;
  private readonly clock: GameClock;
  private readonly rawLang: string;
  private readonly initMs: number;
  private readonly tracker: GameplayTracker;
  private readonly listeners = new Set<(paused: boolean) => void>();
  private ready = false;

  constructor(sdk: YandexSdk, clock: GameClock, initMs: number) {
    this.sdk = sdk;
    this.clock = clock;
    this.initMs = initMs;
    this.rawLang = String(sdk.environment?.i18n?.lang ?? '');
    this.lang = resolveLang(this.rawLang);
    clock.setSource(() => sdk.serverTime());
    const gp = sdk.features.GameplayAPI;
    this.tracker = new GameplayTracker({ start: () => gp?.start(), stop: () => gp?.stop() });
    // Подписка сразу после init: реклама при запуске присылает паузу ещё до готовности игры.
    sdk.on('game_api_pause', () => {
      this.tracker.platformPause();
      for (const fn of this.listeners) fn(true);
    });
    sdk.on('game_api_resume', () => {
      this.tracker.platformResume();
      for (const fn of this.listeners) fn(false);
    });
  }

  now(): number {
    return this.clock.now();
  }

  markReady(): void {
    if (this.ready) return;
    this.ready = true;
    this.sdk.features.LoadingAPI?.ready();
    this.tracker.markReady();
  }

  setStopped(reason: StopReason, stopped: boolean): void {
    this.tracker.setStopped(reason, stopped);
  }

  onPause(fn: (paused: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  status(): PlatformStatus {
    return {
      kind: this.kind,
      lang: this.lang,
      rawLang: this.rawLang,
      clock: this.clock.hasSource ? 'server' : 'device',
      clockOffsetMs: this.clock.state().offsetMs,
      initMs: this.initMs,
      fallback: null,
      gameplay: this.tracker.status(),
    };
  }
}
