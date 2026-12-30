/**
 * Состояние игры — единственный источник правды для логики, сохранений и отображения.
 * Объект изменяемый (для скорости тика), числа внутри — неизменяемые Num.
 * Конкретные ресурсы, генераторы и ярусы задаются данными в src/content (S2.4).
 */
import { Num, type NumLike } from './num.ts';
import { SAVE_VERSION } from './version.ts';

export type ResourceId = string;

/** Цена в нескольких ресурсах: { zhiva: 100, skazy: 5 }. */
export type Cost = Readonly<Record<ResourceId, NumLike>>;

export interface GameState {
  /** Версия схемы сохранения. */
  version: number;
  /** Время создания и последнего тика — по серверным часам Яндекса, мс. */
  createdAt: number;
  lastTickAt: number;
  /** Сколько секунд игрок провёл в игре. */
  playSeconds: number;
  /** Текущие запасы ресурсов. */
  resources: Record<ResourceId, Num>;
  /** Сколько ресурса получено за текущий цикл (до престижа) — для наград и Годовых колец. */
  earnedRun: Record<ResourceId, Num>;
  /** Сколько получено за всё время — для статистики и достижений. */
  earnedTotal: Record<ResourceId, Num>;
  /** Уровни генераторов, улучшений, исследований, узлов Корней: id → уровень. */
  levels: Record<string, number>;
  /** Сколько ярусов открыто (1 — только Сердце Древа). */
  tiers: number;
  /** Разовые события: обучение, открытия, просмотренные реплики. */
  flags: Record<string, boolean>;
  /** Сколько работников на каждой работе: id работы → число. Свободные = нанятые − Σ. */
  assign: Record<string, number>;
  /** Грядки поляны по порядку. Пустой массив, пока ярус 3 не выращен. */
  plots: PlotState[];
  /** Активные обереги: id → когда закончится, мс по серверным часам. */
  charms: Record<string, number>;
  /** Счётчики для заданий и достижений: касания, сборы урожая и т. п. */
  stats: Record<string, number>;
}

export interface PlotState {
  /** Что посажено; null — грядка пуста. */
  crop: string | null;
  /** Когда посажено, мс по серверным часам. */
  plantedAt: number;
}

export function createState(now: number): GameState {
  return {
    version: SAVE_VERSION,
    createdAt: now,
    lastTickAt: now,
    playSeconds: 0,
    resources: {},
    earnedRun: {},
    earnedTotal: {},
    levels: {},
    tiers: 1,
    flags: {},
    assign: {},
    plots: [],
    charms: {},
    stats: {},
  };
}

/** Независимая копия состояния: для симулятора баланса, превью покупки и тестов. Num неизменяемы — копируем только контейнеры. */
export function cloneState(s: GameState): GameState {
  return {
    ...s,
    resources: { ...s.resources },
    earnedRun: { ...s.earnedRun },
    earnedTotal: { ...s.earnedTotal },
    levels: { ...s.levels },
    flags: { ...s.flags },
    assign: { ...s.assign },
    plots: s.plots.map((p) => ({ ...p })),
    charms: { ...s.charms },
    stats: { ...s.stats },
  };
}

export function getRes(state: GameState, id: ResourceId): Num {
  return state.resources[id] ?? Num.ZERO;
}

export function getLevel(state: GameState, id: string): number {
  return state.levels[id] ?? 0;
}

/** Прибавить к счётчику статистики. */
export function bumpStat(state: GameState, id: string, by = 1): void {
  state.stats[id] = (state.stats[id] ?? 0) + by;
}

/** Начислить ресурс. Отрицательные суммы сюда не передаём — для трат есть spend(). */
export function gain(state: GameState, id: ResourceId, amount: NumLike): void {
  const a = Num.from(amount);
  if (a.isZero()) return;
  if (a.isNegative()) throw new RangeError(`gain(${id}): отрицательная сумма`);
  state.resources[id] = getRes(state, id).add(a);
  state.earnedRun[id] = (state.earnedRun[id] ?? Num.ZERO).add(a);
  state.earnedTotal[id] = (state.earnedTotal[id] ?? Num.ZERO).add(a);
}

export function canAfford(state: GameState, cost: Cost): boolean {
  for (const id of Object.keys(cost)) {
    if (getRes(state, id).lt(cost[id]!)) return false;
  }
  return true;
}

/** Списать цену целиком или ничего. Возвращает true, если хватило. */
export function spend(state: GameState, cost: Cost): boolean {
  if (!canAfford(state, cost)) return false;
  for (const id of Object.keys(cost)) {
    state.resources[id] = getRes(state, id).sub(cost[id]!);
  }
  return true;
}
