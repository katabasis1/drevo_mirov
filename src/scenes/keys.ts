/** Ключи сцен. Порядок запуска: Boot → Preload → World + UI (UI поверх мира). */
export const SCENE = {
  boot: 'Boot',
  preload: 'Preload',
  world: 'World',
  ui: 'UI',
} as const;
