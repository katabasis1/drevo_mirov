/**
 * Схема сохранения: GameState ⇄ обычный JSON.
 *
 * Num хранится строкой ("1.5e300"), всё остальное — как есть. Чтение (fromSaveData) никогда
 * не верит данным: каждое поле проверяется, испорченное заменяется значением по умолчанию,
 * а замечание попадает в issues. Так одно битое поле не стирает весь прогресс.
 *
 * Меняете GameState — меняйте и эту схему, поднимайте SAVE_VERSION и пишите миграцию
 * (src/save/migrations.ts) вместе с тестом.
 */
import { CONTENT } from '../content/index.ts';
import { Num } from '../core/num.ts';
import { createState, type GameState, type PlotState } from '../core/state.ts';
import { SAVE_VERSION } from '../core/version.ts';
import { SaveError } from './errors.ts';

/** Сохранение текущей версии в виде JSON. */
export interface SaveData {
  version: number;
  createdAt: number;
  lastTickAt: number;
  playSeconds: number;
  resources: Record<string, string>;
  earnedRun: Record<string, string>;
  earnedTotal: Record<string, string>;
  levels: Record<string, number>;
  tiers: number;
  flags: Record<string, boolean>;
  assign: Record<string, number>;
  plots: { crop: string | null; plantedAt: number }[];
  charms: Record<string, number>;
  stats: Record<string, number>;
}

/** Самый высокий ярус в данных игры. */
const MAX_TIER = Math.max(...CONTENT.tiers.map((t) => t.no));

/** Длина id в сохранении. Длиннее — точно мусор. */
const MAX_ID = 64;
/** Сколько ключей в одном словаре читаем. Защита от раздутых или подделанных данных. */
const MAX_KEYS = 2000;
const MAX_PLOTS = 64;

export function toSaveData(s: GameState): SaveData {
  return {
    version: SAVE_VERSION,
    createdAt: s.createdAt,
    lastTickAt: s.lastTickAt,
    playSeconds: s.playSeconds,
    resources: numsOut(s.resources),
    earnedRun: numsOut(s.earnedRun),
    earnedTotal: numsOut(s.earnedTotal),
    levels: { ...s.levels },
    tiers: s.tiers,
    flags: { ...s.flags },
    assign: { ...s.assign },
    plots: s.plots.map((p) => ({ crop: p.crop, plantedAt: p.plantedAt })),
    charms: { ...s.charms },
    stats: { ...s.stats },
  };
}

export interface ReadResult {
  state: GameState;
  /** Что пришлось исправить. Пусто — сохранение целое. */
  issues: string[];
}

/**
 * Разбор сохранения текущей версии (после миграций).
 * Бросает SaveError('format'), только если это вообще не сохранение: не объект или нет версии.
 */
export function fromSaveData(raw: unknown): ReadResult {
  if (!isRecord(raw)) throw new SaveError('format', 'сохранение — не объект');
  if (raw['version'] !== SAVE_VERSION) {
    throw new SaveError('format', `ожидалась версия ${SAVE_VERSION}, пришла ${String(raw['version'])}`);
  }
  const issues: string[] = [];
  const r = new Reader(issues);

  const createdAt = r.time(raw, 'createdAt', 0);
  const s = createState(createdAt);
  s.lastTickAt = r.time(raw, 'lastTickAt', createdAt);
  if (s.lastTickAt < s.createdAt) {
    issues.push('lastTickAt раньше createdAt');
    s.createdAt = s.lastTickAt;
  }
  s.playSeconds = r.number(raw, 'playSeconds', 0, 0, Number.MAX_SAFE_INTEGER);
  s.resources = r.nums(raw, 'resources');
  s.earnedRun = r.nums(raw, 'earnedRun');
  s.earnedTotal = r.nums(raw, 'earnedTotal');
  s.levels = r.counts(raw, 'levels');
  s.tiers = Math.round(r.number(raw, 'tiers', 1, 1, MAX_TIER));
  s.flags = r.flags(raw, 'flags');
  s.assign = r.counts(raw, 'assign');
  s.plots = r.plots(raw, 'plots');
  s.charms = r.times(raw, 'charms');
  s.stats = r.stats(raw, 'stats');
  return { state: s, issues };
}

function numsOut(src: Record<string, Num>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of Object.keys(src)) out[id] = src[id]!.toString();
  return out;
}

