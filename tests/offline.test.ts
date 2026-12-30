import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFLINE_BASE_HOURS, OFFLINE_RATE } from '../src/content/index.ts';
import { EconomyLoop } from '../src/core/loop.ts';
import { collectMods } from '../src/core/mods.ts';
import { applyOffline, CLOCK_MAX_STAT, computeOffline, doubleOffline, OFFLINE_TOTAL_STAT } from '../src/core/offline.ts';
import { resourceRates, tickEconomy } from '../src/core/production.ts';
import { createState, getRes, type GameState } from '../src/core/state.ts';

const T0 = 1_800_000_000_000;
const H = 3_600_000;
const near = (a: number, b: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), msg ?? `${a} ≈ ${b}`);
const zhiva = (s: GameState) => getRes(s, 'zhiva').toNumber();
const rate = (s: GameState, now = T0) => resourceRates(s, collectMods(s, now)).zhiva.toNumber();

function farm(): GameState {
  const s = createState(T0);
  s.levels['svetlyachok'] = 10;
  return s;
}

test('доход в отсутствие = скорость × время × OFFLINE_RATE, время игры не растёт', () => {
  const s = farm();
  const r = rate(s);
  assert.ok(r > 0);
  const rep = applyOffline(s, T0 + 30 * 60_000);
  near(zhiva(s), r * 1800 * OFFLINE_RATE);
  near(rep.gains.zhiva!.toNumber(), zhiva(s));
  assert.equal(rep.awaySeconds, 1800);
  assert.equal(rep.creditedSeconds, 1800);
  assert.equal(rep.capped, false);
  assert.equal(rep.clock, 'ok');
  assert.equal(rep.worthShowing, true);
  assert.equal(s.playSeconds, 0);
  assert.equal(s.lastTickAt, T0 + 1800_000);
  assert.equal(s.stats[OFFLINE_TOTAL_STAT], 1800);
});

test('предел: не больше capHours, улучшение «Сон» его поднимает', () => {
  const s = farm();
  const r = rate(s);
  const rep = applyOffline(s, T0 + 100 * H);
  assert.equal(rep.capHours, OFFLINE_BASE_HOURS);
  assert.equal(rep.capped, true);
  assert.equal(rep.awaySeconds, 100 * 3600);
  near(zhiva(s), r * OFFLINE_BASE_HOURS * 3600 * OFFLINE_RATE);

  const s2 = farm();
  s2.levels['skaz_son'] = 3;
  assert.equal(applyOffline(s2, T0 + 100 * H).capHours, OFFLINE_BASE_HOURS + 3);
});

test('совпадает с пошаговым подсчётом, оберег кончается посреди отсутствия', () => {
  const s = farm();
  s.tiers = 3;
  s.charms['yarilo'] = T0 + 10 * 60_000; // ×2 к Живе ещё 10 минут
  const step = farm();
  step.tiers = 3;
  step.charms['yarilo'] = T0 + 10 * 60_000;

  const rep = applyOffline(s, T0 + 30 * 60_000);
  // Шаг с моментом начала: оберег действует на секунды [0, 600).
  for (let t = 0; t < 1800; t++) tickEconomy(step, 1, T0 + t * 1000);
  near(zhiva(s), zhiva(step) * OFFLINE_RATE);
  assert.deepEqual(rep.charmsEnded, ['yarilo']);
  assert.equal(s.charms['yarilo'], undefined, 'кончившийся оберег снят');
  near(zhiva(s), (rate(farm()) * 2 * 600 + rate(farm()) * 1200) * OFFLINE_RATE);
});

test('оберег, который ещё действует, остаётся', () => {
  const s = farm();
  s.tiers = 3;
  s.charms['yarilo'] = T0 + 2 * H;
  const rep = applyOffline(s, T0 + H);
  assert.deepEqual(rep.charmsEnded, []);
  assert.equal(s.charms['yarilo'], T0 + 2 * H);
});

test('пустая игра и короткое отсутствие — окно не показываем', () => {
  const s = createState(T0);
  const rep = applyOffline(s, T0 + 2 * H);
  assert.deepEqual(rep.gains, {});
  assert.equal(rep.worthShowing, false);
  const f = farm();
  assert.equal(applyOffline(f, T0 + 30_000).worthShowing, false, '30 с — мало для окна');
  assert.ok(zhiva(f) > 0, 'но начислено');
});

