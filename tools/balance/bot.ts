/**
 * Бот темпа (S2.4.c): играет в ярусы 1–3 как разумный игрок и записывает, когда что случилось.
 * Чистая логика без Node API — её запускают и CLI (tools/balance/pace.ts), и тест tests/pace.test.ts.
 *
 * Как бот решает (цель — как можно раньше вырастить следующий ярус):
 * - касается Сердца с частотой из профиля игрока;
 * - первая покупка — светлячок, как поведёт обучение (S4.5);
 * - сажает на пустые грядки самую выгодную в секунду посадку, которая успеет созреть за «горизонт внимания»;
 * - для каждой покупки считает: сколько ждать денег на неё + сколько потом ждать ярус. Берёт покупку
 *   с наименьшей суммой, если она меньше, чем просто копить на ярус. Не хватает на лучшую — копит на неё;
 * - обереги действуют ограниченное время — это учитывается;
 * - домовят расставляет так, чтобы ярус наступил раньше.
 *
 * Полный симулятор с отчётом по всей главе — S4.6. Этот бот нужен, чтобы подогнать первые числа.
 */
import { CONTENT, TIER_BY_NO, type Price, type ResId } from '../../src/content/index.ts';
import {
  buyCharm,
  buyGenerator,
  buyUpgrade,
  charmCost,
  growTier,
  harvest,
  hireWorker,
  isUnlocked,
  moveWorkers,
  plant,
  plotTimeLeft,
  tap,
  type Outcome,
} from '../../src/core/actions.ts';
import { costAt } from '../../src/core/economy.ts';
import { collectMods } from '../../src/core/mods.ts';
import { cropSeconds, cropYield, resourceRates, tapValue, tickEconomy } from '../../src/core/production.ts';
import { cloneState, createState, gain, getLevel, getRes, type GameState } from '../../src/core/state.ts';

/** Профиль игрока. */
export interface Profile {
  readonly id: string;
  readonly title: string;
  /** Касаний в секунду в момент t (секунды от начала). */
  tapsPerSecond(t: number): number;
  /** Как часто игрок смотрит на экран и принимает решения, с. */
  readonly decideEvery: number;
  /** Самая долгая посадка, которую игрок готов ждать, с. */
  readonly cropHorizon: number;
}

export const PROFILES: Readonly<Record<'active' | 'normal' | 'lazy', Profile>> = {
  active: {
    id: 'active',
    title: 'Активный: 5 касаний/с всё время, решения каждую секунду',
    tapsPerSecond: () => 5,
    decideEvery: 1,
    cropHorizon: 300,
  },
  normal: {
    id: 'normal',
    title: 'Обычный: 3 касания/с первые 10 мин, потом 1/с; решения раз в 2 с',
    tapsPerSecond: (t) => (t < 600 ? 3 : 1),
    decideEvery: 2,
    cropHorizon: 300,
  },
  lazy: {
    id: 'lazy',
    title: 'Ленивый: 2 касания/с первые 2 мин, потом 0,3/с; решения раз в 10 с',
    tapsPerSecond: (t) => (t < 120 ? 2 : 0.3),
    decideEvery: 10,
    cropHorizon: 1_800,
  },
};

/** Что записываем. Ключи стабильны: на них опирается тест темпа. */
export type MilestoneId =
  | 'first_purchase'
  | 'first_helper'
  | 'first_upgrade'
  | 'first_worker'
  | 'first_research'
  | 'first_harvest'
  | 'tier2'
  | 'tier3'
  | 'tier4_ready'
  | `gen:${string}`;

export interface PaceEvent {
  readonly t: number;
  readonly what: string;
}

export interface PaceResult {
  readonly profile: string;
  /** Секунды от начала до события; нет ключа — не случилось за отведённое время. */
  readonly milestones: Partial<Record<MilestoneId, number>>;
  /** Лента покупок для отчёта. */
  readonly events: readonly PaceEvent[];
  /** Состояние в конце прогона. */
  readonly state: GameState;
  readonly seconds: number;
}

export interface PaceOptions {
  /** Предел прогона, с. По умолчанию 2 ч. */
  readonly maxSeconds?: number;
  /** На каком событии остановиться. По умолчанию — когда хватает на ярус 4. */
  readonly stopAt?: MilestoneId;
  /** Записывать ленту покупок (для отчёта). */
  readonly log?: boolean;
}

const T0 = 1_800_000_000_000;
const CURRENCIES: readonly ResId[] = ['zhiva', 'skazy', 'dary'];
/** Степень «мягкого максимума» в оценке времени до яруса. */
const SOFT_P = 6;

