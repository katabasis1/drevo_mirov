/**
 * Типы той части Яндекс Games SDK v2, которой пользуется игра. Сверено с документацией
 * (yandex.ru/dev/games/doc/ru/sdk/…): sdk-about, sdk-gameready, sdk-events, sdk-environment,
 * sdk-server-time. Официального пакета типов в Computer нет — расширять по мере надобности.
 */
export interface YandexEnvironment {
  app: { id: string };
  i18n: { lang: string };
  payload?: string;
}

export type YandexPauseEvent = 'game_api_pause' | 'game_api_resume';

export interface YandexSdk {
  environment: YandexEnvironment;
  /** Время сервера, мс. Вызывать каждый раз, когда нужно время. */
  serverTime(): number;
  features: {
    LoadingAPI?: { ready(): void };
    GameplayAPI?: { start(): void; stop(): void };
  };
  on(event: YandexPauseEvent, listener: () => void): unknown;
  off(event: YandexPauseEvent, listener: () => void): unknown;
}

export interface YaGamesGlobal {
  init(options?: { signed?: boolean }): Promise<YandexSdk>;
}
