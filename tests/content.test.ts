// Целостность данных: ссылки, уникальность, цены, темп, тексты. Падает, если правка данных что-то сломала.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTENT,
  GENERATOR_BY_ID,
  JOB_BY_ID,
  KINDS_WITH_DESC,
  MAX_PLOTS,
  RESOURCE_BY_ID,
  RESOURCE_IDS,
  START_PLOTS,
  UPGRADE_BY_ID,
  allItems,
  textKey,
  type Effect,
  type Price,
  type Requirement,
} from '../src/content/index.ts';
import { RU } from '../src/i18n/ru.ts';
import { PALETTE } from '../src/ui/palette.ts';

const items = allItems();
const ID_RE = /^[a-z][a-z0-9_]*$/;
const maxTier = CONTENT.tiers.length;
/** Ярус, на котором появляется ресурс (самоцветы — с самого начала). */
const resTier = (id: string): number => RESOURCE_BY_ID.get(id)?.tier ?? Number.POSITIVE_INFINITY;
/** Всё, у чего есть уровень в state.levels: генераторы, работники, улучшения, исследования. */
const levelIds = new Set<string>([
  ...CONTENT.generators.map((g) => g.id),
  ...CONTENT.workers.map((w) => w.id),
  ...UPGRADE_BY_ID.keys(),
]);

function checkEffect(owner: string, e: Effect): void {
  assert.ok(Number.isFinite(e.value) && e.value > 0, `${owner}: значение эффекта должно быть > 0`);
  if (e.op === 'mul') assert.ok(e.value !== 1, `${owner}: множитель ×1 ничего не делает`);
  const [kind, ref] = e.target.split(':') as [string, string | undefined];
  if (kind === 'gen') assert.ok(GENERATOR_BY_ID.has(ref ?? ''), `${owner}: нет генератора ${ref}`);
  if (kind === 'res') assert.ok(RESOURCE_BY_ID.has(ref ?? ''), `${owner}: нет ресурса ${ref}`);
  if (kind === 'job') assert.ok(JOB_BY_ID.has(ref ?? ''), `${owner}: нет работы ${ref}`);
  if (e.target === 'tap:rate' || e.target === 'offline:cap' || e.target === 'plots') {
    assert.equal(e.op, 'add', `${owner}: ${e.target} складывается только через add`);
  }
}

function checkPrice(owner: string, ownerTier: number, p: Price): void {
  assert.ok(RESOURCE_BY_ID.has(p.res), `${owner}: цена в неизвестном ресурсе ${p.res}`);
  assert.ok(resTier(p.res) <= ownerTier, `${owner}: цена в ресурсе ${p.res}, которого ещё нет на ярусе ${ownerTier}`);
  assert.ok(Number(p.curve.base) > 0, `${owner}: цена должна быть > 0`);
  assert.ok(p.curve.growth >= 1, `${owner}: рост цены должен быть ≥ 1`);
}

function checkRequires(owner: string, ownerTier: number, r: Requirement | undefined): void {
  if (!r) return;
  if (r.tier !== undefined) assert.ok(r.tier <= maxTier, `${owner}: нет яруса ${r.tier}`);
  for (const [id, lvl] of Object.entries(r.levels ?? {})) {
    assert.ok(levelIds.has(id), `${owner}: условие ссылается на неизвестный ${id}`);
    assert.ok(Number.isInteger(lvl) && lvl >= 1, `${owner}: уровень условия должен быть целым ≥ 1`);
    const dep = items.find((x) => x.id === id)!;
    assert.ok(dep.tier <= ownerTier, `${owner}: зависит от ${id} с более позднего яруса`);
    assert.notEqual(id, owner, `${owner}: зависит сам от себя`);
  }
  for (const f of r.flags ?? []) assert.match(f, ID_RE, `${owner}: флаг ${f}`);
}

test('id уникальны во всей игре и записаны латиницей', () => {
  const seen = new Set<string>();
  for (const x of items) {
    assert.match(x.id, ID_RE, `${x.kind}.${x.id}`);
    assert.ok(!seen.has(x.id), `повтор id: ${x.id}`);
    seen.add(x.id);
  }
  assert.deepEqual(
    CONTENT.resources.map((r) => r.id),
    [...RESOURCE_IDS],
    'ресурсы в данных и RESOURCE_IDS совпадают и идут в одном порядке',
  );
});

test('ярусы идут по порядку, цена выращивания растёт и платится уже открытыми ресурсами', () => {
  CONTENT.tiers.forEach((t, i) => assert.equal(t.no, i + 1, `ярус ${t.id}: номер`));
  assert.deepEqual(CONTENT.tiers[0]!.growCost, {}, 'первый ярус бесплатный');
  let prevZhiva = 0;
  for (const t of CONTENT.tiers.slice(1)) {
    const zhiva = t.growCost.zhiva ?? 0;
    assert.ok(zhiva > prevZhiva, `ярус ${t.id}: Живы нужно больше, чем на прошлый`);
    prevZhiva = zhiva;
    for (const res of Object.keys(t.growCost)) {
      assert.ok(resTier(res) < t.no, `ярус ${t.id}: цена в ${res}, которого до него ещё нет`);
    }
    checkRequires(t.id, t.no, t.requires);
  }
  // Сделанные ярусы — без пропусков с начала.
  const firstMissing = CONTENT.tiers.findIndex((t) => !t.available);
  if (firstMissing >= 0) assert.ok(CONTENT.tiers.slice(firstMissing).every((t) => !t.available));
});

