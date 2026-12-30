/**
 * Платформа — единственная дверь игры наружу: Яндекс Игры (YandexPlatform) или заглушка
 * для локальной разработки (MockPlatform). Остальной код не знает, на чём запущен.
 *
 * Порядок (см. main.ts):
 *   createPlatform() → язык и часы → сохранения → Phaser → сцены World и UI готовы
 *   → markReady() (LoadingAPI.ready) → геймплей идёт, пока нет пауз (GameplayAPI.start/stop).
 */
import type { GameplayStatus } from './gameplay.ts';
import type { Lang } from './lang.ts';

export type PlatformKind = 'mock' | 'yandex';

/** Почему мы сами останавливаем геймплей (кроме паузы от платформы). */
export type StopReason = 'hidden' | 'menu' | 'ad';

export interface PlatformStatus {
  kind: PlatformKind;
  /** Язык игры (уже приведённый к поддерживаемым). */
  lang: Lang;
  /** Язык, который сообщила платформа, как есть. */
  rawLang: string;
  /** Откуда время: сервер платформы или часы устройства. */
  clock: 'server' | 'device';
  /** Сервер − устройство, мс (насколько часы устройства отстают). */
  clockOffsetMs: number;
  /** Сколько мс шла инициализация SDK. */
  initMs: number;
  /** Почему используется заглушка вместо SDK (если так вышло). */
  fallback: string | null;
  gameplay: GameplayStatus;
}

export interface Platform {
  readonly kind: PlatformKind;
  readonly lang: Lang;
  /** Время, мс с 1970 года. На Яндексе — ysdk.serverTime(), его нельзя накрутить часами устройства. */
  now(): number;
  /** Игра загружена и готова к игроку: экранов загрузки нет. Повторные вызовы ничего не делают. */
  markReady(): void;
  /** Остановить или продолжить геймплей по своей причине: свёрнута вкладка, открыто меню, показ рекламы. */
  setStopped(reason: StopReason, stopped: boolean): void;
  /** Платформа просит паузу (реклама при запуске, окно покупки, смена вкладки) — true, или снятие паузы. */
  onPause(fn: (paused: boolean) => void): () => void;
  status(): PlatformStatus;
}
