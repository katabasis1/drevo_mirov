// Правила: касание, покупки, отметки, ярусы, домовята, поляна, обереги, предел дохода в отсутствие.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buyCharm,
  buyGenerator,
  buyUpgrade,
  freeWorkers,
  growTier,
  harvest,
  hireWorker,
  moveWorkers,
  plant,
  plotTimeLeft,
  setJob,
  tap,
} from '../src/core/actions.ts';
import { GENERATOR_BY_ID, JOB_BY_ID, TIER_BY_NO, UPGRADE_BY_ID } from '../src/content/index.ts';
import { collectMods } from '../src/core/mods.ts';
import { cropSeconds, generatorRate, offlineCapHours, resourceRates, tickEconomy } from '../src/core/production.ts';
import { createState, gain, getLevel, getRes, type GameState } from '../src/core/state.ts';

const T0 = 1_800_000_000_000;
const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), msg ?? `${a} ≈ ${b}`);
const res = (s: GameState, id: string) => getRes(s, id).toNumber();

function richState(tiers = 1): GameState {
  const s = createState(T0);
  s.tiers = tiers;
  for (const r of ['zhiva', 'skazy', 'dary']) gain(s, r, 1e12);
  return s;
}

/** Значение первого эффекта из данных: тесты правил не должны ломаться от подгонки баланса. */
const fx = (id: string): number => UPGRADE_BY_ID.get(id)!.effects[0]!.value;

test('касание: 1 Жива, тёплые и сильные ладони, счётчик касаний', () => {
  const s = createState(T0);
  assert.equal(tap(s, T0).toNumber(), 1);
  gain(s, 'zhiva', 10_000);
  assert.ok(buyUpgrade(s, 'silnye_ladoni').ok === false, 'сильные ладони — только после тёплых');
  assert.ok(buyUpgrade(s, 'teplye_ladoni').ok);
  assert.equal(tap(s, T0).toNumber(), fx('teplye_ladoni'));
  assert.ok(buyUpgrade(s, 'silnye_ladoni').ok);
  assert.equal(tap(s, T0).toNumber(), fx('teplye_ladoni') * fx('silnye_ladoni'));
  assert.equal(s.stats.taps, 3);
  assert.deepEqual(buyUpgrade(s, 'teplye_ladoni'), { ok: false, why: 'max' });
});

test('генератор: цена, производство, тик и отметка ×2 на 10 штуках', () => {
  const s = createState(T0);
  assert.deepEqual(buyGenerator(s, 'svetlyachok', 1), { ok: false, why: 'money' });
  gain(s, 'zhiva', 10);
  assert.deepEqual(buyGenerator(s, 'svetlyachok', 1), { ok: true, value: 1 });
  assert.equal(res(s, 'zhiva'), 0);
  tickEconomy(s, 1, T0 + 1000);
  near(res(s, 'zhiva'), 0.5);
  gain(s, 'zhiva', 1e6);
  buyGenerator(s, 'svetlyachok', 10);
  assert.equal(getLevel(s, 'svetlyachok'), 11);
  near(generatorRate(s, collectMods(s, T0), 'svetlyachok').toNumber(), 11 * 0.5 * 2);
});

test('«Макс.» у исследования не перескакивает предел уровней', () => {
  const s = richState(2);
  assert.deepEqual(buyUpgrade(s, 'skaz_son', 'max'), { ok: true, value: 6 });
  assert.deepEqual(buyUpgrade(s, 'skaz_son', 1), { ok: false, why: 'max' });
  assert.equal(offlineCapHours(collectMods(s, T0)), 8);
});

test('ярусы: цена, порядок, недоделанные ярусы не растут', () => {
  const s = createState(T0);
  assert.deepEqual(hireWorker(s, 'domovyonok', 1), { ok: false, why: 'locked' });
  assert.deepEqual(growTier(s, T0), { ok: false, why: 'money' });
  gain(s, 'zhiva', TIER_BY_NO.get(2)!.growCost.zhiva!);
  assert.deepEqual(growTier(s, T0), { ok: true, value: 2 });
  assert.equal(res(s, 'zhiva'), 0);
  gain(s, 'zhiva', 1e12);
  assert.deepEqual(growTier(s, T0), { ok: false, why: 'money' }, 'на ярус 3 нужны и Сказы');
  gain(s, 'skazy', TIER_BY_NO.get(3)!.growCost.skazy!);
  assert.deepEqual(growTier(s, T0), { ok: true, value: 3 });
  assert.equal(s.plots.length, 2, 'с поляной появляются две грядки');
  gain(s, 'skazy', 1e9);
  gain(s, 'dary', 1e9);
  assert.deepEqual(growTier(s, T0), { ok: false, why: 'max' }, 'ярус 4 пока не сделан');
});