interface Candidate {
  readonly label: string;
  readonly res: ResId;
  readonly cost: number;
  readonly apply: (s: GameState, now: number) => Outcome<unknown>;
  /** Временное усиление: окупаться должно быстрее, чем действует. */
  readonly lastsSeconds?: number;
  readonly kind: 'gen' | 'upg' | 'rsch' | 'wrk' | 'charm';
}

/** Ближайший ярус после текущего, даже если он ещё не сделан (для прогноза яруса 4). */
function nextTier(state: GameState) {
  return TIER_BY_NO.get(state.tiers + 1) ?? null;
}

/** Самая выгодная посадка, которую игрок с этим профилем готов ждать. */
function bestCrop(state: GameState, now: number, horizon: number): string | null {
  const mods = collectMods(state, now);
  let best: string | null = null;
  let bestRate = 0;
  for (const c of CONTENT.crops) {
    if (!isUnlocked(state, c)) continue;
    const secs = cropSeconds(mods, c.id);
    if (secs > horizon) continue;
    const dary = cropYield(mods, c.id).dary?.toNumber() ?? 0;
    if (dary / secs > bestRate) {
      bestRate = dary / secs;
      best = c.id;
    }
  }
  return best;
}

/** Доход в секунду по ресурсам с учётом касаний и грядок (грядки — как будто всегда засажены лучшей посадкой). */
function incomes(state: GameState, now: number, profile: Profile, t: number): Record<ResId, number> {
  const mods = collectMods(state, now);
  const rates = resourceRates(state, mods);
  const out = {} as Record<ResId, number>;
  for (const r of Object.keys(rates) as ResId[]) out[r] = rates[r].toNumber();
  out.zhiva += profile.tapsPerSecond(t) * tapValue(mods, rates.zhiva).toNumber();
  const crop = state.plots.length > 0 ? bestCrop(state, now, profile.cropHorizon) : null;
  if (crop) {
    const per = (cropYield(mods, crop).dary?.toNumber() ?? 0) / cropSeconds(mods, crop);
    out.dary += per * state.plots.length;
  }
  return out;
}

const priceAt = (p: Price, level: number): number => costAt(p.curve, level).toNumber();

function candidates(state: GameState): Candidate[] {
  const out: Candidate[] = [];
  for (const g of CONTENT.generators) {
    if (!isUnlocked(state, g)) continue;
    out.push({ label: g.id, kind: 'gen', res: g.price.res, cost: priceAt(g.price, getLevel(state, g.id)),
      apply: (s) => buyGenerator(s, g.id, 1) });
  }
  for (const [list, kind] of [[CONTENT.upgrades, 'upg'], [CONTENT.research, 'rsch']] as const) {
    for (const u of list) {
      const lvl = getLevel(state, u.id);
      if (!isUnlocked(state, u) || lvl >= u.maxLevel) continue;
      out.push({ label: u.id, kind, res: u.price.res, cost: priceAt(u.price, lvl),
        apply: (s, n) => buyUpgrade(s, u.id, 1, n) });
    }
  }
  for (const w of CONTENT.workers) {
    if (!isUnlocked(state, w)) continue;
    out.push({ label: w.id, kind: 'wrk', res: w.price.res, cost: priceAt(w.price, getLevel(state, w.id)),
      apply: (s) => hireWorker(s, w.id, 1) });
  }
  for (const c of CONTENT.charms) {
    if (!isUnlocked(state, c)) continue;
    out.push({ label: c.id, kind: 'charm', res: c.price.res, cost: charmCost(state, c.id).toNumber(),
      lastsSeconds: c.seconds, apply: (s, n) => buyCharm(s, c.id, n) });
  }
  return out;
}

/** Оценка расстановки: раньше ярус — лучше; при равенстве — больше Живы. */
function arrangementScore(state: GameState, now: number, profile: Profile, t: number): number {
  const toTier = secondsToTier(state, now, profile, t);
  const zhiva = incomes(state, now, profile, t).zhiva;
  return Number.isFinite(toTier) ? toTier - zhiva * 1e-9 : 1e12 - zhiva;
}

