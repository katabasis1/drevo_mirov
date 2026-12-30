import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameClock } from '../src/platform/clock.ts';
import { GameplayTracker } from '../src/platform/gameplay.ts';
import { baseLang, resolveLang } from '../src/platform/lang.ts';
import { MockPlatform } from '../src/platform/mock.ts';

const T0 = 1_800_000_000_000;

// ——— язык ———

test('язык: основа ISO 639-1 из любых написаний', () => {
  assert.equal(baseLang('ru'), 'ru');
  assert.equal(baseLang('ru-RU'), 'ru');
  assert.equal(baseLang(' EN_us '), 'en');
  assert.equal(baseLang('zh-Hans-CN'), 'zh');
  assert.equal(baseLang(''), '');
  assert.equal(baseLang('русский'), '');
  assert.equal(baseLang(undefined), '');
  assert.equal(baseLang(42), '');
});

test('язык: русский для русскоязычной аудитории, английский для остальных, мусор → запасной', () => {
  for (const l of ['ru', 'be', 'kk', 'uk', 'uz', 'ru-KZ']) assert.equal(resolveLang(l), 'ru', l);
  for (const l of ['en', 'tr', 'de', 'es', 'pt-BR', 'ja', 'ar']) assert.equal(resolveLang(l), 'en', l);
  assert.equal(resolveLang(''), 'ru');
  assert.equal(resolveLang(null, 'en'), 'en');
});

// ——— разметка геймплея ———

function tracker() {
  const calls: string[] = [];
  const t = new GameplayTracker({ start: () => calls.push('start'), stop: () => calls.push('stop') });
  return { t, calls };
}

test('геймплей: до готовности ни start, ни stop; после — один start', () => {
  const { t, calls } = tracker();
  t.setStopped('hidden', true);
  t.setStopped('hidden', false);
  assert.deepEqual(calls, []);
  t.markReady();
  t.markReady();
  assert.deepEqual(calls, ['start']);
  assert.equal(t.status().active, true);
});

test('геймплей: свои причины остановки складываются, start — когда снята последняя', () => {
  const { t, calls } = tracker();
  t.markReady();
  t.setStopped('hidden', true);
  t.setStopped('menu', true);
  t.setStopped('hidden', true);
  t.setStopped('hidden', false);
  assert.deepEqual(calls, ['start', 'stop']);
  t.setStopped('menu', false);
  assert.deepEqual(calls, ['start', 'stop', 'start']);
  assert.deepEqual(t.status().reasons, []);
});

test('геймплей: пауза платформы — stop и start шлёт сама платформа, мы не дублируем', () => {
  const { t, calls } = tracker();
  t.markReady();
  t.platformPause();
  t.platformPause();
  assert.equal(t.status().active, false);
  t.platformResume();
  t.platformResume();
  assert.deepEqual(calls, ['start']);
  assert.equal(t.status().active, true);
});

test('геймплей: пауза платформы при остановленной игре — после resume платформа start не шлёт, и мы тоже', () => {
  const { t, calls } = tracker();
  t.markReady();
  t.setStopped('menu', true);
  t.platformPause();
  t.platformResume();
  assert.deepEqual(calls, ['start', 'stop']);
  assert.equal(t.status().active, false);
  t.setStopped('menu', false);
  assert.deepEqual(calls, ['start', 'stop', 'start']);
});

test('геймплей: меню открыли во время паузы платформы — после resume досылаем stop', () => {
  const { t, calls } = tracker();
  t.markReady();
  t.platformPause();
  t.setStopped('menu', true);
  assert.deepEqual(calls, ['start'], 'во время паузы молчим');
  t.platformResume();
  assert.deepEqual(calls, ['start', 'stop']);
  assert.equal(t.status().active, false);
});

test('геймплей: реклама при запуске — пауза до готовности, start один раз после resume', () => {
  const { t, calls } = tracker();
  t.platformPause();
  t.markReady();
  assert.deepEqual(calls, []);
  t.platformResume();
  assert.deepEqual(calls, ['start']);
  assert.equal(t.status().starts, 1);
});

test('геймплей: вкладку свернули — и наша причина, и пауза платформы в любом порядке дают один stop и один start', () => {
  for (const order of [0, 1]) {
    const { t, calls } = tracker();
    t.markReady();
    if (order === 0) {
      t.setStopped('hidden', true);
      t.platformPause();
    } else {
      t.platformPause();
      t.setStopped('hidden', true);
    }
    // Возвращаемся тоже в обоих порядках.
    if (order === 0) {
      t.setStopped('hidden', false);
      t.platformResume();
    } else {
      t.platformResume();
      t.setStopped('hidden', false);
    }
    assert.equal(t.status().active, true, `порядок ${order}`);
    assert.ok(calls.filter((c) => c === 'start').length <= 2, `порядок ${order}: ${calls.join(',')}`);
    // Подряд не бывает двух одинаковых вызовов.
    for (let i = 1; i < calls.length; i++) assert.notEqual(calls[i], calls[i - 1], `порядок ${order}: ${calls.join(',')}`);
  }
});