test('домовята: найм, работа по умолчанию, перевод между работами, сила работ', () => {
  const s = richState(2);
  assert.deepEqual(hireWorker(s, 'domovyonok', 10), { ok: true, value: 10 });
  assert.equal(s.assign.scribe, 10);
  assert.equal(freeWorkers(s, 'domovyonok'), 0);
  near(resourceRates(s, collectMods(s, T0)).skazy.toNumber(), 10 * 0.2);
  buyUpgrade(s, 'luchina');
  near(resourceRates(s, collectMods(s, T0)).skazy.toNumber(), 10 * 0.2 * 2);
  assert.deepEqual(moveWorkers(s, 'scribe', 'garden', 1), { ok: false, why: 'locked' }, 'поляна ещё не выросла');
  assert.deepEqual(moveWorkers(s, 'scribe', 'heart', 4), { ok: true, value: 4 });
  buyGenerator(s, 'svetlyachok', 1);
  // 4 домовёнка у Сердца: каждый +heart % к Живе
  const heart = JOB_BY_ID.get('heart')!.effects![0]!.value;
  near(resourceRates(s, collectMods(s, T0)).zhiva.toNumber(), 0.5 * (1 + 4 * heart));
  buyUpgrade(s, 'pech');
  near(resourceRates(s, collectMods(s, T0)).zhiva.toNumber(), 0.5 * (1 + 8 * heart), 'печь удваивает силу работы у Сердца');
  assert.deepEqual(setJob(s, 'heart', 0), { ok: true, value: 0 });
  assert.equal(freeWorkers(s, 'domovyonok'), 4);
  assert.deepEqual(setJob(s, 'heart', 99), { ok: true, value: 4 }, 'больше свободных не поставить');
});

test('поляна: посадка, созревание, сбор, пересадка, грядки и Жар-цвет', () => {
  const s = richState(3);
  growTier(s, T0); // ничего не делает: ярус уже 3, но синхронизируем грядки через покупку
  buyUpgrade(s, 'gryadka', 1, T0);
  assert.equal(s.plots.length, 3);
  assert.deepEqual(buyUpgrade(s, 'gryadka', 'max', T0), { ok: true, value: 3 });
  assert.equal(s.plots.length, 6);
  assert.deepEqual(plant(s, 0, 'zhar_cvet', T0), { ok: false, why: 'locked' });
  assert.deepEqual(plant(s, 0, 'zemlyanika', T0), { ok: true, value: 'zemlyanika' });
  assert.deepEqual(plant(s, 0, 'boroviki', T0), { ok: false, why: 'busy' });
  assert.equal(plotTimeLeft(s, 0, T0 + 10_000), 20);
  assert.deepEqual(harvest(s, 0, T0 + 10_000), { ok: false, why: 'unripe' });
  const before = res(s, 'dary');
  const got = harvest(s, 0, T0 + 30_000, true);
  assert.ok(got.ok);
  assert.equal(res(s, 'dary') - before, 3);
  assert.equal(s.plots[0]!.crop, 'zemlyanika', 'пересажено');
  assert.equal(s.stats.harvests, 1);
  buyUpgrade(s, 'skaz_zharcvet');
  assert.ok(plant(s, 1, 'zhar_cvet', T0).ok);
  buyCharm(s, 'makosh', T0 + 7_200_000);
  const flower = harvest(s, 1, T0 + 7_200_000);
  assert.ok(flower.ok && flower.value.samocvety!.toNumber() === 1, 'самоцветы не умножаются оберегом');
  assert.ok(flower.ok && flower.value.dary!.toNumber() === 2_600, 'а Дары — умножаются');
});

test('скорость созревания: «Сказ о зелёном лесе» ускоряет посадки', () => {
  const s = richState(3);
  buyUpgrade(s, 'skaz_les', 'max');
  assert.equal(getLevel(s, 'skaz_les'), 5);
  near(cropSeconds(collectMods(s, T0), 'zemlyanika'), 30 / 1.5);
});

test('обереги: усиление, продление до предела, рост цены, окончание по времени', () => {
  const s = richState(3);
  assert.equal(tap(s, T0).toNumber(), 1);
  const r1 = buyCharm(s, 'perun', T0);
  assert.ok(r1.ok && r1.value === T0 + 120_000);
  assert.equal(tap(s, T0 + 1000).toNumber(), 5);
  assert.ok(buyCharm(s, 'perun', T0).ok);
  assert.ok(buyCharm(s, 'perun', T0).ok);
  assert.deepEqual(buyCharm(s, 'perun', T0), { ok: false, why: 'max' }, 'не дольше трёх длительностей');
  assert.equal(s.charms.perun, T0 + 360_000);
  assert.equal(getLevel(s, 'perun'), 3, 'покупки считаются для роста цены');
  tickEconomy(s, 0.1, T0 + 360_000);
  assert.equal(s.charms.perun, undefined, 'истёкший оберег убран');
  assert.equal(tap(s, T0 + 360_000).toNumber(), 1);
});

test('«Отклик Сердца»: касание добавляет 3 % Живы в секунду', () => {
  const s = richState(1);
  buyGenerator(s, 'luchik', 10); // 10 штук · скорость · отметка ×2
  const perSec = 10 * GENERATOR_BY_ID.get('luchik')!.rate * 2;
  buyUpgrade(s, 'teplye_ladoni');
  buyUpgrade(s, 'silnye_ladoni');
  buyUpgrade(s, 'otklik_serdca');
  near(tap(s, T0).toNumber(), fx('teplye_ladoni') * fx('silnye_ladoni') + fx('otklik_serdca') * perSec);
});

test('предел дохода в отсутствие: 2 ч без улучшений', () => {
  const s = createState(T0);
  assert.equal(offlineCapHours(collectMods(s, T0)), 2);
});
