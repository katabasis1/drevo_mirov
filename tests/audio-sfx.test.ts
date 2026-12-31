import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_VOICES, PENTATONIC, PitchPicker, SFX, SFX_IDS, SfxGate, semitonesToRate } from '../src/audio/model/sfx.ts';
import { ZZFX_DEFAULTS, peak, rms, zzfxDuration, zzfxParams, zzfxSamples } from '../src/audio/model/zzfx.ts';

/** Детерминированный генератор (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('ZzFX: массив из дизайнера с пропусками → параметры по именам', () => {
  // Пропуски `,,` из дизайнера в нашем коде пишем как undefined (линтер не любит дыры в массивах).
  const p = zzfxParams([undefined, undefined, 1675, undefined, 0.06, 0.24, 1, 1.82, undefined, undefined, 837, 0.06]);
  assert.equal(p.volume, ZZFX_DEFAULTS.volume);
  assert.equal(p.frequency, 1675);
  assert.equal(p.sustain, 0.06);
  assert.equal(p.shape, 1);
  assert.equal(p.pitchJump, 837);
  assert.equal(p.filter, 0);
});

test('ZzFX: длина как у оригинала, звук в пределах ±1, без щелчка в начале и в конце', () => {
  for (const sr of [44100, 48000]) {
    for (const id of SFX_IDS) {
      const s = zzfxSamples(SFX[id].zzfx, sr);
      assert.equal(s.length, Math.round(zzfxDuration(SFX[id].zzfx, sr) * sr), id);
      assert.ok(s.length > sr * 0.03, `${id}: слишком короткий`);
      assert.ok(s.length < sr * 2, `${id}: дольше 2 с`);
      assert.ok(peak(s) <= 1.0001, `${id}: перегруз ${peak(s)}`);
      assert.ok(rms(s) > 0.005, `${id}: почти тишина`);
      assert.ok(Math.abs(s[0] ?? 1) < 0.05, `${id}: щелчок в начале`);
      assert.ok(Math.abs(s[s.length - 1] ?? 1) < 0.05, `${id}: щелчок в конце`);
      assert.ok(s.every((v) => Number.isFinite(v)), `${id}: NaN в отсчётах`);
    }
  }
});

test('ZzFX: случайность через переданный генератор — звук повторяем', () => {
  const p = { ...SFX.buy.zzfx, randomness: 0.2 };
  const a = zzfxSamples(p, 44100, seeded(7));
  const b = zzfxSamples(p, 44100, seeded(7));
  const c = zzfxSamples(p, 44100, seeded(8));
  assert.deepEqual(a, b);
  assert.notEqual(a.join(), c.join());
});

test('разброс касаний: ступени пентатоники, не одна и та же подряд, расстройка в пределах', () => {
  const pick = new PitchPicker();
  const rng = seeded(1);
  const allowed = PENTATONIC.map((s) => semitonesToRate(s));
  let prev = -1;
  const seen = new Set<number>();
  for (let i = 0; i < 400; i++) {
    const r = pick.next(rng);
    const idx = allowed.findIndex((a) => Math.abs(1200 * Math.log2(r / a)) <= 12.0001);
    assert.ok(idx >= 0, `высота ${r} вне пентатоники`);
    assert.notEqual(idx, prev);
    prev = idx;
    seen.add(idx);
  }
  assert.equal(seen.size, PENTATONIC.length);
});

test('ограничитель: частые касания не звучат чаще промежутка, седьмой голос крадёт самый старый', () => {
  const g = new SfxGate();
  const rng = seeded(3);
  let played = 0;
  const stolen: number[] = [];
  // Скорость 0,5 — звук вдвое длиннее (~290 мс), голоса копятся.
  for (let t = 0; t < 400; t += 5) {
    const p = g.request('tap', t, rng, 0.5);
    if (p) {
      played++;
      stolen.push(...p.stop);
      assert.ok(g.active(t) <= SFX.tap.maxVoices);
    }
  }
  // 400 мс по 30 мс промежутка — 14 звуков (0, 30, …, 390).
  assert.equal(played, 14);
  assert.ok(stolen.length >= 1);
  assert.ok(g.stats().gap > 0);
});

test('«не хватает» без спама: один отказ на серию нажатий', () => {
  const g = new SfxGate();
  let played = 0;
  for (let t = 0; t < 390; t += 40) if (g.request('deny', t)) played++;
  assert.equal(played, 1);
  assert.ok(g.request('deny', 400));
});

test('общий предел голосов: не больше MAX_VOICES, лишние крадут старейшие', () => {
  const g = new SfxGate();
  const rng = seeded(5);
  let t = 0;
  for (let i = 0; i < 60; i++) {
    const id = SFX_IDS[i % SFX_IDS.length] ?? 'tap';
    g.request(id, t, rng);
    t += 13;
  }
  assert.ok(g.active(t) <= MAX_VOICES);
});

test('звук на будущее: монеты долетают по очереди и учитываются', () => {
  const g = new SfxGate();
  const plans = [0, 60, 120, 180, 240].map((at) => g.request('coin', at, seeded(at + 1)));
  assert.ok(plans.every((p) => p !== null));
  assert.equal(g.request('coin', 250), null);
  assert.equal(g.clear().length > 0, true);
  assert.equal(g.active(0), 0);
});

test('фанфары яруса приглушают музыку, касание — нет; длительность учитывает высоту', () => {
  const g = new SfxGate();
  assert.equal(g.request('tier', 0)?.duck, true);
  const p = g.request('tap', 0, () => 0.5, 2);
  assert.ok(p);
  assert.equal(p.duck, false);
  assert.ok(Math.abs(p.durationMs - (zzfxDuration(SFX.tap.zzfx) * 1000) / 2) < 1e-9);
});
