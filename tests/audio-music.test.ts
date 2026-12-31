import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MODES, TAIL_SECONDS, TRACKS, TrackRenderer, compose, degreeToMidi, loopFrequency, loopSeconds, mulberry32, renderTrack } from '../src/audio/model/compose.ts';
import { FADE } from '../src/audio/model/mix.ts';
import { MusicDirector } from '../src/audio/model/music.ts';

const near = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) <= eps;

test('смена музыки по равной мощности: сумма квадратов 1 всю смену', () => {
  const d = new MusicDirector();
  d.play('heart', 0, 1000);
  assert.ok(near(d.gain('heart', 1000), 1));
  assert.equal(d.play('heart', 1000), false);
  d.play('dusk', 2000, 1000);
  for (let t = 2000; t <= 3000; t += 50) {
    const a = d.gain('heart', t);
    const b = d.gain('dusk', t);
    assert.ok(near(a * a + b * b, 1, 1e-9), `t=${t}: ${a}² + ${b}²`);
  }
  assert.equal(d.current, 'dusk');
  assert.deepEqual(d.collect(3000), ['heart']);
  assert.deepEqual(d.plan(3000).map((x) => x.id), ['dusk']);
});

test('первая тема появляется медленнее, чем смена', () => {
  const d = new MusicDirector();
  d.play('heart', 0);
  assert.ok(d.fade('heart')?.done(FADE.musicIn) === true);
  assert.ok(d.fade('heart')?.done(FADE.cross) === false);
});

test('вернулись к уходящей теме посреди смены — она поднимается со своего места', () => {
  const d = new MusicDirector();
  d.play('heart', 0, 1000);
  d.play('dusk', 1000, 1000);
  const mid = d.gain('heart', 1500);
  d.play('heart', 1500, 1000);
  assert.ok(near(d.gain('heart', 1500), mid));
  assert.ok(d.gain('heart', 1600) > mid);
  assert.ok(d.gain('dusk', 1600) < d.gain('dusk', 1500));
  assert.ok(near(d.gain('heart', 2000), 1));
  d.stop(2000, 500);
  assert.equal(d.current, null);
  assert.equal(d.gain('heart', 2500), 0);
  assert.deepEqual(d.collect(2500).toSorted(), ['dusk', 'heart']);
});

test('лад и ступени: ре дорийский, переход через октаву', () => {
  const s = { root: 50, mode: 'dorian' as const };
  assert.equal(degreeToMidi(s, 0), 50);
  assert.equal(degreeToMidi(s, 2), 53);
  assert.equal(degreeToMidi(s, 7), 62);
  assert.equal(degreeToMidi(s, -7), 38);
  assert.equal(degreeToMidi(s, -1), 48);
  assert.equal(MODES.dorian.length, 7);
});

test('ноты: в ладу, в пределах петли, детерминированы; свирель только там, где задана', () => {
  for (const spec of Object.values(TRACKS)) {
    const notes = compose(spec);
    assert.deepEqual(notes, compose(spec));
    const len = loopSeconds(spec);
    const pcs = new Set(MODES[spec.mode].map((x) => (spec.root + x) % 12));
    for (const n of notes) {
      assert.ok(n.t >= 0 && n.t < len, `${spec.id}: нота вне петли`);
      assert.ok(pcs.has(((n.midi % 12) + 12) % 12), `${spec.id}: нота ${n.midi} не из лада`);
    }
    assert.equal(notes.some((n) => n.inst === 'flute'), spec.flute);
  }
});

test('бурдон: частота подогнана под целое число периодов петли', () => {
  const f = loopFrequency(73.416, 50.526);
  assert.ok(Number.isInteger(Math.round(f * 50.526 * 1e6) / 1e6));
  assert.ok(Math.abs(f - 73.416) < 0.02);
});

test('рендер: длина петли, без перегруза и NaN, шов без скачка', () => {
  const spec = TRACKS.dusk;
  const r = renderTrack(spec);
  const n = Math.round(loopSeconds(spec) * r.sampleRate);
  assert.equal(r.left.length, n);
  assert.equal(r.right.length, n);
  let peak = 0;
  let maxStep = 0;
  for (let i = 0; i < n; i++) {
    const v = r.left[i] ?? Number.NaN;
    assert.ok(Number.isFinite(v));
    peak = Math.max(peak, Math.abs(v), Math.abs(r.right[i] ?? 0));
    if (i > 0) maxStep = Math.max(maxStep, Math.abs(v - (r.left[i - 1] ?? 0)));
  }
  assert.ok(near(peak, 0.8, 1e-6));
  // Шов петли (последний → первый отсчёт) не резче обычного соседства отсчётов.
  const seam = Math.abs((r.left[0] ?? 0) - (r.left[n - 1] ?? 0));
  assert.ok(seam <= maxStep, `шов ${seam} > ${maxStep}`);
  assert.ok(TAIL_SECONDS >= 4);
});

test('пошаговый рендер = целиком; прогресс растёт до 1', () => {
  const spec = { ...TRACKS.dusk, bars: 2 };
  const whole = renderTrack(spec);
  const r = new TrackRenderer(spec);
  let last = -1;
  while (!r.done) {
    assert.ok(r.progress > last);
    last = r.progress;
    r.step();
  }
  assert.equal(r.progress, 1);
  assert.deepEqual(r.result?.left, whole.left);
});

test('генератор детерминирован и в [0, 1)', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 1000; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});
