/**
 * Глава 1 «Явь»: ярусы 1–3 полностью, 4–5 — заготовки (available: false, делаются в S6).
 * Баланс свой, первый проход. Подгоняется симулятором; при правке чисел — запуск tests/content.test.ts.
 */
import type {
  CharmDef,
  CropDef,
  GeneratorDef,
  ResourceDef,
  TierDef,
  UpgradeDef,
  WorkerDef,
} from './types.ts';

export const RESOURCES: readonly ResourceDef[] = [
  { id: 'zhiva', tier: 1, kind: 'main', resetOnPrestige: true, color: 'zhiva-500' },
  { id: 'skazy', tier: 2, kind: 'tier', resetOnPrestige: true, color: 'verm-500' },
  { id: 'dary', tier: 3, kind: 'tier', resetOnPrestige: true, color: 'green-500' },
  { id: 'kolca', tier: 5, kind: 'prestige', resetOnPrestige: false, color: 'gold-500' },
  { id: 'samocvety', tier: 0, kind: 'premium', resetOnPrestige: false, color: 'teal-400' },
];

export const TIERS: readonly TierDef[] = [
  { no: 1, id: 'serdce', growCost: {}, available: true },
  { no: 2, id: 'svetlica', growCost: { zhiva: 10_000 }, available: true },
  { no: 3, id: 'polyana', growCost: { zhiva: 2e6, skazy: 4_000 }, available: true },
  { no: 4, id: 'zastava', growCost: { zhiva: 2e8, skazy: 75_000, dary: 25_000 }, available: false },
  { no: 5, id: 'zimovye', growCost: { zhiva: 1e9 }, requires: { flags: ['veil_broken'] }, available: false },
];

/** Генераторы Живы. Внутри яруса: дороже — сильнее, но выгода на единицу цены ниже. */
export const GENERATORS: readonly GeneratorDef[] = [
  { id: 'svetlyachok', tier: 1, produces: 'zhiva', rate: 0.5, price: { res: 'zhiva', curve: { base: 10, growth: 1.15 } } },
  { id: 'rodnichok', tier: 1, produces: 'zhiva', rate: 4, price: { res: 'zhiva', curve: { base: 200, growth: 1.16 } } },
  { id: 'luchik', tier: 1, produces: 'zhiva', rate: 28, price: { res: 'zhiva', curve: { base: 3_500, growth: 1.17 } } },
  { id: 'kolodec', tier: 3, produces: 'zhiva', rate: 270, price: { res: 'zhiva', curve: { base: 80_000, growth: 1.18 } } },
];

/** Домовята: нанимаются за Живу, распределяются между работами. */
export const WORKERS: readonly WorkerDef[] = [
  {
    id: 'domovyonok',
    tier: 2,
    price: { res: 'zhiva', curve: { base: 500, growth: 1.3 } },
    defaultJob: 'scribe',
    jobs: [
      { id: 'heart', tier: 2, effects: [{ target: 'res:zhiva', op: 'pct', value: 0.03 }] },
      { id: 'scribe', tier: 2, produces: { res: 'skazy', rate: 0.2 } },
      { id: 'garden', tier: 3, effects: [{ target: 'crop:yield', op: 'pct', value: 0.1 }] },
    ],
  },
];

/** Улучшения за Живу и Дары леса. */
export const UPGRADES: readonly UpgradeDef[] = [
  // Ярус 1 — Сердце Древа
  { id: 'teplye_ladoni', tier: 1, maxLevel: 1, price: { res: 'zhiva', curve: { base: 30, growth: 1 } },
    effects: [{ target: 'tap', op: 'mul', value: 2 }] },
  { id: 'roj', tier: 1, maxLevel: 1, price: { res: 'zhiva', curve: { base: 300, growth: 1 } },
    effects: [{ target: 'gen:svetlyachok', op: 'mul', value: 2 }], requires: { levels: { svetlyachok: 10 } } },
  { id: 'silnye_ladoni', tier: 1, maxLevel: 1, price: { res: 'zhiva', curve: { base: 2_000, growth: 1 } },
    effects: [{ target: 'tap', op: 'mul', value: 2 }], requires: { levels: { teplye_ladoni: 1 } } },
  { id: 'zvonkiy_rodnik', tier: 1, maxLevel: 1, price: { res: 'zhiva', curve: { base: 3_000, growth: 1 } },
    effects: [{ target: 'gen:rodnichok', op: 'mul', value: 2 }], requires: { levels: { rodnichok: 10 } } },
  { id: 'otklik_serdca', tier: 1, maxLevel: 1, price: { res: 'zhiva', curve: { base: 6_000, growth: 1 } },
    effects: [{ target: 'tap:rate', op: 'add', value: 0.03 }], requires: { levels: { silnye_ladoni: 1 } } },
  { id: 'poludenniy_luch', tier: 1, maxLevel: 1, price: { res: 'zhiva', curve: { base: 30_000, growth: 1 } },
    effects: [{ target: 'gen:luchik', op: 'mul', value: 2 }], requires: { levels: { luchik: 10 } } },
  { id: 'bolshoy_roj', tier: 1, maxLevel: 1, price: { res: 'zhiva', curve: { base: 50_000, growth: 1 } },
    effects: [{ target: 'gen:svetlyachok', op: 'mul', value: 3 }], requires: { levels: { svetlyachok: 50, roj: 1 } } },
  // Ярус 2 — Берестяная светлица
  { id: 'luchina', tier: 2, maxLevel: 1, price: { res: 'zhiva', curve: { base: 25_000, growth: 1 } },
    effects: [{ target: 'job:scribe', op: 'mul', value: 2 }] },
  { id: 'pech', tier: 2, maxLevel: 1, price: { res: 'zhiva', curve: { base: 80_000, growth: 1 } },
    effects: [{ target: 'job:heart', op: 'mul', value: 2 }] },
  { id: 'bodroe_serdce', tier: 2, maxLevel: 1, price: { res: 'zhiva', curve: { base: 120_000, growth: 1 } },
    effects: [{ target: 'res:zhiva', op: 'mul', value: 1.5 }] },
  // Ярус 3 — Лешья поляна
  { id: 'glubokiy_kolodec', tier: 3, maxLevel: 1, price: { res: 'zhiva', curve: { base: 600_000, growth: 1 } },
    effects: [{ target: 'gen:kolodec', op: 'mul', value: 2 }], requires: { levels: { kolodec: 10 } } },
  { id: 'gryadka', tier: 3, maxLevel: 4, price: { res: 'dary', curve: { base: 40, growth: 3 } },
    effects: [{ target: 'plots', op: 'add', value: 1 }] },
  { id: 'moh', tier: 3, maxLevel: 1, price: { res: 'dary', curve: { base: 150, growth: 1 } },
    effects: [{ target: 'crop:yield', op: 'mul', value: 1.5 }] },
  { id: 'dar_leshego', tier: 3, maxLevel: 1, price: { res: 'dary', curve: { base: 600, growth: 1 } },
    effects: [{ target: 'res:zhiva', op: 'mul', value: 2 }] },
];

