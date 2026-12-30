/**
 * Действия игрока. Каждое либо выполняется целиком, либо не меняет состояние и возвращает причину.
 * Время now — серверное, мс (ysdk.serverTime() через src/platform).
 */
import {
  CHARM_BY_ID,
  CROP_BY_ID,
  CONTENT,
  GENERATOR_BY_ID,
  JOB_BY_ID,
  TIER_BY_NO,
  UPGRADE_BY_ID,
  WORKER_BY_ID,
  type Price,
  type Requirement,
  type ResId,
} from '../content/index.ts';
import { costAt, costOfBulk, quoteBuy, type BuyMode, type BuyQuote } from './economy.ts';
import { collectMods } from './mods.ts';
import { Num } from './num.ts';
import { cropSeconds, cropYield, plotCount, resourceRates, tapValue } from './production.ts';
import { bumpStat, canAfford, gain, getLevel, getRes, spend, type Cost, type GameState } from './state.ts';

/** Почему действие не выполнено — интерфейс показывает подсказку. */
export type Refusal = 'locked' | 'max' | 'money' | 'busy' | 'empty' | 'unripe' | 'unknown';
export type Outcome<T> = { ok: true; value: T } | { ok: false; why: Refusal };

const ok = <T>(value: T): Outcome<T> => ({ ok: true, value });
const no = <T>(why: Refusal): Outcome<T> => ({ ok: false, why });

/** Выполнено ли условие появления. */
export function meets(state: GameState, req: Requirement | undefined): boolean {
  if (!req) return true;
  if (req.tier !== undefined && state.tiers < req.tier) return false;
  for (const [id, lvl] of Object.entries(req.levels ?? {})) if (getLevel(state, id) < lvl) return false;
  for (const f of req.flags ?? []) if (!state.flags[f]) return false;
  return true;
}

/** Открыт ли объект: его ярус выращен и условие выполнено. */
export function isUnlocked(state: GameState, item: { tier: number; requires?: Requirement }): boolean {
  return state.tiers >= item.tier && meets(state, item.requires);
}

/** Цена покупки с учётом предела уровней. */
export function quote(state: GameState, price: Price, owned: number, mode: BuyMode, maxLevel = Infinity): BuyQuote {
  const left = maxLevel - owned;
  const q = quoteBuy(price.curve, owned, getRes(state, price.res), mode);
  if (q.count <= left) return q;
  const count = Math.max(left, 0);
  const cost = costOfBulk(price.curve, owned, count);
  return { count, cost, affordable: count > 0 && getRes(state, price.res).gte(cost) };
}

function payAndLevel(state: GameState, id: string, price: Price, q: BuyQuote): Outcome<number> {
  if (!q.affordable || q.count <= 0) return no('money');
  if (!spend(state, { [price.res]: q.cost })) return no('money');
  state.levels[id] = getLevel(state, id) + q.count;
  return ok(q.count);
}

// ——— Касание ———

/** Касание Сердца Древа: начисляет Живу, возвращает сколько — для всплывающего числа. */
export function tap(state: GameState, now: number): Num {
  const mods = collectMods(state, now);
  const value = tapValue(mods, resourceRates(state, mods).zhiva);
  gain(state, 'zhiva', value);
  bumpStat(state, 'taps');
  return value;
}

// ——— Покупки ———

export function buyGenerator(state: GameState, id: string, mode: BuyMode): Outcome<number> {
  const g = GENERATOR_BY_ID.get(id);
  if (!g) return no('unknown');
  if (!isUnlocked(state, g)) return no('locked');
  return payAndLevel(state, id, g.price, quote(state, g.price, getLevel(state, id), mode));
}

/** Улучшение или исследование. */
export function buyUpgrade(state: GameState, id: string, mode: BuyMode = 1, now = state.lastTickAt): Outcome<number> {
  const u = UPGRADE_BY_ID.get(id);
  if (!u) return no('unknown');
  if (!isUnlocked(state, u)) return no('locked');
  const owned = getLevel(state, id);
  if (owned >= u.maxLevel) return no('max');
  const r = payAndLevel(state, id, u.price, quote(state, u.price, owned, mode, u.maxLevel));
  if (r.ok) syncPlots(state, now);
  return r;
}

// ——— Домовята ———

export function freeWorkers(state: GameState, workerId: string): number {
  const w = WORKER_BY_ID.get(workerId);
  if (!w) return 0;
  const busy = w.jobs.reduce((sum, j) => sum + (state.assign[j.id] ?? 0), 0);
  return getLevel(state, workerId) - busy;
}

/** Нанять работников; новые встают на работу по умолчанию. */
export function hireWorker(state: GameState, id: string, mode: BuyMode): Outcome<number> {
  const w = WORKER_BY_ID.get(id);
  if (!w) return no('unknown');
  if (!isUnlocked(state, w)) return no('locked');
  const r = payAndLevel(state, id, w.price, quote(state, w.price, getLevel(state, id), mode));
  if (r.ok) state.assign[w.defaultJob] = (state.assign[w.defaultJob] ?? 0) + r.value;
  return r;
}