test('каждый объект привязан к существующему ярусу, цены и условия корректны', () => {
  for (const x of items) {
    if (x.kind !== 'res') assert.ok(x.tier >= 1 && x.tier <= maxTier, `${x.id}: ярус ${x.tier}`);
    checkRequires(x.id, x.tier, x.requires);
  }
  for (const g of CONTENT.generators) {
    checkPrice(g.id, g.tier, g.price);
    assert.ok(g.rate > 0, `${g.id}: производство > 0`);
    assert.ok(resTier(g.produces) <= g.tier, `${g.id}: производит ещё не открытый ресурс`);
  }
  for (const u of [...CONTENT.upgrades, ...CONTENT.research]) {
    checkPrice(u.id, u.tier, u.price);
    assert.ok(u.maxLevel >= 1 && (Number.isInteger(u.maxLevel) || u.maxLevel === Infinity), `${u.id}: maxLevel`);
    if (u.maxLevel === 1) assert.equal(u.price.curve.growth, 1, `${u.id}: у разового улучшения рост цены не нужен`);
    for (const e of u.effects) checkEffect(u.id, e);
  }
  for (const c of CONTENT.charms) {
    checkPrice(c.id, c.tier, c.price);
    assert.ok(c.seconds > 0 && c.maxStack >= 1, `${c.id}: длительность`);
    assert.ok(c.effects.length > 0, `${c.id}: оберег без эффекта`);
    for (const e of c.effects) checkEffect(c.id, e);
  }
  for (const w of CONTENT.workers) {
    checkPrice(w.id, w.tier, w.price);
    assert.ok(w.jobs.some((j) => j.id === w.defaultJob && j.tier === w.tier), `${w.id}: работа по умолчанию доступна сразу`);
    for (const j of w.jobs) {
      assert.ok(j.tier >= w.tier, `${j.id}: работа раньше работника`);
      assert.ok(j.produces || (j.effects?.length ?? 0) > 0, `${j.id}: работа ничего не даёт`);
      if (j.produces) {
        assert.ok(j.produces.rate > 0 && resTier(j.produces.res) <= j.tier, `${j.id}: производство`);
      }
      for (const e of j.effects ?? []) checkEffect(j.id, e);
    }
  }
});

test('улучшение без эффекта нужно только как условие для другого объекта', () => {
  const required = new Set(items.flatMap((x) => Object.keys(x.requires?.levels ?? {})));
  for (const u of [...CONTENT.upgrades, ...CONTENT.research]) {
    if (u.effects.length === 0) assert.ok(required.has(u.id), `${u.id}: ничего не делает и ничего не открывает`);
  }
});

test('генераторы яруса: дороже — сильнее, но выгода на единицу цены ниже', () => {
  for (const res of RESOURCE_IDS) {
    const gens = CONTENT.generators.filter((g) => g.produces === res);
    for (let i = 1; i < gens.length; i++) {
      const a = gens[i - 1]!;
      const b = gens[i]!;
      const costA = Number(a.price.curve.base);
      const costB = Number(b.price.curve.base);
      assert.ok(costB > costA && b.rate > a.rate, `${b.id} дороже и сильнее ${a.id}`);
      assert.ok(b.rate / costB < a.rate / costA, `${b.id}: выгода ниже, чем у ${a.id}`);
      assert.ok(b.price.curve.growth >= a.price.curve.growth, `${b.id}: дорожает не медленнее ${a.id}`);
    }
  }
});

test('посадки: чем дольше растёт, тем выгоднее в час', () => {
  const crops = CONTENT.crops.toSorted((a, b) => a.growSeconds - b.growSeconds);
  let prevPerHour = 0;
  for (const c of crops) {
    assert.ok(c.growSeconds > 0, `${c.id}: время`);
    for (const res of [...Object.keys(c.yield), ...Object.keys(c.seedCost)]) {
      assert.ok(RESOURCE_BY_ID.has(res), `${c.id}: неизвестный ресурс ${res}`);
    }
    const dary = c.yield.dary ?? 0;
    assert.ok(dary > 0, `${c.id}: урожай Даров`);
    const perHour = (dary / c.growSeconds) * 3600;
    assert.ok(perHour >= prevPerHour, `${c.id}: в час выгоднее более коротких посадок`);
    prevPerHour = perHour;
  }
  assert.ok(START_PLOTS >= 1 && START_PLOTS <= MAX_PLOTS);
  const plotsFromUpgrades = CONTENT.upgrades
    .filter((u) => u.effects.some((e) => e.target === 'plots'))
    .reduce((sum, u) => sum + u.maxLevel * u.effects.find((e) => e.target === 'plots')!.value, 0);
  assert.equal(START_PLOTS + plotsFromUpgrades, MAX_PLOTS, 'все грядки можно докупить, но не больше предела');
});

test('у каждого объекта есть русский текст, лишних ключей нет', () => {
  const expected = new Set<string>();
  for (const x of items) {
    expected.add(textKey(x.kind, x.id, 'name'));
    if (KINDS_WITH_DESC.has(x.kind)) expected.add(textKey(x.kind, x.id, 'desc'));
  }
  for (const key of expected) {
    assert.ok(typeof RU[key] === 'string' && RU[key]!.trim().length > 0, `нет текста ${key}`);
  }
  // Пока в ru.ts только тексты данных; интерфейсные ключи (ui.*) появятся в S2.9 и сюда не попадают.
  for (const key of Object.keys(RU)) {
    if (!key.startsWith('ui.')) assert.ok(expected.has(key), `лишний ключ ${key}`);
  }
});

test('цвета ресурсов есть в палитре', () => {
  for (const r of CONTENT.resources) assert.ok(r.color in PALETTE, `${r.id}: нет токена ${r.color}`);
});
