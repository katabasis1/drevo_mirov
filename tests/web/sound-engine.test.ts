/**
 * Движок звука (S3.3) на поддельном Web Audio со строгими правилами расписания
 * (`fake-audio.ts`): расписание не должно падать, громкость — прыгать, а тишина — течь.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RenderedTrack } from '../../src/audio/model/compose.ts';
import { mulberry32 } from '../../src/audio/model/compose.ts';
import { DUCK, FADE, type MuteReason } from '../../src/audio/model/mix.ts';
import { SFX } from '../../src/audio/model/sfx.ts';
import { RESUME_TIMEOUT_MS, SUSPEND_AFTER_MS, SoundEngine } from '../../src/audio/engine.ts';
import { FakeAudioContext, FakeGain, FakeSource, FakeWorld, type FakeOptions, type FakeParam } from './fake-audio.ts';

const RATE = 22050;
/** Длина темы в секундах — по ней тест узнаёт дорожку в графе. */
const TRACK_SEC: Record<string, number> = { a: 2, b: 3, c: 4 };

function track(id: string): RenderedTrack {
  const n = RATE * (TRACK_SEC[id] ?? 1);
  return { id, sampleRate: RATE, left: new Float32Array(n), right: new Float32Array(n) };
}

interface Setup {
  world: FakeWorld;
  engine: SoundEngine;
  ctx(): FakeAudioContext;
  loads: string[];
  created(): number;
  /** Отдать отрендеренную тему (как поток для музыки). */
  deliver(id: string): void;
  fail(id: string): void;
  warns: string[];
}

function setup(o: FakeOptions & { failCreate?: boolean } = {}): Setup {
  const world = new FakeWorld();
  let ctx: FakeAudioContext | null = null;
  let created = 0;
  const loads: string[] = [];
  const warns: string[] = [];
  const jobs = new Map<string, { resolve: (t: RenderedTrack) => void; reject: (e: Error) => void }>();
  const engine = new SoundEngine({
    createContext: () => {
      created++;
      if (o.failCreate) throw new Error('нет AudioContext');
      ctx = world.context(o);
      return ctx as unknown as AudioContext;
    },
    loadTrack: (id) => {
      loads.push(id);
      return new Promise((resolve, reject) => jobs.set(id, { resolve, reject }));
    },
    later: (fn, ms) => world.later(fn, ms),
    rng: mulberry32(7),
    warn: (m, e) => warns.push(`${m}: ${String(e)}`),
  });
  return {
    world,
    engine,
    ctx: () => {
      assert.ok(ctx, 'контекст ещё не создан');
      return ctx;
    },
    loads,
    created: () => created,
    deliver: (id) => jobs.get(id)?.resolve(track(id)),
    fail: (id) => jobs.get(id)?.reject(new Error('рендер упал')),
    warns,
  };
}

/** Узлы движка, найденные по связям графа. */
function graph(ctx: FakeAudioContext): { master: FakeGain; sfx: FakeGain; music: FakeGain; duck: FakeGain } {
  const gains = ctx.nodes.filter((n): n is FakeGain => n instanceof FakeGain);
  const comp = ctx.nodes.find((n) => n.kind === 'compressor');
  assert.ok(comp, 'нет ограничителя');
  const master = gains.find((g) => comp.outputs.has(g));
  const buses = gains.filter((g) => g.outputs.has(comp));
  const duck = gains.find((g) => buses.some((b) => g.outputs.has(b)));
  const music = buses.find((b) => duck?.outputs.has(b));
  const sfx = buses.find((b) => b !== music);
  assert.ok(master && duck && music && sfx, 'граф движка не собран');
  return { master, sfx, music, duck };
}

/** Источник и громкость дорожки темы id (последний созданный). */
function trackNode(ctx: FakeAudioContext, id: string): { src: FakeSource; gain: FakeGain } | null {
  const len = RATE * (TRACK_SEC[id] ?? 1);
  const src = ctx
    .sources()
    .filter((s) => s.loop && s.buffer?.length === len)
    .pop();
  if (!src) return null;
  const gain = [...src.outputs].find((n): n is FakeGain => n instanceof FakeGain);
  return gain ? { src, gain } : null;
}

