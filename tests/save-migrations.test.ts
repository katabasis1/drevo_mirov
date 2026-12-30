import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAVE_VERSION } from '../src/core/version.ts';
import { SaveError } from '../src/save/errors.ts';
import { MIGRATIONS, migrate, type Migration } from '../src/save/migrations.ts';
import { fromSaveData } from '../src/save/schema.ts';
import { SAVE_FIXTURES } from './fixtures/saves.ts';

const code = (c: string) => (e: unknown) => e instanceof SaveError && e.code === c;

test('для каждой старой версии есть шаг миграции', () => {
  for (let v = 1; v < SAVE_VERSION; v++) assert.equal(typeof MIGRATIONS[v], 'function', `нет миграции ${v} → ${v + 1}`);
  assert.equal(MIGRATIONS[SAVE_VERSION], undefined, 'шаг с текущей версии не нужен');
});

test('цепочка шагов применяется по порядку и проставляет версию', () => {
  const chain: Record<number, Migration> = {
    1: ({ coins, ...rest }) => ({ ...rest, gold: coins }),
    2: (r) => ({ ...r, gold: String(r['gold']) + '!' }),
  };
  const raw = { version: 1, coins: 5 };
  const res = migrate(raw, 3, chain);
  assert.equal(res.from, 1);
  assert.equal(res.steps, 2);
  assert.deepEqual(res.data, { version: 3, gold: '5!' });
  assert.deepEqual(raw, { version: 1, coins: 5 }, 'исходный объект не изменён');
});

test('текущая версия проходит без шагов', () => {
  const res = migrate({ version: SAVE_VERSION, a: 1 });
  assert.equal(res.steps, 0);
  assert.deepEqual(res.data, { version: SAVE_VERSION, a: 1 });
});

test('сохранение из будущей версии — ошибка future', () => {
  assert.throws(() => migrate({ version: SAVE_VERSION + 1 }), code('future'));
});

test('нет шага — ошибка gap; нет версии — ошибка format', () => {
  assert.throws(() => migrate({ version: 1 }, 3, { 1: (r) => r }), code('gap'));
  for (const bad of [null, [], { version: 0 }, { version: '1' }, { version: 1.5 }, {}]) {
    assert.throws(() => migrate(bad), code('format'));
  }
  assert.throws(() => migrate({ version: 1 }, 2, { 1: () => 5 as never }), code('format'));
});

test('образцы сохранений всех версий из tests/fixtures/saves.ts читаются', () => {
  for (let v = 1; v <= SAVE_VERSION; v++) {
    const raw = SAVE_FIXTURES[v];
    assert.ok(raw !== undefined, `нет образца сохранения версии ${v}`);
    const { state, issues } = fromSaveData(migrate(raw).data);
    assert.deepEqual(issues, [], `v${v}: ${issues.join('; ')}`);
    assert.ok(state.resources['zhiva']!.gt(0), `v${v}: жива на месте`);
  }
});
