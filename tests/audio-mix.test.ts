import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUS_LEVEL, DUCK, Duck, FADE, Fade, HALF_PI, Mix, defaultSoundSettings, equalPower, gainToDb, sliderGain } from '../src/audio/model/mix.ts';

const near = (a: number, b: number, eps = 1e-9): boolean => Math.abs(a - b) <= eps;

test('ползунок идёт по децибелам: середина −20 дБ, ноль — тишина, край — полная', () => {
  assert.equal(sliderGain(0), 0);
  assert.equal(sliderGain(1), 1);
  assert.ok(near(gainToDb(sliderGain(0.5)), -20, 1e-6));
  assert.ok(sliderGain(0.25) < sliderGain(0.5) && sliderGain(0.5) < sliderGain(0.75));
  assert.equal(sliderGain(-3), 0);
  assert.equal(sliderGain(7), 1);
  assert.equal(sliderGain(Number.NaN), 0);
});

test('равная мощность: сумма квадратов всегда 1, посередине оба по −3 дБ', () => {
  for (let i = 0; i <= 20; i++) {
    const g = equalPower(i / 20);
    assert.ok(near(g.out * g.out + g.in * g.in, 1));
  }
  const mid = equalPower(0.5);
  assert.ok(near(gainToDb(mid.out), -3.0103, 1e-3));
  assert.deepEqual(equalPower(0), { out: 1, in: 0 });
  assert.ok(near(equalPower(1).in, 1) && near(equalPower(1).out, 0));
});

test('переход: подъём и спад по синусу, прерванный — без скачка и короче', () => {
  const f = new Fade(false);
  assert.equal(f.gain(0), 0);
  f.to(true, 0, 1000);
  assert.ok(near(f.gain(500), Math.sin(HALF_PI / 2)));
  assert.ok(near(f.gain(1000), 1));
  assert.ok(f.done(1000) && !f.done(999));
  // Спад с середины подъёма: начинается с текущей громкости, длится половину.
  const g = new Fade(false);
  g.to(true, 0, 1000);
  const before = g.gain(500);
  g.to(false, 500, 1000);
  assert.ok(near(g.gain(500), before));
  assert.ok(near(g.remaining(500), 500));
  assert.equal(g.gain(1000), 0);
  assert.equal(g.rising, false);
});

test('кривая для Web Audio начинается с текущей громкости и кончается целью', () => {
  const f = new Fade(true);
  f.to(false, 100, 400);
  const c = f.curve(100, 9, 0.5);
  assert.equal(c.length, 9);
  assert.ok(near(c[0] ?? -1, 0.5));
  assert.ok(near(c[8] ?? -1, 0));
  for (let i = 1; i < c.length; i++) assert.ok((c[i] ?? 0) <= (c[i - 1] ?? 0));
});

test('причины тишины независимы: звук возвращается после последней', () => {
  const m = new Mix();
  assert.equal(m.masterGain(), 1);
  assert.equal(m.setMuted('ad', true), true);
  assert.equal(m.setMuted('hidden', true), false);
  assert.equal(m.masterGain(), 0);
  assert.deepEqual(m.muteReasons(), ['hidden', 'ad']);
  assert.equal(m.setMuted('ad', false), false);
  assert.ok(m.silent);
  assert.equal(m.setMuted('hidden', false), true);
  assert.equal(m.masterGain(), 1);
  assert.equal(m.audible('sfx'), true);
});

test('настройки: выключенная музыка — ноль на шине, эффекты живут; значения чистятся', () => {
  const m = new Mix();
  const d = defaultSoundSettings();
  assert.ok(near(m.busGain('sfx'), BUS_LEVEL.sfx * sliderGain(d.sfxVolume)));
  assert.ok(m.busGain('music') < m.busGain('sfx'));
  assert.equal(m.configure({ music: false }), true);
  assert.equal(m.busGain('music'), 0);
  assert.equal(m.audible('music'), false);
  assert.ok(m.busGain('sfx') > 0);
  assert.equal(m.configure({ music: false }), false);
  m.configure({ sfxVolume: 5, musicVolume: -1 });
  assert.equal(m.settings.sfxVolume, 1);
  assert.equal(m.settings.musicVolume, 0);
});

test('приглушение музыки: атака, удержание, возврат; повтор продлевает, а не углубляет', () => {
  const d = new Duck();
  assert.equal(d.gain(0), 1);
  d.request(1000, 500);
  assert.ok(near(d.gain(1000 + DUCK.attackMs), DUCK.gain));
  assert.ok(near(d.gain(1400), DUCK.gain));
  d.request(1400, 500);
  assert.ok(near(d.gain(1800), DUCK.gain));
  assert.ok(d.gain(1900 + DUCK.releaseMs / 2) > DUCK.gain);
  assert.equal(d.gain(1900 + DUCK.releaseMs), 1);
  // Новый запрос посреди возврата продолжает с текущей глубины, без скачка.
  const e = new Duck();
  e.request(0, 100);
  const at = 100 + DUCK.releaseMs / 2;
  const before = e.gain(at);
  e.request(at, 100);
  assert.ok(near(e.gain(at), before, 1e-9));
  assert.ok(FADE.mute < FADE.unmute);
});