function near(actual: number, expected: number, tol: number, msg: string): void {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} вместо ${expected} ± ${tol}`);
}

/** Наибольший скачок значения параметра между соседними точками с шагом stepMs. */
function maxStep(p: FakeParam, fromMs: number, toMs: number, stepMs = 1): number {
  let prev = p.valueAt(fromMs / 1000);
  let worst = 0;
  for (let t = fromMs + stepMs; t <= toMs + 1e-9; t += stepMs) {
    const v = p.valueAt(t / 1000);
    worst = Math.max(worst, Math.abs(v - prev));
    prev = v;
  }
  return worst;
}

function clean(s: Setup): void {
  const st = s.engine.status();
  assert.equal(st.errors, 0, `ошибки движка: ${s.warns.join('; ')}`);
  if (st.context !== 'none' && st.context !== 'failed') assert.deepEqual(s.ctx().violations, []);
}

async function unlocked(o: FakeOptions = {}): Promise<Setup> {
  const s = setup(o);
  s.engine.unlock();
  await s.world.advance(FADE.unmute + 20);
  assert.deepEqual(s.engine.status().reasons, []);
  return s;
}

// ------------------------------------------------------------------ разблокировка

test('до касания тихо: контекста нет, эффекты и музыка ждут', async () => {
  const s = setup();
  assert.equal(s.engine.play('tap'), null);
  s.engine.music('a');
  const st = s.engine.status();
  assert.equal(st.context, 'none');
  assert.deepEqual(st.reasons, ['locked']);
  assert.equal(st.skipped.silent, 1);
  assert.equal(s.created(), 0);
  // Тема начинает рендериться заранее, чтобы к касанию была готова.
  assert.deepEqual(s.loads, ['a']);
});

test('касание создаёт контекст один раз и плавно открывает звук', async () => {
  const s = setup();
  s.engine.unlock();
  s.engine.unlock();
  assert.equal(s.created(), 1);
  const ctx = s.ctx();
  const { master } = graph(ctx);
  assert.equal(master.gain.valueAt(0), 0, 'звук открывается с нуля, без щелчка');
  await s.world.advance(FADE.unmute / 2);
  const mid = master.gain.value;
  assert.ok(mid > 0.3 && mid < 1, `на середине подъёма ${mid}`);
  await s.world.advance(FADE.unmute);
  near(master.gain.value, 1, 1e-6, 'после подъёма');
  assert.ok(master.reaches(), 'общая громкость подключена к выходу');
  assert.ok(maxStep(master.gain, 0, FADE.unmute + 10) < 0.02, 'подъём без скачков');
  clean(s);
});

test('Web Audio нет — игра без звука и без исключений', async () => {
  const s = setup({ failCreate: true });
  s.engine.unlock();
  s.engine.unlock();
  assert.equal(s.created(), 1, 'второй раз не пытается');
  assert.equal(s.engine.available, false);
  assert.equal(s.engine.play('buy'), null);
  s.engine.music('a');
  s.engine.setMuted('hidden', true);
  s.engine.configure({ musicVolume: 0.1 });
  s.engine.pump();
  assert.equal(s.engine.status().context, 'failed');
  assert.equal(s.warns.length, 1);
});

test('браузер не пустил resume — ждём следующего касания', async () => {
  const s = setup({ initialState: 'suspended' });
  s.engine.unlock();
  s.ctx().resumePolicy = 'reject';
  await s.world.advance(50);
  // Первый resume ушёл до смены правила и прошёл; проверяем отказ на следующем.
  s.ctx().interrupt('suspended');
  s.engine.unlock();
  await s.world.advance(50);
  assert.ok(s.engine.status().reasons.includes('locked'));
  assert.equal(s.engine.play('tap'), null);
  s.ctx().resumePolicy = 'allow';
  s.engine.unlock();
  await s.world.advance(FADE.unmute + 20);
  assert.deepEqual(s.engine.status().reasons, []);
  assert.equal(s.ctx().state, 'running');
});

test('resume завис (iPhone после звонка) — следующее касание пробует снова', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  ctx.resumePolicy = 'hang';
  ctx.interrupt();
  assert.ok(s.engine.status().reasons.includes('locked'));
  s.engine.unlock();
  await s.world.advance(RESUME_TIMEOUT_MS + 50);
  ctx.resumePolicy = 'allow';
  s.engine.unlock();
  await s.world.advance(FADE.unmute + 20);
  assert.equal(ctx.state, 'running');
  assert.deepEqual(s.engine.status().reasons, []);
  near(graph(ctx).master.gain.value, 1, 1e-6, 'звук вернулся');
});

test('система остановила звук (звонок): тихо до касания, музыка с того же места', async () => {
  const s = await unlocked();
  s.engine.music('a');
  s.deliver('a');
  await s.world.advance(FADE.musicIn + 50);
  const ctx = s.ctx();
  const before = trackNode(ctx, 'a');
  ctx.interrupt();
  await s.world.advance(10);
  assert.ok(s.engine.status().reasons.includes('locked'));
  assert.equal(s.engine.play('tap'), null);
  s.engine.unlock();
  await s.world.advance(FADE.unmute + 20);
  assert.deepEqual(s.engine.status().reasons, []);
  const after = trackNode(ctx, 'a');
  assert.equal(after?.src, before?.src, 'дорожка та же, не перезапущена');
  near(after?.gain.gain.value ?? 0, 1, 1e-6, 'громкость темы');
  clean(s);
});

// ------------------------------------------------------------------ эффекты

test('эффект звучит через шину эффектов и освобождает голос', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  const { sfx } = graph(ctx);
  const v = s.engine.play('buy');
  assert.notEqual(v, null);
  const src = ctx.live().find((x) => !x.loop);
  assert.ok(src, 'голос звучит');
  assert.ok(src.reaches(sfx), 'голос идёт через шину эффектов');
  assert.equal(s.engine.play('buy'), null, 'второй такой же сразу — слишком часто');
  assert.equal(s.engine.status().voices, 1);
  await s.world.advance(2000, 5);
  assert.equal(s.engine.status().voices, 0, 'голос отпущен после ended');
  assert.ok(src.ended);
  const g = [...src.outputs][0];
  assert.ok(g && g.disconnected > 0, 'громкость голоса отключена');
  clean(s);
});

test('отложенный эффект встаёт в расписание, а не играет сразу', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  const t0 = ctx.currentTime;
  assert.notEqual(s.engine.play('coin', { delayMs: 120 }), null);
  const src = ctx.sources().filter((x) => !x.loop && x.buffer && x.buffer.length > 1).pop();
  near((src?.startAt ?? 0) - t0, 0.12, 1e-9, 'начало голоса');
  clean(s);
});

test('много касаний подряд: голосов не больше предела, лишние гаснут без ошибок', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  let peak = 0;
  for (let i = 0; i < 80; i++) {
    s.engine.play(i % 10 === 9 ? 'tapCrit' : 'tap');
    s.engine.play('coin', { delayMs: 20 });
    await s.world.advance(SFX.tap.minGapMs + 3);
    peak = Math.max(peak, s.engine.status().voices);
  }
  assert.ok(peak <= 12, `голосов ${peak}`);
  assert.ok(s.engine.status().played > 60);
  await s.world.advance(3000, 10);
  assert.equal(s.engine.status().voices, 0);
  assert.equal(ctx.live().filter((x) => !x.loop).length, 0, 'ничего не звучит');
  clean(s);
});

test('эффекты в тишине пропускаются и не копятся', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  s.engine.setMuted('ad', true);
  const n = ctx.sources().length;
  for (let i = 0; i < 20; i++) assert.equal(s.engine.play('reward'), null);
  s.engine.setMuted('ad', false);
  await s.world.advance(FADE.unmute + 20);
  assert.equal(ctx.sources().length, n, 'после рекламы ничего не догоняет');
  assert.equal(s.engine.status().skipped.silent, 20);
  clean(s);
});

// ------------------------------------------------------------------ тишина

test('тишина по причине: в ноль за FADE.mute, потом контекст спит; возврат плавный', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  const { master } = graph(ctx);
  s.engine.play('tap');
  s.engine.setMuted('hidden', true);
  const t0 = ctx.currentTime * 1000;
  await s.world.advance(FADE.mute + 2);
  near(master.gain.value, 0, 1e-6, 'через FADE.mute');
  assert.ok(maxStep(master.gain, t0, t0 + FADE.mute + 2) < 0.04, 'спад без щелчка');
  await s.world.advance(SUSPEND_AFTER_MS + 5);
  assert.equal(ctx.state, 'suspended');
  assert.equal(s.engine.status().suspends, 1);
  assert.equal(ctx.live().filter((x) => !x.loop).length, 0, 'голоса заглушены');
  assert.equal(s.engine.play('tap'), null);
  s.engine.setMuted('hidden', false);
  await s.world.advance(FADE.unmute + 20);
  assert.equal(ctx.state, 'running');
  near(master.gain.value, 1, 1e-6, 'звук вернулся');
  clean(s);
});

test('вкладка вернулась, пока контекст засыпал, — звук возвращается сам', async () => {
  const s = await unlocked({ opDelayMs: 30 });
  const ctx = s.ctx();
  s.engine.setMuted('hidden', true);
  await s.world.advance(FADE.mute + SUSPEND_AFTER_MS + 2);
  assert.equal(ctx.calls.suspend, 1, 'засыпание началось');
  assert.equal(ctx.state, 'running', 'но ещё не закончилось');
  s.engine.setMuted('hidden', false);
  // Время контекста стоит, пока он спит и просыпается (2 × opDelayMs): подъём доходит позже.
  await s.world.advance(FADE.unmute + 100);
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.calls.resume, 1, 'разбудил сам, без касания');
  assert.deepEqual(s.engine.status().reasons, [], 'касание не требуется');
  near(graph(ctx).master.gain.value, 1, 1e-6, 'громкость');
  clean(s);
});

test('звуковой поток отстаёт — контекст засыпает только после затухания', async () => {
  const s = await unlocked({ rate: 0.4 });
  const ctx = s.ctx();
  const { master } = graph(ctx);
  // Подъём после касания по часам звука идёт в 2,5 раза дольше: ждём, пока он кончится,
  // иначе затухание короче FADE.mute (идёт с недоподнятой громкости).
  await s.world.advance(FADE.unmute / 0.4 + 50);
  near(master.gain.value, 1, 1e-6, 'подъём закончился');
  s.engine.setMuted('blur', true);
  const t0 = ctx.currentTime * 1000;
  while (ctx.calls.suspend === 0 && s.world.wall < 5000) await s.world.advance(1);
  assert.equal(ctx.calls.suspend, 1);
  const at = ctx.currentTime * 1000;
  assert.ok(at >= t0 + FADE.mute + SUSPEND_AFTER_MS - 1, `уснул на ${Math.round(at - t0)} мс звука`);
  near(master.gain.value, 0, 1e-6, 'к засыпанию затухание доиграло');
  clean(s);
});

for (const hold of [true, false]) {
  test(`частые переключения тишины: ни исключений, ни скачков (cancelAndHold: ${hold})`, async () => {
    const s = await unlocked({ cancelAndHold: hold, opDelayMs: 3 });
    const ctx = s.ctx();
    const { master } = graph(ctx);
    s.engine.music('a');
    s.deliver('a');
    const rnd = mulberry32(42);
    const reasons: MuteReason[] = ['hidden', 'blur', 'pause', 'ad'];
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      const r = reasons[Math.floor(rnd() * reasons.length)] ?? 'ad';
      const before = master.gain.value;
      s.engine.setMuted(r, rnd() < 0.5);
      worst = Math.max(worst, Math.abs(master.gain.value - before));
      if (rnd() < 0.3) s.engine.unlock();
      if (rnd() < 0.3) s.engine.play('tap');
      s.engine.pump();
      await s.world.advance(Math.floor(rnd() * 40));
    }
    assert.ok(worst < 0.04, `скачок общей громкости ${worst}`);
    for (const r of reasons) s.engine.setMuted(r, false);
    s.engine.unlock();
    await s.world.advance(FADE.unmute + 50);
    assert.deepEqual(s.engine.status().reasons, []);
    near(master.gain.value, 1, 1e-6, 'в конце звук есть');
    clean(s);
  });
}

// ------------------------------------------------------------------ музыка

test('тема грузится один раз и появляется за FADE.musicIn', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  s.engine.music('a');
  s.engine.music('a');
  assert.deepEqual(s.loads, ['a']);
  assert.equal(trackNode(ctx, 'a'), null, 'пока не отрендерена — тишина');
  s.deliver('a');
  await s.world.advance(1);
  const a = trackNode(ctx, 'a');
  assert.ok(a, 'дорожка запущена');
  assert.ok(a.src.loop);
  assert.ok(a.gain.reaches(graph(ctx).duck), 'через приглушение');
  const t0 = ctx.currentTime * 1000;
  await s.world.advance(FADE.musicIn + 20, 10);
  near(a.gain.gain.value, 1, 1e-6, 'после появления');
  assert.ok(maxStep(a.gain.gain, t0, t0 + FADE.musicIn) < 0.01, 'плавно');
  assert.deepEqual(s.engine.status().music.ready, ['a']);
  clean(s);
});

test('смена темы по равной мощности: a² + b² ≈ 1, затихшая дорожка освобождается', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  s.engine.music('a');
  s.deliver('a');
  await s.world.advance(FADE.musicIn + 20, 10);
  s.engine.music('b');
  s.deliver('b');
  await s.world.advance(1);
  const a = trackNode(ctx, 'a');
  const b = trackNode(ctx, 'b');
  assert.ok(a && b);
  const t0 = ctx.currentTime * 1000;
  for (let t = t0; t <= t0 + FADE.cross; t += 25) {
    const ga = a.gain.gain.valueAt(t / 1000);
    const gb = b.gain.gain.valueAt(t / 1000);
    near(ga * ga + gb * gb, 1, 0.02, `мощность в ${Math.round(t - t0)} мс`);
  }
  await s.world.advance(FADE.cross + 50, 10);
  s.engine.pump();
  assert.ok(a.src.stopAt !== null, 'старая дорожка остановлена');
  assert.ok(a.gain.disconnected > 0, 'и отключена');
  assert.deepEqual(
    s.engine.status().music.tracks.map((x) => x.id),
    ['b'],
  );
  clean(s);
});

test('смену прервали — прежняя тема поднимается со своего места, без скачка', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  s.engine.music('a');
  s.deliver('a');
  await s.world.advance(FADE.musicIn + 20, 10);
  s.engine.music('b');
  s.deliver('b');
  await s.world.advance(FADE.cross / 2, 10);
  const a = trackNode(ctx, 'a');
  const b = trackNode(ctx, 'b');
  assert.ok(a && b);
  const t0 = ctx.currentTime * 1000;
  s.engine.music('a');
  await s.world.advance(FADE.cross, 10);
  assert.ok(maxStep(a.gain.gain, t0 - 20, t0 + 40) < 0.01, 'уходящая развернулась плавно');
  assert.ok(maxStep(b.gain.gain, t0 - 20, t0 + 40) < 0.01, 'входящая развернулась плавно');
  near(a.gain.gain.value, 1, 1e-6, 'прежняя снова звучит');
  near(b.gain.gain.value, 0, 1e-6, 'новая ушла');
  assert.equal(trackNode(ctx, 'a')?.src, a.src, 'прежняя не перезапускалась');
  clean(s);
});

test('новая тема ещё рендерится — играет прежняя; ошибка рендера не ломает музыку', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  s.engine.music('a');
  s.deliver('a');
  await s.world.advance(FADE.musicIn + 20, 10);
  s.engine.music('b');
  await s.world.advance(500, 10);
  near(trackNode(ctx, 'a')?.gain.gain.value ?? 0, 1, 1e-6, 'прежняя на месте');
  s.fail('b');
  await s.world.advance(10);
  assert.equal(s.engine.status().errors, 1);
  near(trackNode(ctx, 'a')?.gain.gain.value ?? 0, 1, 1e-6, 'и после ошибки');
  assert.deepEqual(ctx.violations, []);
});

test('музыка и эффекты выключаются в настройках плавно', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  const { sfx } = graph(ctx);
  s.engine.music('a');
  s.deliver('a');
  await s.world.advance(FADE.musicIn + 20, 10);
  const a = trackNode(ctx, 'a');
  s.engine.configure({ music: false });
  await s.world.advance(FADE.cross + 20, 10);
  near(a?.gain.gain.value ?? 1, 0, 1e-6, 'музыка ушла');
  s.engine.pump();
  assert.equal(s.engine.status().music.tracks.length, 0);
  s.engine.configure({ music: true });
  await s.world.advance(FADE.musicIn + 20, 10);
  near(trackNode(ctx, 'a')?.gain.gain.value ?? 0, 1, 1e-6, 'музыка вернулась');

  const t0 = ctx.currentTime * 1000;
  s.engine.configure({ sfxVolume: 0.2 });
  await s.world.advance(FADE.slider + 10);
  near(sfx.gain.value, s.engine.mix.busGain('sfx'), 1e-6, 'шина эффектов');
  assert.ok(maxStep(sfx.gain, t0, t0 + FADE.slider) < 0.05, 'ползунок без щелчка');
  s.engine.configure({ sound: false });
  assert.equal(s.engine.play('tap'), null);
  clean(s);
});

test('фанфары приглушают музыку и отпускают', async () => {
  const s = await unlocked();
  const ctx = s.ctx();
  const { duck } = graph(ctx);
  assert.ok(SFX.tier.duck);
  assert.notEqual(s.engine.play('tier'), null);
  await s.world.advance(DUCK.attackMs + 20);
  near(duck.gain.value, DUCK.gain, 0.01, 'приглушено');
  await s.world.advance(DUCK.holdMs + DUCK.releaseMs + 50, 10);
  near(duck.gain.value, 1, 1e-6, 'отпущено');
  clean(s);
});
