/**
 * Типы данных игры. Здесь только форма данных: сами ресурсы, помощники и улучшения — в соседних файлах,
 * правила их применения — в src/core. Тексты — в src/i18n по ключам `<вид>.<id>.name` и `<вид>.<id>.desc`.
 */
import type { CostCurve } from '../core/economy.ts';

/** Ресурсы. Порядок — как в верхней панели. */
export const RESOURCE_IDS = ['zhiva', 'skazy', 'dary', 'kolca', 'samocvety'] as const;
export type ResId = (typeof RESOURCE_IDS)[number];

/**
 * Номер яруса: 1 — Сердце Древа, 2 — Берестяная светлица, 3 — Лешья поляна, 4 — Богатырская застава, 5 — Зимовье.
 * У любого объекта `tier` — ярус, с выращиванием которого объект появляется в игре.
 */
export type TierNo = 1 | 2 | 3 | 4 | 5;

/**
 * Что усиливает эффект.
 * - `gen:<id>` — производство одного генератора;
 * - `res:<id>` — всё производство ресурса: генераторы, работы домовят, урожай;
 * - `tap` — Жива за касание;
 * - `tap:rate` — доля Живы в секунду, которая добавляется к каждому касанию (op `add`, 0.02 = 2 %);
 * - `job:<id>` — сила одной работы домовят;
 * - `crop:yield` — урожай поляны; `crop:speed` — скорость созревания (время делится на множитель);
 * - `offline:cap` — предел дохода в отсутствие игрока, часы (op `add`);
 * - `plots` — число грядок (op `add`).
 */
export type Target =
  | `gen:${string}`
  | `res:${string}`
  | 'tap'
  | 'tap:rate'
  | `job:${string}`
  | 'crop:yield'
  | 'crop:speed'
  | 'offline:cap'
  | 'plots';

/**
 * Как эффект складывается с другими на той же цели:
 * итог = (база + Σadd) · (1 + Σpct) · Πmul.
 * Для уровневых улучшений add и pct умножаются на уровень, mul возводится в степень уровня.
 */
export type EffectOp = 'add' | 'pct' | 'mul';

export interface Effect {
  readonly target: Target;
  readonly op: EffectOp;
  readonly value: number;
}

/** Условие появления. Все поля необязательны и проверяются вместе (И). */
export interface Requirement {
  /** Сколько ярусов должно быть выращено. */
  readonly tier?: TierNo;
  /** Минимальные уровни других объектов: { skaz_zharcvet: 1 }. */
  readonly levels?: Readonly<Record<string, number>>;
  /** Разовые флаги из состояния игры (обучение, победа над пеленой). */
  readonly flags?: readonly string[];
}

/** Цена в одном ресурсе по кривой base · growth^уровень. */
export interface Price {
  readonly res: ResId;
  readonly curve: CostCurve;
}

export interface ResourceDef {
  readonly id: ResId;
  /** Ярус, на котором ресурс появляется. 0 — не привязан к ярусам (самоцветы). */
  readonly tier: TierNo | 0;
  /** main — основная валюта цикла; tier — валюта яруса; prestige — переживает Зимовье; premium — самоцветы. */
  readonly kind: 'main' | 'tier' | 'prestige' | 'premium';
  /** Сбрасывается ли при Зимовье (престиже). */
  readonly resetOnPrestige: boolean;
  /** Токен палитры из src/ui/palette.ts для иконки и всплывающих чисел. */
  readonly color: string;
}

/** Генератор: покупается штуками, каждая штука производит ресурс в секунду. */
export interface GeneratorDef {
  readonly id: string;
  readonly tier: TierNo;
  readonly produces: ResId;
  /** Единиц ресурса в секунду от одной штуки без бонусов. */
  readonly rate: number;
  readonly price: Price;
  readonly requires?: Requirement;
}

/** Улучшение или исследование. maxLevel 1 — разовое, Infinity — без предела. */
export interface UpgradeDef {
  readonly id: string;
  readonly tier: TierNo;
  readonly price: Price;
  readonly maxLevel: number;
  readonly effects: readonly Effect[];
  readonly requires?: Requirement;
}

/** Работа для домовят. Эффекты и производство — на одного домовёнка. */
export interface JobDef {
  readonly id: string;
  readonly tier: TierNo;
  /** Что даёт один домовёнок на этой работе. */
  readonly produces?: { readonly res: ResId; readonly rate: number };
  readonly effects?: readonly Effect[];
}

/** Работники, которых игрок распределяет между работами. */
export interface WorkerDef {
  readonly id: string;
  readonly tier: TierNo;
  readonly price: Price;
  /** Куда встаёт новый работник. */
  readonly defaultJob: string;
  readonly jobs: readonly JobDef[];
}

/** Посадка на поляне: созревает за время, урожай собирается касанием. */
export interface CropDef {
  readonly id: string;
  readonly tier: TierNo;
  readonly growSeconds: number;
  /** Урожай без бонусов. */
  readonly yield: Readonly<Partial<Record<ResId, number>>>;
  /** Цена посадки (может быть пустой — бесплатно). */
  readonly seedCost: Readonly<Partial<Record<ResId, number>>>;
  readonly requires?: Requirement;
}

/** Оберег — временное усиление. Повторная покупка продлевает действие, но не дольше maxStack длительностей. */
export interface CharmDef {
  readonly id: string;
  readonly tier: TierNo;
  readonly seconds: number;
  readonly maxStack: number;
  /** Цена растёт с каждой покупкой за цикл: base · growth^покупок. */
  readonly price: Price;
  readonly effects: readonly Effect[];
}

/** Ярус Древа. */
export interface TierDef {
  readonly no: TierNo;
  readonly id: string;
  /** Цена выращивания (для первого яруса пустая). */
  readonly growCost: Readonly<Partial<Record<ResId, number>>>;
  readonly requires?: Requirement;
  /** false — ярус есть в данных, но ещё не сделан (показываем «скоро»). */
  readonly available: boolean;
}
