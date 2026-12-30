/**
 * Точка входа данных игры: все списки и быстрый поиск по id.
 * Новые главы добавляются сюда же (chapter2.ts и т. д.), id во всей игре уникальны.
 */
import { CHARMS, CROPS, GENERATORS, RESEARCH, RESOURCES, TIERS, UPGRADES, WORKERS } from './chapter1.ts';
import type {
  CharmDef,
  CropDef,
  GeneratorDef,
  JobDef,
  Requirement,
  ResId,
  ResourceDef,
  TierDef,
  TierNo,
  UpgradeDef,
  WorkerDef,
} from './types.ts';

export * from './types.ts';
export * from './balance.ts';

/** Вид объекта — он же префикс ключей текста: `gen.svetlyachok.name`. */
export type ItemKind = 'res' | 'tier' | 'gen' | 'upg' | 'rsch' | 'wrk' | 'job' | 'crop' | 'charm';

export interface ItemRef {
  readonly kind: ItemKind;
  readonly id: string;
  readonly tier: TierNo | 0;
  readonly requires?: Requirement;
}

const JOBS: readonly JobDef[] = WORKERS.flatMap((w) => w.jobs);

export const CONTENT = {
  resources: RESOURCES,
  tiers: TIERS,
  generators: GENERATORS,
  workers: WORKERS,
  jobs: JOBS,
  upgrades: UPGRADES,
  research: RESEARCH,
  crops: CROPS,
  charms: CHARMS,
} as const;

/** Все объекты одним списком — для проверок, поиска и ключей текста. */
export function allItems(): ItemRef[] {
  const out: ItemRef[] = [];
  const push = (kind: ItemKind, list: readonly { id: string; tier: TierNo | 0; requires?: Requirement }[]) => {
    for (const x of list) out.push(x.requires ? { kind, id: x.id, tier: x.tier, requires: x.requires } : { kind, id: x.id, tier: x.tier });
  };
  push('res', RESOURCES);
  push('tier', TIERS.map((t) => (t.requires ? { id: t.id, tier: t.no, requires: t.requires } : { id: t.id, tier: t.no })));
  push('gen', GENERATORS);
  push('wrk', WORKERS);
  push('job', JOBS);
  push('upg', UPGRADES);
  push('rsch', RESEARCH);
  push('crop', CROPS);
  push('charm', CHARMS);
  return out;
}

function index<T extends { id: string }>(list: readonly T[]): ReadonlyMap<string, T> {
  return new Map(list.map((x) => [x.id, x]));
}

export const RESOURCE_BY_ID: ReadonlyMap<string, ResourceDef> = index(RESOURCES);
export const GENERATOR_BY_ID: ReadonlyMap<string, GeneratorDef> = index(GENERATORS);
export const WORKER_BY_ID: ReadonlyMap<string, WorkerDef> = index(WORKERS);
export const JOB_BY_ID: ReadonlyMap<string, JobDef> = index(JOBS);
/** Улучшения и исследования вместе: у них общий вид данных и общее место в state.levels. */
export const UPGRADE_BY_ID: ReadonlyMap<string, UpgradeDef> = index([...UPGRADES, ...RESEARCH]);
export const CROP_BY_ID: ReadonlyMap<string, CropDef> = index(CROPS);
export const CHARM_BY_ID: ReadonlyMap<string, CharmDef> = index(CHARMS);
export const TIER_BY_NO: ReadonlyMap<number, TierDef> = new Map(TIERS.map((t) => [t.no, t]));

/** Ключ текста объекта: textKey('gen', 'svetlyachok') → 'gen.svetlyachok.name'. */
export function textKey(kind: ItemKind, id: string, field: 'name' | 'desc' = 'name'): string {
  return `${kind}.${id}.${field}`;
}

/** У каких видов есть описание (desc), а не только название. */
export const KINDS_WITH_DESC: ReadonlySet<ItemKind> = new Set(['gen', 'upg', 'rsch', 'job', 'charm']);

export function isResId(id: string): id is ResId {
  return RESOURCE_BY_ID.has(id);
}