/** Поставить на работу ровно n работников (берутся из свободных; лишние становятся свободными). */
export function setJob(state: GameState, jobId: string, n: number): Outcome<number> {
  const job = JOB_BY_ID.get(jobId);
  const worker = CONTENT.workers.find((w) => w.jobs.some((j) => j.id === jobId));
  if (!job || !worker) return no('unknown');
  if (state.tiers < job.tier) return no('locked');
  const current = state.assign[jobId] ?? 0;
  const target = Math.max(0, Math.min(Math.floor(n), current + freeWorkers(state, worker.id)));
  state.assign[jobId] = target;
  return ok(target);
}

/** Перевести n работников с одной работы на другую. */
export function moveWorkers(state: GameState, fromJob: string, toJob: string, n: number): Outcome<number> {
  const from = state.assign[fromJob] ?? 0;
  const k = Math.min(Math.floor(n), from);
  if (k <= 0) return no('empty');
  if (!JOB_BY_ID.has(toJob)) return no('unknown');
  if (state.tiers < JOB_BY_ID.get(toJob)!.tier) return no('locked');
  state.assign[fromJob] = from - k;
  state.assign[toJob] = (state.assign[toJob] ?? 0) + k;
  return ok(k);
}

// ——— Ярусы ———

/** Цена следующего яруса или null, если дальше расти некуда (или ярус ещё не сделан). */
export function nextTierCost(state: GameState): Cost | null {
  const next = TIER_BY_NO.get(state.tiers + 1);
  if (!next || !next.available) return null;
  return next.growCost as Cost;
}

export function growTier(state: GameState, now: number): Outcome<number> {
  const next = TIER_BY_NO.get(state.tiers + 1);
  if (!next || !next.available) return no('max');
  if (!meets(state, next.requires)) return no('locked');
  if (!spend(state, next.growCost as Cost)) return no('money');
  state.tiers = next.no;
  syncPlots(state, now);
  return ok(next.no);
}

// ——— Поляна ———

/** Довести число грядок до положенного (после яруса 3 и покупки грядок). */
export function syncPlots(state: GameState, now: number): void {
  const want = plotCount(state, collectMods(state, now));
  while (state.plots.length < want) state.plots.push({ crop: null, plantedAt: 0 });
}

export function plant(state: GameState, plot: number, cropId: string, now: number): Outcome<string> {
  const c = CROP_BY_ID.get(cropId);
  const p = state.plots[plot];
  if (!c || !p) return no('unknown');
  if (!isUnlocked(state, c)) return no('locked');
  if (p.crop) return no('busy');
  if (!spend(state, c.seedCost as Cost)) return no('money');
  p.crop = cropId;
  p.plantedAt = now;
  return ok(cropId);
}

/** Сколько секунд осталось до созревания (0 — пора собирать, null — пусто). */
export function plotTimeLeft(state: GameState, plot: number, now: number): number | null {
  const p = state.plots[plot];
  if (!p?.crop) return null;
  const total = cropSeconds(collectMods(state, now), p.crop);
  return Math.max(0, total - (now - p.plantedAt) / 1000);
}

/** Собрать урожай. replant — сразу посадить то же самое. */
export function harvest(
  state: GameState,
  plot: number,
  now: number,
  replant = false,
): Outcome<Partial<Record<ResId, Num>>> {
  const p = state.plots[plot];
  if (!p) return no('unknown');
  if (!p.crop) return no('empty');
  const left = plotTimeLeft(state, plot, now);
  if (left === null || left > 0) return no('unripe');
  const crop = p.crop;
  const got = cropYield(collectMods(state, now), crop);
  for (const [res, amount] of Object.entries(got) as [ResId, Num][]) gain(state, res, amount);
  bumpStat(state, 'harvests');
  p.crop = null;
  p.plantedAt = 0;
  if (replant) plant(state, plot, crop, now);
  return ok(got);
}

// ——— Обереги ———

/** Цена следующего оберега: дорожает с каждой покупкой за цикл. */
export function charmCost(state: GameState, id: string): Num {
  const c = CHARM_BY_ID.get(id);
  if (!c) throw new RangeError(`нет оберега ${id}`);
  return costAt(c.price.curve, getLevel(state, id));
}

export function buyCharm(state: GameState, id: string, now: number): Outcome<number> {
  const c = CHARM_BY_ID.get(id);
  if (!c) return no('unknown');
  if (!isUnlocked(state, c)) return no('locked');
  const until = Math.max(now, state.charms[id] ?? 0);
  const cap = now + c.seconds * c.maxStack * 1000;
  if (until + c.seconds * 1000 > cap) return no('max');
  const cost = { [c.price.res]: charmCost(state, id) };
  if (!canAfford(state, cost) || !spend(state, cost)) return no('money');
  state.levels[id] = getLevel(state, id) + 1;
  state.charms[id] = until + c.seconds * 1000;
  return ok(state.charms[id]);
}
