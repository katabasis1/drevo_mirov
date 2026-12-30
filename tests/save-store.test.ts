import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, gain, type GameState } from '../src/core/state.ts';
import { encodeSave, fnv1a } from '../src/save/codec.ts';
import { toSaveData } from '../src/save/schema.ts';
import { MemoryStorage, type KeyValueStorage } from '../src/save/storage.ts';
import { SAVE_KEYS, SaveStore } from '../src/save/store.ts';

function withZhiva(n: number): GameState {
  const s = createState(0);
  gain(s, 'zhiva', n);
  return s;
}

function zhiva(s: GameState): string {
  return (s.resources['zhiva'] ?? '0').toString();
}

function setup() {
  const mem = new MemoryStorage();
  let t = 1_000;
  const store = new SaveStore(mem, () => t);
  return { mem, store, tick: (ms: number) => (t += ms) };
}

test('пустое хранилище — новая игра без ошибок', () => {
  const { store } = setup();
  const o = store.load();
  assert.equal(o.source, 'new');
  assert.deepEqual(o.errors, []);
  assert.equal(o.state.createdAt, 1_000);
  assert.equal(o.blocked, false);
});

test('сохранили — загрузили то же; прежняя запись уходит в запасную копию', () => {
  const { mem, store, tick } = setup();
  assert.deepEqual(store.save(withZhiva(10)).ok, true);
  assert.equal(mem.getItem(SAVE_KEYS.backup), null);
  tick(10_000);
  store.save(withZhiva(20));
  const o = new SaveStore(mem, () => 0).load();
  assert.equal(o.source, 'main');
  assert.equal(zhiva(o.state), '20');
  assert.equal(o.savedAt, 11_000);
  const bak = new SaveStore(mem, () => 0);
  mem.setItem(SAVE_KEYS.main, 'мусор');
  assert.equal(zhiva(bak.load().state), '10');
});

test('испорченный main: берём запасную копию, порченую кладём в карантин и не тащим в backup', () => {
  const { mem, store } = setup();
  store.save(withZhiva(10));
  store.save(withZhiva(20));
  const good = mem.getItem(SAVE_KEYS.main)!;
  const bad = good.slice(0, good.length / 2);
  mem.setItem(SAVE_KEYS.main, bad);

  const s2 = new SaveStore(mem, () => 5);
  const o = s2.load();
  assert.equal(o.source, 'backup');
  assert.equal(zhiva(o.state), '10');
  assert.deepEqual(o.errors.map((e) => [e.slot, e.code]), [['main', 'format']]);
  assert.equal(mem.getItem(SAVE_KEYS.broken), bad);

  s2.save(withZhiva(11));
  assert.equal(zhiva(new SaveStore(mem, () => 0).load().state), '11');
  assert.ok(!mem.getItem(SAVE_KEYS.backup)!.startsWith(bad), 'в запасной копии не порченая запись');
});

test('подмена числа в main ловится контрольной суммой', () => {
  const { mem, store } = setup();
  store.save(withZhiva(10));
  store.save(withZhiva(20));
  mem.setItem(SAVE_KEYS.main, mem.getItem(SAVE_KEYS.main)!.replace('"20"', '"9e99"'));
  const o = new SaveStore(mem, () => 0).load();
  assert.equal(o.source, 'backup');
  assert.equal(o.errors[0]!.code, 'checksum');
});

test('обе записи испорчены — новая игра и список ошибок', () => {
  const mem = new MemoryStorage();
  mem.setItem(SAVE_KEYS.main, '{');
  mem.setItem(SAVE_KEYS.backup, 'null');
  const o = new SaveStore(mem, () => 42).load();
  assert.equal(o.source, 'new');
  assert.equal(o.state.createdAt, 42);
  assert.equal(o.errors.length, 2);
});

test('сохранение из новой версии игры не перезаписывается', () => {
  const mem = new MemoryStorage();
  const json = JSON.stringify({ ...toSaveData(withZhiva(500)), version: 99 });
  const future = `{"game":"drevo-mirov","savedAt":1,"sum":"${fnv1a(json)}","data":${json}}`;
  mem.setItem(SAVE_KEYS.main, future);
  mem.setItem(SAVE_KEYS.backup, encodeSave(withZhiva(7), 0));
  const store = new SaveStore(mem, () => 0);
  const o = store.load();
  assert.equal(o.blocked, true);
  assert.equal(o.source, 'backup');
  const r = store.save(withZhiva(8));
  assert.equal(r.ok, false);
  assert.equal(mem.getItem(SAVE_KEYS.main), future, 'запись новой версии цела');
  assert.equal(mem.getItem(SAVE_KEYS.broken), null, 'это не порча — в карантин не кладём');
  store.clear();
  assert.equal(store.save(withZhiva(8)).ok, true, 'после явного сброса писать можно');
});

test('ошибка хранилища (нет места, запрет) не роняет игру', () => {
  const broken: KeyValueStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => {},
  };
  const store = new SaveStore(broken, () => 0);
  const o = store.load();
  assert.equal(o.source, 'new');
  assert.deepEqual(o.errors.map((e) => e.code), ['storage', 'storage']);
  const r = store.save(withZhiva(1));
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.reason === 'storage' && r.message.includes('Security'));
});

test('экспорт и импорт через store', () => {
  const { store } = setup();
  const s = store.exportString(withZhiva(123));
  const l = store.parseImport(s);
  assert.equal(zhiva(l.state), '123');
  assert.equal(l.savedAt, 1_000);
});