/** Исследования за Сказы. Уровневые: add/pct умножаются на уровень, mul возводится в степень. */
export const RESEARCH: readonly UpgradeDef[] = [
  { id: 'skaz_voda', tier: 2, maxLevel: 25, price: { res: 'skazy', curve: { base: 6, growth: 1.7 } },
    effects: [{ target: 'res:zhiva', op: 'pct', value: 0.1 }] },
  { id: 'skaz_kasanie', tier: 2, maxLevel: 15, price: { res: 'skazy', curve: { base: 4, growth: 1.7 } },
    effects: [{ target: 'tap', op: 'pct', value: 0.25 }] },
  { id: 'skaz_domovoy', tier: 2, maxLevel: 20, price: { res: 'skazy', curve: { base: 10, growth: 1.7 } },
    effects: [{ target: 'job:scribe', op: 'pct', value: 0.2 }] },
  { id: 'skaz_svetlyachki', tier: 2, maxLevel: 5, price: { res: 'skazy', curve: { base: 30, growth: 2.5 } },
    effects: [{ target: 'gen:svetlyachok', op: 'mul', value: 1.5 }] },
  { id: 'skaz_son', tier: 2, maxLevel: 6, price: { res: 'skazy', curve: { base: 30, growth: 2.3 } },
    effects: [{ target: 'offline:cap', op: 'add', value: 1 }] },
  { id: 'skaz_les', tier: 3, maxLevel: 5, price: { res: 'skazy', curve: { base: 60, growth: 1.9 } },
    effects: [{ target: 'crop:speed', op: 'pct', value: 0.1 }] },
  { id: 'skaz_leshiy', tier: 3, maxLevel: 15, price: { res: 'skazy', curve: { base: 80, growth: 1.6 } },
    effects: [{ target: 'res:dary', op: 'pct', value: 0.25 }] },
  // Открывает посадку Жар-цвета (см. CROPS), своего эффекта нет.
  { id: 'skaz_zharcvet', tier: 3, maxLevel: 1, price: { res: 'skazy', curve: { base: 400, growth: 1 } }, effects: [] },
];

/** Посадки. Чем дольше растёт, тем выгоднее в час: так долгие посадки перед уходом окупаются. */
export const CROPS: readonly CropDef[] = [
  { id: 'zemlyanika', tier: 3, growSeconds: 30, yield: { dary: 3 }, seedCost: {} },
  { id: 'boroviki', tier: 3, growSeconds: 300, yield: { dary: 40 }, seedCost: {} },
  { id: 'repka', tier: 3, growSeconds: 1_800, yield: { dary: 300 }, seedCost: {} },
  { id: 'zhar_cvet', tier: 3, growSeconds: 7_200, yield: { dary: 1_300, samocvety: 1 }, seedCost: {},
    requires: { levels: { skaz_zharcvet: 1 } } },
];

/** Обереги за Дары леса — временные усиления. */
export const CHARMS: readonly CharmDef[] = [
  { id: 'perun', tier: 3, seconds: 120, maxStack: 3, price: { res: 'dary', curve: { base: 10, growth: 1.1 } },
    effects: [{ target: 'tap', op: 'mul', value: 5 }] },
  { id: 'yarilo', tier: 3, seconds: 600, maxStack: 3, price: { res: 'dary', curve: { base: 30, growth: 1.12 } },
    effects: [{ target: 'res:zhiva', op: 'mul', value: 2 }] },
  { id: 'veles', tier: 3, seconds: 600, maxStack: 3, price: { res: 'dary', curve: { base: 40, growth: 1.12 } },
    effects: [{ target: 'res:skazy', op: 'mul', value: 2 }] },
  { id: 'makosh', tier: 3, seconds: 900, maxStack: 3, price: { res: 'dary', curve: { base: 25, growth: 1.12 } },
    effects: [{ target: 'crop:yield', op: 'mul', value: 2 }] },
];
