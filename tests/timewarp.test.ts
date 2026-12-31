import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EconomyLoop } from '../src/core/loop.ts';
import { CLOCK_MAX_STAT } from '../src/core/offline.ts';
import { tickEconomy } from '../src/core/production.ts';
import { cloneState, createState, getRes, type GameState } from '../src/core/state.ts';
import { shiftTime, TimeWarp } from '../src/core/timewarp.ts';

const T0 = 1_800_000_000_000;
const near = (a: number, b: number, msg?: string) =>
  assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)), msg ?? `${a} ≈ ${b}`);
const zhiva = (s: GameState) => getRes(s, 'zhiva').toNumber();

function farm(): GameState {
  const s = createState(T0);
  s.levels['svetlyachok'] = 10;
  return s;
}

test('shiftTime сдвигает все отметки времени, кроме пустых грядок', () => {
  const s = createState(T0);
  s.stats[CLOCK_MAX_STAT] = T0;
  s.charms['x'] = T0 + 60_000;
  s.plots = [
    { crop: 'a', plantedAt: T0 - 1000 },
    { crop: null, plantedAt: 0 },
  ];
  shiftTime(s, 5000);
  assert.equal(s.lastTickAt, T0 - 5000);
  assert.equal(s.createdAt, T0 - 5000);
  assert.equal(s.stats[CLOCK_MAX_STAT], T0 - 5000);
  assert.equal(s.charms['x'], T0 + 55_000);
  assert.equal(s.plots[0]!.plantedAt, T0 - 6000);
  assert.equal(s.plots[1]!.plantedAt, 0);
  for (const bad of [0, -1, Number.NaN, Infinity]) {
    const c = cloneState(s);
    shiftTime(c, bad);
    assert.deepEqual(c, s, `ms = ${bad}`);
  }
});

test('×10: за 10 с реального времени экономика проходит 100 с — как 100 с обычной игры', () => {
  const fast = farm();
  const plain = farm();
  const loop = new EconomyLoop(fast);
  const warp = new TimeWarp();
  warp.setSpeed(10);
  for (let t = 0; t <= 10_000; t += 50) {
    warp.advance(fast, T0 + t, (at) => loop.update(at));
    loop.update(T0 + t);
  }
  for (let i = 0; i < 1000; i++) tickEconomy(plain, 0.1, T0 + (i + 1) * 100);
  near(fast.playSeconds, 100);
  near(zhiva(fast), zhiva(plain));
  near(warp.totalMs, 90_000);
  assert.ok(zhiva(fast) > 0);
});

test('×100 при медленных кадрах: время досчитывается порциями, доход в отсутствие не включается', () => {
  const s = farm();
  const loop = new EconomyLoop(s);
  const warp = new TimeWarp();
  warp.setSpeed(100);
  const offline: unknown[] = [];
  const update = (at: number) => {
    const r = loop.update(at);
    if (r.offline) offline.push(r.offline);
  };
  // Кадры по 300 мс, как в браузере без видеокарты: 29,7 с лишнего времени за кадр.
  for (let t = 0; t <= 3000; t += 300) {
    warp.advance(s, T0 + t, update);
    update(T0 + t);
  }
  assert.deepEqual(offline, []);
  near(warp.totalMs, 10 * 300 * 99);
  near(s.playSeconds, 300, `${s.playSeconds}`);
});

test('maxPerFrameMs ограничивает добавку за кадр', () => {
  const s = farm();
  const warp = new TimeWarp(1000, 3000, 5000);
  warp.setSpeed(100);
  warp.advance(s, T0, () => {});
  let calls = 0;
  assert.equal(warp.advance(s, T0 + 100, () => calls++), 5000);
  assert.equal(calls, 2, 'порции 3000 + 2000');
  assert.equal(s.lastTickAt, T0 - 5000);
});

test('длинный кадр (пауза, свёрнутая вкладка) не ускоряется; skip() сбрасывает отсчёт', () => {
  const s = farm();
  const warp = new TimeWarp();
  warp.setSpeed(100);
  const go = (t: number) => warp.advance(s, t, () => {});
  assert.equal(go(T0), 0, 'первый кадр — только отсчёт');
  assert.equal(go(T0 + 2000), 0, 'кадр 2 с не ускоряем');
  assert.equal(go(T0 + 2010), 990);
  warp.skip();
  assert.equal(go(T0 + 2020), 0);
  assert.equal(go(T0 + 2010), 0, 'часы назад');
  assert.equal(go(Number.NaN), 0);
});

test('×1 ничего не сдвигает; скорость — от 1 до 1000', () => {
  const s = farm();
  const warp = new TimeWarp();
  warp.advance(s, T0, () => {});
  assert.equal(warp.advance(s, T0 + 16, () => {}), 0);
  assert.equal(s.lastTickAt, T0);
  for (const [v, want] of [[0, 1], [-5, 1], [Number.NaN, 1], [10, 10], [1e9, 1000]] as const) {
    warp.setSpeed(v);
    assert.equal(warp.speed, want);
  }
});

test('ускорение не ломает доход в отсутствие при следующем запуске', () => {
  const s = farm();
  const loop = new EconomyLoop(s);
  const warp = new TimeWarp();
  warp.setSpeed(100);
  for (let t = 0; t <= 1000; t += 16) {
    warp.advance(s, T0 + t, (at) => loop.update(at));
    loop.update(T0 + t);
  }
  // Отметки ушли в прошлое — значит, следующий запуск через 30 мин начислит ровно 30 мин отсутствия.
  assert.ok(s.lastTickAt <= T0 + 1000);
  const r = loop.update(T0 + 1000 + 30 * 60_000);
  assert.ok(r.offline);
  assert.equal(r.offline.clock, 'ok');
  // Остаток короче шага (0,1 с) переносится — допускаем его.
  assert.ok(Math.abs(r.offline.awaySeconds - 1800) < 0.1, `${r.offline.awaySeconds}`);
});
