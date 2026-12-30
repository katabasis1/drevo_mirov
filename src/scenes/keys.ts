/** Ключи сцен. Порядок запуска: Boot → Preload → World + UI (UI поверх мира). */
export const SCENE = {
  boot: 'Boot',
  preload: 'Preload',
  world: 'World',
  ui: 'UI',
} as const;

/** Ключи общего реестра игры (game.registry). */
export const REG = {
  /** SaveSession: состояние игры и сохранения. Сцены берут его через getSession(). */
  session: 'session',
  /** EconomyLoop: игровой цикл экономики. */
  loop: 'loop',
  /** Последний OfflineReport (или null): окно «Пока вас не было» покажет UI на S4.7. */
  offline: 'offline',
} as const;

/** События game.events. */
export const EVT = {
  /** Начислен доход в отсутствие; аргумент — OfflineReport. */
  offline: 'drevo:offline',
} as const;
