/**
 * Производство: сколько чего в секунду, сколько даёт касание, урожай и время созревания.
 * Только чтение состояния — изменяют его actions.ts и tickEconomy().
 */
import {
  CONTENT,
  CROP_BY_ID,
  GENERATOR_BY_ID,
  MAX_PLOTS,
  MILESTONE_MULT,
  MILESTONES,
  OFFLINE_BASE_HOURS,
  OFFLINE_MAX_HOURS,
  RESOURCE_BY_ID,
  RESOURCE_IDS,
  START_PLOTS,
  TAP_BASE,
  type ResId,
} from '../content/index.ts';
import { collectMods, jobStrength, type Mods } from './mods.ts';
import { Num } from './num.ts';
import { gain, getLevel, type GameState } from './state.ts';

export type Rates = Record<ResId, Num>;

/** Сколько отметок (10, 25, 50…) пройдено при count штуках. */
export function milestonesReached(count: number): number {
  let k = 0;
  for (const m of MILESTONES) if (count >= m) k++;
  return k;
}

/** Следующая отметка после count штук или null, если пройдены все. */
export function nextMilestone(count: number): number | null {
  for (const m of MILESTONES) if (count < m) return m;
  return null;
}

/** Производство одного генератора в секунду со всеми бонусами. */
export function generatorRate(state: GameState, mods: Mods, id: string): Num {
  const g = GENERATOR_BY_ID.get(id);
  if (!g) throw new RangeError(`нет генератора ${id}`);
  const count = getLevel(state, id);
  if (count <= 0) return Num.ZERO;
  return Num.from(g.rate * count)
    .mul(Num.from(MILESTONE_MULT).pow(milestonesReached(count)))
    .mul(mods.factor(`gen:${id}`))
    .mul(mods.factor(`res:${g.produces}`));
}

/** Производство всех ресурсов в секунду: генераторы и работы домовят. */
export function resourceRates(state: GameState, mods: Mods): Rates {
  const out = {} as Rates;
  for (const r of RESOURCE_IDS) out[r] = Num.ZERO;
  for (const g of CONTENT.generators) {
    if (getLevel(state, g.id) > 0) out[g.produces] = out[g.produces].add(generatorRate(state, mods, g.id));
  }
  for (const j of CONTENT.jobs) {
    const n = state.assign[j.id] ?? 0;
    if (n <= 0 || !j.produces) continue;
    const res = j.produces.res;
    const rate = Num.from(j.produces.rate * n * jobStrength(mods, j.id)).mul(mods.factor(`res:${res}`));
    out[res] = out[res].add(rate);
  }
  return out;
}

/** Жива за касание: база с бонусами плюс доля Живы в секунду. */
export function tapValue(mods: Mods, zhivaPerSecond: Num): Num {
  const base = Num.from(TAP_BASE).mul(mods.factor('tap'));
  const share = mods.added('tap:rate');
  return share > 0 ? base.add(zhivaPerSecond.mul(share)) : base;
}

/** Сколько часов копится доход в отсутствие игрока. */
export function offlineCapHours(mods: Mods): number {
  return Math.min(mods.value('offline:cap', OFFLINE_BASE_HOURS), OFFLINE_MAX_HOURS);
}

/** Сколько грядок должно быть при текущих улучшениях (0 до яруса 3). */
export function plotCount(state: GameState, mods: Mods): number {
  const polyana = CONTENT.crops[0]?.tier ?? 3;
  if (state.tiers < polyana) return 0;
  return Math.min(Math.floor(mods.value('plots', START_PLOTS)), MAX_PLOTS);
}

/** Время созревания посадки, с. */
export function cropSeconds(mods: Mods, cropId: string): number {
  const c = CROP_BY_ID.get(cropId);
  if (!c) throw new RangeError(`нет посадки ${cropId}`);
  return c.growSeconds / mods.value('crop:speed', 1);
}

/** Урожай посадки со всеми бонусами. Самоцветы не умножаются: это премиум-валюта. */
export function cropYield(mods: Mods, cropId: string): Partial<Record<ResId, Num>> {
  const c = CROP_BY_ID.get(cropId);
  if (!c) throw new RangeError(`нет посадки ${cropId}`);
  const out: Partial<Record<ResId, Num>> = {};
  for (const [res, amount] of Object.entries(c.yield) as [ResId, number][]) {
    if (RESOURCE_BY_ID.get(res)?.kind === 'premium') {
      out[res] = Num.from(amount);
      continue;
    }
    out[res] = Num.from(amount).mul(mods.factor('crop:yield')).mul(mods.factor(`res:${res}`)).floor();
  }
  return out;
}

/**
 * Шаг экономики: начислить производство за dt секунд и убрать истёкшие обереги.
 * now — серверное время конца шага, мс. Возвращает скорости — интерфейсу для счётчиков.
 */
export function tickEconomy(state: GameState, dt: number, now: number): Rates {
  for (const id of Object.keys(state.charms)) if (state.charms[id]! <= now) delete state.charms[id];
  const mods = collectMods(state, now);
  const rates = resourceRates(state, mods);
  for (const r of RESOURCE_IDS) if (!rates[r].isZero()) gain(state, r, rates[r].mul(dt));
  state.playSeconds += dt;
  state.lastTickAt = now;
  return rates;
}
