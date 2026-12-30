import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gain } from '../src/core/state.ts';
import { AutoSaver, type SaveReason } from '../src/save/autosave.ts';
import { SaveError } from '../src/save/errors.ts';
import { SaveSession } from '../src/save/session.ts';
import { MemoryStorage } from '../src/save/storage.ts';
import { SAVE_KEYS } from '../src/save/store.ts';

function clock(start = 0) {
  let t = start;
  return { now: () => t, set: (v: number) => (t = v), add: (ms: number) => (t += ms) };
}

test('автосохранение раз в 10 секунд, не чаще', () => {
  const c = clock();
  const log: SaveReason[] = [];
  const a = new AutoSaver((r) => (log.push(r), true), c.now);
  for (let i = 0; i < 600; i++) {
    c.add(50); // 30 секунд кадрами по 50 мс
    a.update();
  }
  assert.deepEqual(log, ['interval', 'interval', 'interval']);
  assert.equal(a.lastSavedAt, 30_000);
});

test('сворачивание пишет сразу, повтор в течение секунды пропускается', () => {
  const c = clock();
  const log: SaveReason[] = [];
  const a = new AutoSaver((r) => (log.push(r), true), c.now);
  c.add(3_000);
  assert.equal(a.flush('hidden'), true);
  c.add(5);
  assert.equal(a.flush('pagehide'), false, 'pagehide сразу после hidden');
  assert.equal(a.flush('manual'), true, 'ручное — всегда');
  c.add(2_000);
  assert.equal(a.flush('pagehide'), true);
  assert.deepEqual(log, ['hidden', 'manual', 'pagehide']);
  // Период отсчитывается от последней записи.
  c.add(9_000);
  assert.equal(a.update(), false);
  c.add(1_000);
  assert.equal(a.update(), true);
});

test('неудачная запись повторяется через период, а не каждый кадр', () => {
  const c = clock();
  let calls = 0;
  const a = new AutoSaver(() => (calls++, false), c.now);
  for (let i = 0; i < 400; i++) {
    c.add(50);
    a.update();
  }
  assert.equal(calls, 2);
  assert.equal(a.failureCount, 2);
  assert.equal(a.lastSavedAt, null);
});

test('часы перевели назад — автосохранение не замирает', () => {
  const c = clock(1_000_000);
  let calls = 0;
  const a = new AutoSaver(() => (calls++, true), c.now);
  c.set(500_000);
  a.update();
  c.add(10_000);
  a.update();
  assert.equal(calls, 1);
});

test('выключенное автосохранение не пишет ничего', () => {
  const c = clock();
  let calls = 0;
  const a = new AutoSaver(() => (calls++, true), c.now);
  a.disable();
  c.add(60_000);
  a.update();
  a.flush('manual');
  assert.equal(calls, 0);
  a.enable();
  assert.equal(a.flush('hidden'), true);
});

test('сессия: прогресс переживает «перезапуск» игры', () => {
  const mem = new MemoryStorage();
  const c = clock(1_000);
  const s1 = new SaveSession(mem, c.now);
  assert.equal(s1.loaded.source, 'new');
  gain(s1.state, 'zhiva', 99);
  c.add(10_000);
  s1.update();
  gain(s1.state, 'zhiva', 1); // после автосохранения
  s1.flush('pagehide');
  const s2 = new SaveSession(mem, c.now);
  assert.equal(s2.loaded.source, 'main');
  assert.ok(s2.state.resources['zhiva']!.eq(100));
});

test('сессия: импорт и сброс меняют поля, ссылка на состояние та же', () => {
  const mem = new MemoryStorage();
  const c = clock(1_000);
  const donor = new SaveSession(new MemoryStorage(), c.now);
  gain(donor.state, 'skazy', 5);
  const code = donor.exportString();

  const s = new SaveSession(mem, c.now);
  const ref = s.state;
  assert.deepEqual(s.importString(code), []);
  assert.equal(s.state, ref);
  assert.ok(ref.resources['skazy']!.eq(5));
  assert.ok(new SaveSession(mem, c.now).state.resources['skazy']!.eq(5), 'импорт сразу записан');

  assert.throws(() => s.importString('DREVO1.xxxx'), (e: unknown) => e instanceof SaveError);
  assert.ok(ref.resources['skazy']!.eq(5), 'испорченный импорт ничего не меняет');

  c.add(1);
  s.reset();
  assert.equal(s.state, ref);
  assert.deepEqual(ref.resources, {});
  assert.equal(ref.createdAt, 1_001);
  assert.equal(mem.getItem(SAVE_KEYS.backup), null, 'сброс стирает запасную копию');
  assert.equal(new SaveSession(mem, c.now).loaded.source, 'main');
});

test('сессия сообщает о каждой записи', () => {
  const seen: string[] = [];
  const s = new SaveSession(new MemoryStorage(), () => 0, { onSave: (r, res) => seen.push(`${r}:${res.ok}`) });
  s.flush('manual');
  assert.deepEqual(seen, ['manual:true']);
  assert.equal(s.lastResult?.ok, true);
});
