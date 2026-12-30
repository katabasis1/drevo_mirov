/**
 * Образцы сохранений каждой версии — как их записала игра той версии. Не редактировать:
 * тест save-migrations прогоняет каждый через все миграции до текущей версии.
 */
export const SAVE_FIXTURES: Readonly<Record<number, unknown>> = {
  1: {
    version: 1,
    createdAt: 1798660800000,
    lastTickAt: 1798664400000,
    playSeconds: 3540,
    resources: { zhiva: '4.2e7', skazy: '130' },
    earnedRun: { zhiva: '9.1e7', skazy: '180' },
    earnedTotal: { zhiva: '9.1e7', skazy: '180' },
    levels: { svetlyachok: 25 },
    tiers: 2,
    flags: { 'tutorial.done': true },
    assign: {},
    plots: [],
    charms: {},
    stats: { taps: 512 },
  },
};