test('созревшие посадки считаются', () => {
  const s = createState(T0);
  s.tiers = 3;
  s.plots = [
    { crop: 'zemlyanika', plantedAt: T0 - 10_000 }, // 30 с: созреет через 20 с
    { crop: 'boroviki', plantedAt: T0 }, // 300 с: созреет через 5 мин
    { crop: 'zemlyanika', plantedAt: T0 - 60_000 }, // уже созрела до ухода
    { crop: null, plantedAt: 0 },
  ];
  assert.equal(computeOffline(s, T0 + 60_000).cropsRipened, 1);
  assert.equal(computeOffline(s, T0 + H).cropsRipened, 2);
  assert.equal(computeOffline(s, T0 + H).worthShowing, true);
});

test('часы назад: дохода нет, пока не догонят прежнюю отметку', () => {
  const s = farm();
  applyOffline(s, T0 + H); // честный час
  const after = zhiva(s);
  const back = computeOffline(s, T0);
  assert.equal(back.clock, 'behind');
  assert.equal(back.awaySeconds, 0);

  // Перевели на сутки назад и поиграли минуту, потом вернули часы.
  const loop = new EconomyLoop(s);
  const day = 24 * H;
  loop.update(T0 + H - day);
  for (let t = 1; t <= 600; t++) loop.update(T0 + H - day + t * 100);
  const played = zhiva(s) - after;
  near(played, rate(s) * 60, 'минута игры засчитана полностью');
  assert.equal(s.stats[CLOCK_MAX_STAT], T0 + H);
  const rep = loop.update(T0 + H + 10 * 60_000); // часы вернули: реально прошло 10 минут
  assert.ok(rep.offline);
  assert.equal(rep.offline.awaySeconds, 600, 'отсчёт от прежней отметки, а не от «вчера»');
});

test('сохранение из будущего (часы перевели назад между сессиями) не даёт ничего', () => {
  const s = farm();
  s.lastTickAt = T0 + 5 * H;
  const rep = applyOffline(s, T0);
  assert.deepEqual(rep.gains, {});
  assert.equal(rep.clock, 'behind');
  assert.equal(s.lastTickAt, T0);
  assert.equal(s.stats[CLOCK_MAX_STAT], T0 + 5 * H);
});

test('удвоение за рекламу — один раз', () => {
  const s = farm();
  const rep = applyOffline(s, T0 + H);
  const once = zhiva(s);
  assert.equal(doubleOffline(s, rep), true);
  near(zhiva(s), once * 2);
  assert.equal(doubleOffline(s, rep), false);
  near(zhiva(s), once * 2);
});

test('огромные числа не переполняются', () => {
  const s = farm();
  s.levels['svetlyachok'] = 5000;
  const rep = applyOffline(s, T0 + 12 * H);
  assert.ok(rep.gains.zhiva!.gt(0));
  assert.ok(Number.isFinite(rep.gains.zhiva!.e));
  assert.ok(getRes(s, 'zhiva').eq(rep.gains.zhiva!));
});

test('цикл: кадры досчитываются шагами по 0,1 с, остаток переносится', () => {
  const s = farm();
  const loop = new EconomyLoop(s);
  const r = rate(s);
  assert.equal(loop.update(T0 + 16).steps, 0);
  assert.equal(loop.update(T0 + 250).steps, 2);
  assert.equal(s.lastTickAt, T0 + 200);
  let total = 2;
  for (let t = 266; t <= 10_000; t += 16) total += loop.update(T0 + t).steps;
  assert.equal(total, 99);
  near(zhiva(s), r * 9.9);
  near(s.playSeconds, 9.9);
});

test('цикл: пауза больше 5 с — доход в отсутствие, а не шаги', () => {
  const s = farm();
  const loop = new EconomyLoop(s);
  const r = rate(s);
  assert.equal(loop.update(T0 + 5_000).steps, 50, 'ровно 5 с — ещё шагами');
  const res = loop.update(T0 + 5_000 + 120_000);
  assert.equal(res.steps, 0);
  assert.ok(res.offline);
  near(res.offline.creditedSeconds, 120);
  near(zhiva(s), r * 5 + r * 120 * OFFLINE_RATE);
  assert.equal(loop.update(Number.NaN).steps, 0);
});

test('settle: досчитывает короткий разрыв, большой оставляет до следующего запуска', () => {
  const s = farm();
  const loop = new EconomyLoop(s);
  loop.settle(T0 + 1_000);
  assert.equal(s.lastTickAt, T0 + 1_000);
  loop.settle(T0 + 1_000 + 2 * H);
  assert.equal(s.lastTickAt, T0 + 1_000, 'доход в отсутствие не начислен при уходе');
  loop.settle(T0 - 5_000);
  assert.equal(s.lastTickAt, T0 + 1_000, 'часы назад — ничего');
});