/** Переставить домовят по одному, пока ярус от этого приближается. */
function arrangeWorkers(state: GameState, now: number, profile: Profile, t: number): void {
  const jobs = CONTENT.jobs.filter((j) => state.tiers >= j.tier).map((j) => j.id);
  for (let guard = 0; guard < 200; guard++) {
    const base = arrangementScore(state, now, profile, t);
    let bestScore = base - Math.abs(base) * 1e-6;
    let best: [string, string] | null = null;
    for (const from of jobs) {
      if ((state.assign[from] ?? 0) <= 0) continue;
      for (const to of jobs) {
        if (to === from) continue;
        const s = cloneState(state);
        if (!moveWorkers(s, from, to, 1).ok) continue;
        const sc = arrangementScore(s, now, profile, t);
        if (sc < bestScore) {
          bestScore = sc;
          best = [from, to];
        }
      }
    }
    if (!best) return;
    moveWorkers(state, best[0], best[1], 1);
  }
}

/** Прибавить к запасам доход за secs секунд (оценка без тиков). */
function fastForward(state: GameState, inc: Record<ResId, number>, secs: number): void {
  if (!(secs > 0)) return;
  for (const r of CURRENCIES) if ((inc[r] ?? 0) > 0) gain(state, r, inc[r] * secs);
}

interface Choice {
  readonly c: Candidate;
  /** Сколько ждать денег на покупку, с. */
  readonly wait: number;
  /** Через сколько будет ярус, если идти через эту покупку, с. */
  readonly total: number;
}

/** Лучшая покупка по цели «ярус раньше» или null — копить на ярус. */
function bestChoice(state: GameState, now: number, profile: Profile, t: number): Choice | null {
  const direct = secondsToTier(state, now, profile, t);
  const inc = incomes(state, now, profile, t);
  let best: Choice | null = null;
  for (const c of candidates(state)) {
    const have = getRes(state, c.res).toNumber();
    const rate = inc[c.res] ?? 0;
    const wait = have >= c.cost ? 0 : rate > 0 ? (c.cost - have) / rate : Infinity;
    if (!(wait < direct) || !Number.isFinite(wait)) continue;
    const trial = cloneState(state);
    fastForward(trial, inc, wait);
    const short = c.cost - getRes(trial, c.res).toNumber();
    if (short > 0) gain(trial, c.res, short * (1 + 1e-9));
    if (!c.apply(trial, now).ok) continue;
    if (c.kind === 'wrk') arrangeWorkers(trial, now, profile, t);
    let after = secondsToTier(trial, now, profile, t);
    if (c.lastsSeconds !== undefined && after > c.lastsSeconds) {
      // Оберег кончится раньше яруса: d секунд с усилением, дальше обычный доход.
      const boosted = incomes(trial, now, profile, t);
      fastForward(trial, boosted, c.lastsSeconds);
      delete trial.charms[c.label];
      after = c.lastsSeconds + secondsToTier(trial, now, profile, t);
    }
    const total = wait + after;
    if (total < direct * 0.999 && (!best || total < best.total)) best = { c, wait, total };
  }
  return best;
}

/**
 * Секунд до следующего яруса при текущем доходе (Infinity, если ресурса нет совсем).
 * Не максимум по ресурсам, а «мягкий максимум» (норма L6): если два ресурса копятся одинаково долго,
 * ускорение любого из них всё равно засчитывается — иначе бот застревает, ожидая двух покупок сразу.
 */
function secondsToTier(state: GameState, now: number, profile: Profile, t: number): number {
  const next = nextTier(state);
  if (!next) return Infinity;
  const inc = incomes(state, now, profile, t);
  let sum = 0;
  for (const [res, amount] of Object.entries(next.growCost) as [ResId, number][]) {
    const need = amount - getRes(state, res).toNumber();
    if (need <= 0) continue;
    const rate = inc[res] ?? 0;
    if (!(rate > 0)) return Infinity;
    sum += (need / rate) ** SOFT_P;
  }
  return sum ** (1 / SOFT_P);
}

/**
 * Пока копим на лучшую покупку, можно взять то, на что уже хватает, если так ярус всё равно наступит раньше
 * (на шаг вперёд: «купить сейчас a, потом лучшее после a»). Возвращает a или исходный выбор.
 */
function whileWaiting(state: GameState, now: number, profile: Profile, t: number, planned: Choice): Choice {
  let best = planned;
  for (const c of candidates(state)) {
    if (getRes(state, c.res).lt(c.cost) || c.lastsSeconds !== undefined) continue;
    const trial = cloneState(state);
    if (!c.apply(trial, now).ok) continue;
    if (c.kind === 'wrk') arrangeWorkers(trial, now, profile, t);
    const then = bestChoice(trial, now, profile, t);
    const total = then ? then.total : secondsToTier(trial, now, profile, t);
    if (total < best.total * 0.999) best = { c, wait: 0, total };
  }
  return best;
}

