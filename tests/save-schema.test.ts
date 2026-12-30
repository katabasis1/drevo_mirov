import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, gain } from '../src/core/state.ts';
import { SAVE_VERSION } from '../src/core/version.ts';
import { SaveError } from '../src/save/errors.ts';
import { fromSaveData, toSaveData } from '../src/save/schema.ts';

function sample() {
  const s = createState(1_000);
  gain(s, 'zhiva', '1.25e42');
  gain(s, 'skazy', 7);
  s.levels['svetlyachok'] = 12;
  s.tiers = 3;
  s.flags['tutorial.done'] = true;
  s.assign['pisar'] = 2;
  s.plots = [
    { crop: 'repka', plantedAt: 5_000 },
    { crop: null, plantedAt: 0 },
  ];
  s.charms['ober'] = 90_000;
  s.stats['taps'] = 314;
  s.lastTickAt = 60_000;
  s.playSeconds = 59;
  return s;
}

test('сохранение и чтение дают то же состояние', () => {
  const s = sample();
  const json = JSON.parse(JSON.stringify(toSaveData(s))) as unknown;
  const { state, issues } = fromSaveData(json);
  assert.deepEqual(issues, []);
  assert.equal(state.version, SAVE_VERSION);
  assert.ok(state.resources['zhiva']!.eq('1.25e42'));
  assert.ok(state.earnedTotal['skazy']!.eq(7));
  assert.deepEqual(state.levels, s.levels);
  assert.deepEqual(state.plots, s.plots);
  assert.deepEqual(state.charms, s.charms);
  assert.equal(state.tiers, 3);
  assert.equal(state.lastTickAt, 60_000);
  assert.deepEqual(toSaveData(state), toSaveData(s));
});

test('не объект или чужая версия — ошибка format', () => {
  for (const bad of [null, 42, 'x', [], {}, { version: SAVE_VERSION + 1 }]) {
    assert.throws(() => fromSaveData(bad), (e: unknown) => e instanceof SaveError && e.code === 'format');
  }
});

test('испорченные поля заменяются, остальное сохраняется', () => {
  const data = JSON.parse(JSON.stringify(toSaveData(sample()))) as Record<string, unknown>;
  data['resources'] = { zhiva: 'abc', skazy: '-5', dary: '3e5', kolca: 12 };
  data['levels'] = { a: 3, b: -1, c: 2.5, d: '4' };
  data['tiers'] = 99;
  data['flags'] = 'да';
  data['plots'] = [{ crop: 'repka', plantedAt: 'вчера' }, 7, { crop: null, plantedAt: 3 }];
  data['playSeconds'] = Number.NaN;
  delete data['stats'];
  const { state, issues } = fromSaveData(data);
  assert.ok(issues.length >= 8, issues.join('; '));
  assert.deepEqual(Object.keys(state.resources).toSorted(), ['dary', 'kolca']);
  assert.ok(state.resources['dary']!.eq(300_000));
  assert.deepEqual(state.levels, { a: 3 });
  assert.equal(state.tiers, 5, 'ярус ограничен данными игры');
  assert.deepEqual(state.flags, {});
  assert.deepEqual(state.plots, [
    { crop: null, plantedAt: 0 },
    { crop: null, plantedAt: 0 },
    { crop: null, plantedAt: 0 },
  ]);
  assert.equal(state.playSeconds, 0);
  assert.deepEqual(state.stats, {});
  assert.ok(state.earnedTotal['zhiva']!.eq('1.25e42'), 'целые поля не тронуты');
});

test('прототип и огромные словари не проходят', () => {
  const data = JSON.parse(JSON.stringify(toSaveData(createState(0)))) as Record<string, unknown>;
  data['levels'] = JSON.parse('{"__proto__": 5, "ok": 1}') as unknown;
  const many: Record<string, number> = {};
  for (let i = 0; i < 2500; i++) many['k' + i] = 1;
  data['stats'] = many;
  const { state, issues } = fromSaveData(data);
  assert.deepEqual(Object.keys(state.levels), ['ok']);
  assert.equal(Object.getPrototypeOf(state.levels), Object.prototype, 'прототип не подменён');
  assert.equal(Object.keys(state.stats).length, 2000);
  assert.ok(issues.some((m) => m.includes('недопустимый id')));
});

test('время последнего тика не раньше создания', () => {
  const data = JSON.parse(JSON.stringify(toSaveData(createState(10_000)))) as Record<string, unknown>;
  data['lastTickAt'] = 5_000;
  const { state, issues } = fromSaveData(data);
  assert.equal(state.createdAt, 5_000);
  assert.equal(issues.length, 1);
});
