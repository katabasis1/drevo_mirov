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
} as const;