export function runPace(profile: Profile, opts: PaceOptions = {}): PaceResult {
  const maxSeconds = opts.maxSeconds ?? 7_200;
  const stopAt: MilestoneId = opts.stopAt ?? 'tier4_ready';
  const state = createState(T0);
  const milestones: Partial<Record<MilestoneId, number>> = {};
  const events: PaceEvent[] = [];
  const mark = (id: MilestoneId, t: number) => {
    if (milestones[id] === undefined) milestones[id] = t;
  };
  const note = (t: number, what: string) => {
    if (opts.log) events.push({ t, what });
  };

  let tapsDebt = 0;
  let nextDecision = 0;
  let t = 0;
  for (; t < maxSeconds; t++) {
    const now = T0 + t * 1000;
    // Касания этой секунды, затем производство.
    tapsDebt += profile.tapsPerSecond(t);
    while (tapsDebt >= 1) {
      tap(state, now);
      tapsDebt--;
    }
    const end = now + 1000;
    tickEconomy(state, 1, end);
    const tt = t + 1;
    if (tt < nextDecision) continue;
    nextDecision = tt + profile.decideEvery;

    // Урожай и посадки.
    for (let i = 0; i < state.plots.length; i++) {
      if (plotTimeLeft(state, i, end) === 0 && harvest(state, i, end).ok) mark('first_harvest', tt);
      if (!state.plots[i]!.crop) {
        const crop = bestCrop(state, end, profile.cropHorizon);
        if (crop) plant(state, i, crop, end);
      }
    }

    // Ярус — в первую очередь.
    const next = nextTier(state);
    if (next && !next.available) {
      const ready = Object.entries(next.growCost).every(([r, a]) => getRes(state, r).gte(a as number));
      if (ready && next.no === 4) {
        mark('tier4_ready', tt);
        note(tt, 'хватает на ярус 4');
      }
    } else if (next && growTier(state, end).ok) {
      mark(`tier${next.no}` as MilestoneId, tt);
      note(tt, `ярус ${next.no}`);
      arrangeWorkers(state, end, profile, tt);
    }
    if (milestones[stopAt] !== undefined) break;

    // Обучение (S4.5) первым делом ведёт к светлячку.
    if (getLevel(state, 'svetlyachok') === 0 && buyGenerator(state, 'svetlyachok', 1).ok) {
      mark('first_purchase', tt);
      mark('first_helper', tt);
      mark('gen:svetlyachok', tt);
      note(tt, 'svetlyachok (обучение)');
    }

    // Покупки: пока есть покупка, которая приближает ярус и на которую уже хватает.
    for (let round = 0; round < 60; round++) {
      let choice = bestChoice(state, end, profile, tt);
      if (choice && choice.wait > 0) choice = whileWaiting(state, end, profile, tt, choice);
      if (!choice || choice.wait > 0) break;
      const c = choice.c;
      if (!c.apply(state, end).ok) break;
      const k = c.kind;
      mark('first_purchase', tt);
      if (k === 'gen') {
        mark('first_helper', tt);
        mark(`gen:${c.label}`, tt);
      }
      if (k === 'upg') mark('first_upgrade', tt);
      if (k === 'rsch') mark('first_research', tt);
      if (k === 'wrk') {
        mark('first_worker', tt);
        arrangeWorkers(state, end, profile, tt);
      }
      note(tt, `${c.label} (${k}) за ${Math.round(c.cost)} ${c.res}; ярус через ~${Math.round(choice.total)} с`);
    }
    if (tt % 15 === 0) arrangeWorkers(state, end, profile, tt);
  }
  return { profile: profile.id, milestones, events, state, seconds: t };
}

/** Цели темпа из плана, с. Для «около N» — коридор ±20 %, как в критерии S4.6. */
export const PACE_TARGETS: readonly { id: MilestoneId; title: string; min: number; max: number }[] = [
  { id: 'first_purchase', title: 'Первая покупка', min: 0, max: 10 },
  { id: 'first_helper', title: 'Первый помощник', min: 0, max: 60 },
  { id: 'tier2', title: 'Ярус 2 «Берестяная светлица»', min: 180, max: 300 },
  { id: 'tier3', title: 'Ярус 3 «Лешья поляна»', min: 12 * 60, max: 18 * 60 },
  { id: 'tier4_ready', title: 'Хватает на ярус 4 (прогноз)', min: 32 * 60, max: 48 * 60 },
];