// ——— часы ———

function fakeDevice(start = T0) {
  let t = start;
  return { read: () => t, set: (v: number) => (t = v), add: (d: number) => (t += d) };
}

test('часы: без источника — часы устройства', () => {
  const d = fakeDevice();
  const c = new GameClock(d.read);
  assert.equal(c.now(), T0);
  d.add(1000);
  assert.equal(c.now(), T0 + 1000);
  assert.equal(c.hasSource, false);
});

test('часы: источник (сервер) главнее устройства, сдвиг запоминается', () => {
  const d = fakeDevice();
  const c = new GameClock(d.read);
  let server = T0 + 3_600_000;
  c.setSource(() => server);
  assert.equal(c.now(), server);
  assert.equal(c.state().offsetMs, 3_600_000);
  d.set(T0 + 999_999_999); // перевели часы устройства — время игры не изменилось
  assert.equal(c.now(), server);
  server += 500;
  assert.equal(c.now(), server);
});

test('часы: сбой источника — устройство с последним сдвигом, ошибки считаются', () => {
  const d = fakeDevice();
  const c = new GameClock(d.read);
  let v: unknown = T0 + 10_000;
  c.setSource(() => v as number);
  assert.equal(c.now(), T0 + 10_000);
  for (const bad of [Number.NaN, -1, 0, 1e20, 'x', undefined]) {
    v = bad;
    d.add(100);
    assert.equal(c.now(), d.read() + 10_000, String(bad));
  }
  assert.equal(c.state().failures, 6);
  c.setSource(() => {
    throw new Error('SDK упал');
  });
  d.add(100);
  assert.equal(c.now(), d.read() + 10_000);
});

test('часы: мелкий откат назад сглаживается, крупный проходит как есть', () => {
  const d = fakeDevice();
  const c = new GameClock(d.read);
  let server = T0;
  c.setSource(() => server);
  assert.equal(c.now(), T0);
  server = T0 - 1500;
  assert.equal(c.now(), T0, 'пересинхронизация на 1,5 с назад не видна');
  server = T0 + 100;
  assert.equal(c.now(), T0 + 100);
  server = T0 - 3_600_000;
  assert.equal(c.now(), T0 - 3_600_000, 'час назад — пусть разбирается offline.ts');
});

test('часы: смена источника не «замораживает» время, если новый отстаёт', () => {
  const d = fakeDevice(T0 + 3_600_000); // часы устройства спешат на час
  const c = new GameClock(d.read);
  assert.equal(c.now(), T0 + 3_600_000);
  c.setSource(() => T0);
  assert.equal(c.now(), T0);
});

// ——— заглушка ———

test('заглушка: язык, готовность и разметка как у Яндекса', () => {
  const p = new MockPlatform({ clock: new GameClock(() => T0), lang: 'en-GB' });
  assert.equal(p.lang, 'en');
  assert.equal(p.now(), T0);
  p.markReady();
  p.markReady();
  p.setStopped('hidden', true);
  p.setStopped('hidden', false);
  assert.deepEqual(p.calls, ['ready', 'start', 'stop', 'start']);
  const s = p.status();
  assert.equal(s.kind, 'mock');
  assert.equal(s.clock, 'device');
  assert.equal(s.gameplay.ready, true);
});

test('заглушка: реклама при запуске — пауза до готовности, снятие по таймеру, подписчики получают оба события', () => {
  let fire: (() => void) | null = null;
  let delay = 0;
  const p = new MockPlatform({
    clock: new GameClock(() => T0),
    startupAdMs: 3000,
    setTimer: (fn, ms) => {
      fire = fn;
      delay = ms;
    },
  });
  const seen: boolean[] = [];
  p.onPause((paused) => seen.push(paused));
  assert.equal(delay, 3000);
  assert.equal(p.status().gameplay.platformPaused, true);
  p.markReady();
  assert.deepEqual(p.calls, ['pause', 'ready']);
  (fire as unknown as () => void)();
  assert.deepEqual(p.calls, ['pause', 'ready', 'resume', 'start']);
  assert.deepEqual(seen, [false]);
  p.pause();
  p.pause();
  p.resume();
  assert.deepEqual(seen, [false, true, false]);
});

test('заглушка: отписка от паузы работает', () => {
  const p = new MockPlatform({ clock: new GameClock(() => T0) });
  let n = 0;
  const off = p.onPause(() => n++);
  p.pause();
  off();
  p.resume();
  assert.equal(n, 1);
});