export function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function isId(k: string): boolean {
  return k.length > 0 && k.length <= MAX_ID && k !== '__proto__' && k !== 'constructor' && k !== 'prototype';
}

/** Проверки полей с записью замечаний. */
class Reader {
  private readonly issues: string[];

  constructor(issues: string[]) {
    this.issues = issues;
  }

  private note(msg: string): void {
    if (this.issues.length < 50) this.issues.push(msg);
  }

  number(o: Record<string, unknown>, key: string, def: number, min: number, max: number): number {
    const v = o[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      if (v !== undefined) this.note(`${key}: не число`);
      else this.note(`${key}: нет поля`);
      return def;
    }
    if (v < min || v > max) {
      this.note(`${key}: ${v} вне [${min}, ${max}]`);
      return Math.min(max, Math.max(min, v));
    }
    return v;
  }

  time(o: Record<string, unknown>, key: string, def: number): number {
    return this.number(o, key, def, 0, 8.64e15);
  }

  /** Словарь из поля: без него, с мусором или прототипом — пустой. */
  private dict(o: Record<string, unknown>, key: string): [string, unknown][] {
    const v = o[key];
    if (v === undefined) {
      this.note(`${key}: нет поля`);
      return [];
    }
    if (!isRecord(v)) {
      this.note(`${key}: не словарь`);
      return [];
    }
    const entries = Object.entries(v);
    if (entries.length > MAX_KEYS) this.note(`${key}: больше ${MAX_KEYS} ключей, лишние отброшены`);
    return entries.slice(0, MAX_KEYS).filter(([k]) => {
      if (isId(k)) return true;
      this.note(`${key}: недопустимый id`);
      return false;
    });
  }

  nums(o: Record<string, unknown>, key: string): Record<string, Num> {
    const out: Record<string, Num> = {};
    for (const [id, v] of this.dict(o, key)) {
      const n = parseNum(v);
      if (n === null) this.note(`${key}.${id}: не число`);
      else if (n.isNegative()) this.note(`${key}.${id}: отрицательное`);
      else if (!n.isZero()) out[id] = n;
    }
    return out;
  }

  /** Уровни и работники: целые ≥ 0. */
  counts(o: Record<string, unknown>, key: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [id, v] of this.dict(o, key)) {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1e9) {
        if (v > 0) out[id] = v;
      } else this.note(`${key}.${id}: не целое ≥ 0`);
    }
    return out;
  }

  stats(o: Record<string, unknown>, key: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [id, v] of this.dict(o, key)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[id] = v;
      else this.note(`${key}.${id}: не число ≥ 0`);
    }
    return out;
  }

  times(o: Record<string, unknown>, key: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [id, v] of this.dict(o, key)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 8.64e15) out[id] = v;
      else this.note(`${key}.${id}: не время`);
    }
    return out;
  }

  flags(o: Record<string, unknown>, key: string): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const [id, v] of this.dict(o, key)) {
      if (v === true) out[id] = true;
      else if (v !== false) this.note(`${key}.${id}: не true/false`);
    }
    return out;
  }

  plots(o: Record<string, unknown>, key: string): PlotState[] {
    const v = o[key];
    if (v === undefined) {
      this.note(`${key}: нет поля`);
      return [];
    }
    if (!Array.isArray(v)) {
      this.note(`${key}: не список`);
      return [];
    }
    if (v.length > MAX_PLOTS) this.note(`${key}: больше ${MAX_PLOTS} грядок`);
    return v.slice(0, MAX_PLOTS).map((p: unknown, i): PlotState => {
      if (!isRecord(p)) {
        this.note(`${key}[${i}]: не объект`);
        return { crop: null, plantedAt: 0 };
      }
      const crop = p['crop'];
      const at = p['plantedAt'];
      const okCrop = crop === null || (typeof crop === 'string' && isId(crop));
      const okAt = typeof at === 'number' && Number.isFinite(at) && at >= 0;
      if (!okCrop || !okAt) {
        this.note(`${key}[${i}]: испорчена, грядка очищена`);
        return { crop: null, plantedAt: 0 };
      }
      return { crop, plantedAt: crop === null ? 0 : at };
    });
  }
}

function parseNum(v: unknown): Num | null {
  try {
    if (typeof v === 'string' && v.length <= 40) return Num.parse(v);
    if (typeof v === 'number' && Number.isFinite(v)) return Num.from(v);
  } catch {
    return null;
  }
  return null;
}
