/**
 * Доход в отсутствие (S2.6): сколько накопилось, пока игра была закрыта или свёрнута.
 *
 * Формула: Σ (скорость ресурса × длина отрезка) × OFFLINE_RATE за первые capHours часов отсутствия.
 * Скорости в отсутствие постоянны, кроме момента окончания оберега, поэтому время режется на
 * отрезки по окончаниям оберегов и на каждом берутся свои модификаторы. Так результат точно
 * совпадает с пошаговым подсчётом (×OFFLINE_RATE), но считается за O(число оберегов).
 *
 * Защита от перевода часов: отсчёт идёт от самого позднего времени, которое игра видела
 * (stats['clock.max']). Перевели часы назад — дохода нет, пока они не догонят прежнюю отметку;
 * перевели вперёд — не больше предела capHours. На S2.7 часы станут серверными и перевод
 * перестанет что-либо давать, а эта защита останется на случай сбоев.
 */
import { OFFLINE_RATE, RESOURCE_IDS, type ResId } from '../content/index.ts';
import { charmActive, collectMods } from './mods.ts';
import { Num } from './num.ts';
import { cropSeconds, offlineCapHours, resourceRates } from './production.ts';
import { gain, type GameState } from './state.ts';

/** Ключ в state.stats: самое позднее время, которое видела игра, мс. */
export const CLOCK_MAX_STAT = 'clock.max';
/** Ключ в state.stats: всего засчитано секунд отсутствия. */
export const OFFLINE_TOTAL_STAT = 'offline.seconds';
/** Окно «Пока вас не было» показываем, если отсутствие не короче, с. */
export const OFFLINE_SHOW_SECONDS = 60;

export type ClockStatus =
  /** Часы идут вперёд, всё честно. */
  | 'ok'
  /** Сейчас раньше, чем игра уже видела: часы переведены назад. */
  | 'behind';

export interface OfflineReport {
  /** С какого момента считали (мс) и до какого. */
  from: number;
  to: number;
  /** Сколько секунд игры не было. */
  awaySeconds: number;
  /** Сколько из них засчитано (не больше предела). */
  creditedSeconds: number;
  /** Предел в часах на начало отсутствия. */
  capHours: number;
  capped: boolean;
  /** Что начислено (уже с OFFLINE_RATE). */
  gains: Partial<Record<ResId, Num>>;
  /** Сколько посадок поляны созрело за это время. */
  cropsRipened: number;
  /** Какие обереги закончились за это время. */
  charmsEnded: string[];
  clock: ClockStatus;
  /** Стоит ли показывать окно: отсутствие ≥ OFFLINE_SHOW_SECONDS и есть что показать. */
  worthShowing: boolean;
  /** Награда уже удвоена (doubleOffline). */
  doubled: boolean;
}

function clockMax(state: GameState): number {
  return Math.max(state.lastTickAt, state.stats[CLOCK_MAX_STAT] ?? 0);
}

/** Запомнить, что игра видела время now. */
export function noteClock(state: GameState, now: number): void {
  if (Number.isFinite(now) && now > (state.stats[CLOCK_MAX_STAT] ?? 0)) state.stats[CLOCK_MAX_STAT] = now;
}

/** Посчитать доход в отсутствие с отметки «последнее известное время» до now, ничего не меняя. */
export function computeOffline(state: GameState, now: number): OfflineReport {
  const from = clockMax(state);
  const clock: ClockStatus = now < from ? 'behind' : 'ok';
  const awayMs = Number.isFinite(now) && now > from ? now - from : 0;
  const mods0 = collectMods(state, from);
  const capHours = offlineCapHours(mods0);
  const creditedMs = Math.min(awayMs, capHours * 3_600_000);
  const end = from + creditedMs;

  // Отрезки по окончаниям оберегов внутри засчитанного окна.
  const cuts = [from];
  const charmsEnded: string[] = [];
  for (const [id, until] of Object.entries(state.charms)) {
    if (until > from && until <= now) charmsEnded.push(id);
    if (until > from && until < end) cuts.push(until);
  }
  cuts.push(end);
  cuts.sort((a, b) => a - b);

  const total: Record<string, Num> = {};
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!;
    const b = cuts[i + 1]!;
    if (b <= a) continue;
    const rates = resourceRates(state, i === 0 ? mods0 : collectMods(state, a));
    const k = ((b - a) / 1000) * OFFLINE_RATE;
    for (const r of RESOURCE_IDS) {
      if (!rates[r].isZero()) total[r] = (total[r] ?? Num.ZERO).add(rates[r].mul(k));
    }
  }
  const gains: Partial<Record<ResId, Num>> = {};
  for (const r of RESOURCE_IDS) if (total[r] && !total[r].isZero()) gains[r] = total[r];

  // Посадки растут по времени сами; считаем только для окна — что созрело, пока игрока не было.
  let cropsRipened = 0;
  for (const p of state.plots) {
    if (!p.crop) continue;
    const ripeAt = p.plantedAt + cropSeconds(collectMods(state, p.plantedAt), p.crop) * 1000;
    if (ripeAt > from && ripeAt <= Math.max(now, from)) cropsRipened++;
  }

  const awaySeconds = awayMs / 1000;
  return {
    from,
    to: now,
    awaySeconds,
    creditedSeconds: creditedMs / 1000,
    capHours,
    capped: awayMs > creditedMs,
    gains,
    cropsRipened,
    charmsEnded: [...charmsEnded].sort(),
    clock,
    worthShowing:
      awaySeconds >= OFFLINE_SHOW_SECONDS && (Object.keys(gains).length > 0 || cropsRipened > 0 || charmsEnded.length > 0),
    doubled: false,
  };
}

/**
 * Начислить доход в отсутствие и перевести часы игры на now. Обереги, закончившиеся за это
 * время, снимаются. Время в игре (playSeconds) не растёт: игрок не играл.
 */
export function applyOffline(state: GameState, now: number): OfflineReport {
  const rep = computeOffline(state, now);
  for (const [r, n] of Object.entries(rep.gains) as [ResId, Num][]) gain(state, r, n);
  for (const id of rep.charmsEnded) if (!charmActive(state, id, now)) delete state.charms[id];
  if (rep.creditedSeconds > 0) state.stats[OFFLINE_TOTAL_STAT] = (state.stats[OFFLINE_TOTAL_STAT] ?? 0) + rep.creditedSeconds;
  // Сначала запоминаем прежнюю отметку: если часы назад, lastTickAt сейчас опустится ниже неё.
  noteClock(state, rep.from);
  noteClock(state, now);
  if (Number.isFinite(now)) state.lastTickAt = now;
  return rep;
}

/** Удвоить начисленное за отсутствие (награда за рекламу в окне «Пока вас не было», S4.7). Один раз. */
export function doubleOffline(state: GameState, rep: OfflineReport): boolean {
  if (rep.doubled) return false;
  for (const [r, n] of Object.entries(rep.gains) as [ResId, Num][]) gain(state, r, n);
  rep.doubled = true;
  return true;
}
