/**
 * Звуковой движок (S3.3) на Web Audio. Решения принимают модели из `audio/model` (что играть,
 * сколько голосов, какая громкость в какой момент), здесь — только узлы и расписание.
 *
 * Граф:
 *
 *   голос эффекта → шина эффектов ──────────┐
 *   дорожка → приглушение → шина музыки ─┴→ ограничитель → общая громкость → выход
 *
 * Все громкости ведутся кривыми на звуковом потоке (`setValueCurveAtTime`), а не по кадрам:
 * когда вкладка уходит в фон, кадров больше нет, а звук всё равно должен плавно стихнуть.
 * Время движка — мс по часам контекста (`currentTime × 1000`); модели живут на них же.
 *
 * Тишина. Пока есть хоть одна причина (`MuteReason`: вкладка скрыта, нет фокуса, пауза
 * платформы, реклама, звук ещё не разблокирован касанием), общая громкость уходит в 0 за
 * FADE.mute, эффекты не запускаются, а после затухания контекст усыпляется (`suspend`):
 * процессор не тратится, музыка стоит на месте и продолжит с того же такта. Усыпляем по
 * часам звука, а не страницы (звуковой поток может отставать), и сами же будим, если тишина
 * кончилась, пока контекст засыпал. Остановку системой (звонок) лечит только касание; на
 * resume ждём не дольше RESUME_TIMEOUT_MS — iPhone может не ответить вовсе.
 *
 * Контекст создаётся при первом касании (`unlock`), раньше браузер его не запустит.
 * Браузерная обвязка (события страницы, поток для музыки) — в `audio/browser.ts`; движок
 * сам глобальных объектов не трогает, поэтому проверяется в Node на поддельном Web Audio
 * со строгими правилами расписания (`tests/web/`), а в браузере — `npm run sound-check`.
 */
import type { RenderedTrack } from './model/compose.ts';
import { Duck, FADE, Fade, Mix, Ramp, curvePoints, type Bus, type MuteReason, type SoundSettings } from './model/mix.ts';
import { MusicDirector } from './model/music.ts';
import { SFX, SFX_IDS, SfxGate, type SfxId } from './model/sfx.ts';
import { zzfxSamples } from './model/zzfx.ts';

export interface EngineDeps {
  /** Создать контекст. Зовётся один раз, из обработчика касания. */
  createContext(): AudioContext;
  /** Отрендерить тему (в браузере — в отдельном потоке). */
  loadTrack(id: string): Promise<RenderedTrack>;
  /** Отложенный вызов (setTimeout). Нужен, чтобы усыпить контекст после затухания. */
  later(fn: () => void, ms: number): void;
  /** Случайные числа для высоты эффектов. */
  rng?: () => number;
  /** Куда писать ошибки (в разработке — консоль). */
  warn?: (msg: string, err?: unknown) => void;
}

export interface PlayOptions {
  /** Сыграть позже, мс (монеты долетают по очереди). */
  delayMs?: number;
  /** Высота: 1 — как записано. Если не задана — по режиму звука. */
  rate?: number;
}

export interface SoundStatus {
  /** Состояние контекста; `none` — ещё не создан (не было касания), `failed` — Web Audio нет. */
  context: AudioContextState | 'none' | 'failed';
  silent: boolean;
  reasons: MuteReason[];
  settings: SoundSettings;
  /** Общая громкость по модели сейчас (0…1). */
  master: number;
  /** Громкость шин по модели сейчас. */
  bus: Record<Bus, number>;
  /** Множитель приглушения музыки. */
  duck: number;
  voices: number;
  played: number;
  skipped: { silent: number; gap: number; voices: number };
  music: {
    wanted: string | null;
    current: string | null;
    tracks: { id: string; gain: number; rising: boolean }[];
    ready: string[];
    loading: string[];
  };
  suspends: number;
  resumes: number;
  errors: number;
}

interface VoiceNode {
  src: AudioBufferSourceNode;
  gain: GainNode;
  level: number;
}

interface TrackNode {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

/** Сдвиг начала кривой после «удержания» текущего значения, с: так события не совпадают по времени. */
export const CURVE_EPS = 0.001;
/** Короткий спад перед остановкой голоса, мс: без щелчка. */
export const VOICE_STOP_MS = 15;
/** Запас после затухания перед тем, как усыпить контекст, мс. */
export const SUSPEND_AFTER_MS = 40;
/** Сколько ждать ответа resume(), мс. iPhone после звонка может не ответить вовсе. */
export const RESUME_TIMEOUT_MS = 1500;

/**
 * Ограничитель на выходе: страхует от перегруза, когда сразу звучат много эффектов и музыка.
 * Порог −6 дБ, жёсткое колено, быстрая атака.
 */
const LIMITER = { threshold: -6, knee: 0, ratio: 20, attack: 0.003, release: 0.25 } as const;

export class SoundEngine {
  readonly mix = new Mix();
  private readonly gate = new SfxGate();
  private readonly director = new MusicDirector();
  private readonly duckModel = new Duck();
  private readonly masterFade = new Fade(false);
  private readonly busRamp: Record<Bus, Ramp>;
  private readonly deps: EngineDeps;
  private readonly rng: () => number;

  private ctx: AudioContext | null = null;
  private failed = false;
  private master: GainNode | null = null;
  private buses: Record<Bus, GainNode> | null = null;
  private duckNode: GainNode | null = null;

  private readonly buffers = new Map<SfxId, AudioBuffer>();
  private readonly voices = new Map<number, VoiceNode>();
  private readonly trackData = new Map<string, RenderedTrack>();
  private readonly trackBuffers = new Map<string, AudioBuffer>();
  private readonly tracks = new Map<string, TrackNode>();
  private readonly loading = new Set<string>();
  private wanted: string | null = null;

  private suspendToken = 0;
  private resuming = false;
  /** Контекст усыпили мы сами (после затухания), а не система. */
  private ownSuspend = false;
  private readonly counters = { played: 0, silent: 0, suspends: 0, resumes: 0, errors: 0 };

  constructor(deps: EngineDeps) {
    this.deps = deps;
    this.rng = deps.rng ?? Math.random;
    this.busRamp = { sfx: new Ramp(this.mix.busGain('sfx')), music: new Ramp(this.mix.busGain('music')) };
    // До первого касания браузер звук не пустит.
    this.mix.setMuted('locked', true);
  }

  // ------------------------------------------------------------ контекст

  /** Часы движка, мс. */
  now(): number {
    return this.ctx ? this.ctx.currentTime * 1000 : 0;
  }

  /** Есть ли звук вообще: false, если Web Audio не поддерживается. */
  get available(): boolean {
    return !this.failed;
  }

  /** Касание или клавиша игрока: создать или разбудить контекст. Звать из обработчика события. */
  unlock(): void {
    if (this.failed) return;
    if (!this.ctx) {
      try {
        this.ctx = this.deps.createContext();
        this.build(this.ctx);
      } catch (e) {
        this.failed = true;
        this.ctx = null;
        this.warn('Web Audio недоступен, игра пойдёт без звука', e);
        return;
      }
    }
    const ctx = this.ctx;
    if (ctx.state === 'running') {
      if (this.mix.isMuted('locked')) this.setMuted('locked', false);
      return;
    }
    // Будим даже при других причинах тишины: разрешение даётся только касанием, а усыпить
    // обратно движок успеет сам, когда затихнет.
    this.resume();
  }

  private build(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = LIMITER.threshold;
    limiter.knee.value = LIMITER.knee;
    limiter.ratio.value = LIMITER.ratio;
    limiter.attack.value = LIMITER.attack;
    limiter.release.value = LIMITER.release;
    limiter.connect(master);
    master.connect(ctx.destination);
    const sfx = ctx.createGain();
    const music = ctx.createGain();
    sfx.gain.value = this.busRamp.sfx.target;
    music.gain.value = this.busRamp.music.target;
    sfx.connect(limiter);
    music.connect(limiter);
    const duck = ctx.createGain();
    duck.gain.value = 1;
    duck.connect(music);
    this.master = master;
    this.buses = { sfx, music };
    this.duckNode = duck;
    // Модели переходов до контекста жили на нулевых часах: встаём сразу в цель.
    this.busRamp.sfx = new Ramp(this.busRamp.sfx.target);
    this.busRamp.music = new Ramp(this.busRamp.music.target);
    this.masterFade.set(false);
    ctx.addEventListener('statechange', () => this.onState());
    // Старые Safari разблокируют вывод только звуком, запущенным прямо в касании.
    try {
      const blip = ctx.createBufferSource();
      blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      blip.connect(ctx.destination);
      blip.start();
    } catch (e) {
      this.warn('не удалось запустить пустой звук разблокировки', e);
    }
  }

  private resume(): void {
    const ctx = this.ctx;
    if (!ctx || this.resuming || ctx.state === 'closed') return;
    this.resuming = true;
    this.counters.resumes++;
    let settled = false;
    const done = (): void => {
      if (settled) return;
      settled = true;
      this.resuming = false;
      if (ctx.state === 'running') {
        if (this.mix.isMuted('locked')) this.setMuted('locked', false);
        else this.applyMaster();
      } else if (!this.mix.isMuted('locked')) {
        // Браузер не пустил (нет касания): ждём следующего.
        this.setMuted('locked', true);
      }
    };
    ctx.resume().then(done, (e: unknown) => {
      this.warn('контекст не проснулся', e);
      done();
    });
    // iPhone после звонка может не ответить вовсе: не ждём вечно, иначе следующее касание
    // не попробует снова. Если ответ придёт позже, его подхватит statechange.
    this.deps.later(() => {
      if (settled) return;
      this.warn('контекст не ответил на resume');
      done();
    }, RESUME_TIMEOUT_MS);
  }

  /**
   * Контекст сменил состояние. Сами усыпили, а тишина уже кончилась (вкладку вернули, пока
   * контекст засыпал) — будим сразу, касание не нужно. Иначе это система (звонок на iPhone,
   * наушники): ждём касания.
   */
  private onState(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'running') {
      this.ownSuspend = false;
      if (this.mix.isMuted('locked')) this.setMuted('locked', false);
      return;
    }
    if (ctx.state === 'closed') return;
    if (this.ownSuspend) {
      if (!this.mix.silent) this.resume();
      return;
    }
    if (!this.mix.silent && !this.resuming) this.setMuted('locked', true);
  }

  // ------------------------------------------------------------ тишина и настройки

  /** Включить или снять причину тишины (вкладка, фокус, пауза платформы, реклама). */
  setMuted(reason: MuteReason, on: boolean): void {
    if (this.mix.setMuted(reason, on)) this.applyMaster();
  }

  /** Поменять настройки игрока (экран настроек — S3.4). */
  configure(patch: Partial<SoundSettings>): void {
    if (!this.mix.configure(patch)) return;
    const now = this.now();
    for (const bus of ['sfx', 'music'] as const) {
      const ramp = this.busRamp[bus];
      ramp.to(this.mix.busGain(bus), now, FADE.slider);
      const node = this.buses?.[bus];
      if (node) this.automate(node.gain, ramp.curve(now, curvePoints(FADE.slider)), now, ramp.remaining(now));
    }
    if (!this.mix.settings.sound) this.stopAllVoices(now + FADE.slider);
    this.syncMusic();
  }

  private applyMaster(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master) return;
    const now = this.now();
    const on = !this.mix.silent;
    this.masterFade.to(on, now, on ? FADE.unmute : FADE.mute);
    const left = this.masterFade.remaining(now);
    this.automate(master.gain, this.masterFade.curve(now, curvePoints(left)), now, left);
    const token = ++this.suspendToken;
    if (on) {
      if (ctx.state !== 'running') this.resume();
      this.syncMusic();
      return;
    }
    // Эффекты дальше не нужны: заглушаем их, когда общая громкость уже в нуле.
    this.stopAllVoices(now + left);
    const quietAt = now + left + SUSPEND_AFTER_MS;
    const trySuspend = (): void => {
      if (token !== this.suspendToken || !this.mix.silent || ctx.state !== 'running') return;
      // Таймер идёт по часам страницы, а звук — по своим. На слабом телефоне звуковой поток
      // отстаёт: усыпить по таймеру значит оборвать затухание щелчком. Ждём, пока дойдёт.
      const lag = quietAt - this.now();
      if (lag > 1) {
        this.deps.later(trySuspend, lag);
        return;
      }
      this.counters.suspends++;
      this.ownSuspend = true;
      ctx.suspend().catch((e: unknown) => this.warn('контекст не уснул', e));
    };
    this.deps.later(trySuspend, left + SUSPEND_AFTER_MS);
  }

  // ------------------------------------------------------------ эффекты

  /**
   * Сыграть эффект. Возвращает номер голоса или null, если звук пропущен: тишина, эффекты
   * выключены, слишком часто (minGapMs) или заняты голоса. Пропущенное не копится.
   */
  play(id: SfxId, o: PlayOptions = {}): number | null {
    const ctx = this.ctx;
    const bus = this.buses?.sfx;
    if (!ctx || !bus || ctx.state !== 'running' || !this.mix.audible('sfx')) {
      this.counters.silent++;
      return null;
    }
    const now = this.now();
    const at = now + Math.max(0, o.delayMs ?? 0);
    const plan = this.gate.request(id, at, this.rng, o.rate);
    if (!plan) return null;
    for (const v of plan.stop) this.stopVoice(v, at);
    try {
      const src = ctx.createBufferSource();
      src.buffer = this.buffer(ctx, id);
      src.playbackRate.value = plan.rate;
      const gain = ctx.createGain();
      gain.gain.value = plan.gain;
      src.connect(gain);
      gain.connect(bus);
      src.addEventListener('ended', () => {
        if (this.voices.get(plan.voice)?.src === src) this.voices.delete(plan.voice);
        this.gate.release(plan.voice);
        gain.disconnect();
      });
      src.start(at / 1000);
      this.voices.set(plan.voice, { src, gain, level: plan.gain });
    } catch (e) {
      this.gate.release(plan.voice);
      this.fail(`эффект ${id} не запустился`, e);
      return null;
    }
    if (plan.duck) this.duck(now);
    this.counters.played++;
    return plan.voice;
  }

  private buffer(ctx: AudioContext, id: SfxId): AudioBuffer {
    let b = this.buffers.get(id);
    if (!b) {
      const samples = zzfxSamples(SFX[id].zzfx, ctx.sampleRate, this.rng);
      b = ctx.createBuffer(1, Math.max(1, samples.length), ctx.sampleRate);
      b.getChannelData(0).set(samples);
      this.buffers.set(id, b);
    }
    return b;
  }

  private stopVoice(id: number, atMs: number): void {
    const v = this.voices.get(id);
    if (!v) return;
    this.voices.delete(id);
    this.gate.release(id);
    const t = Math.max(atMs, this.now()) / 1000;
    try {
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setValueAtTime(v.level, t);
      v.gain.gain.linearRampToValueAtTime(0, t + VOICE_STOP_MS / 1000);
      v.src.stop(t + (VOICE_STOP_MS + 5) / 1000);
    } catch (e) {
      this.fail('голос не остановился', e);
    }
  }

  private stopAllVoices(atMs: number): void {
    // Удаление из Map во время обхода безопасно: удалённые ключи просто не встретятся.
    for (const id of this.voices.keys()) this.stopVoice(id, atMs);
    this.gate.clear();
  }

  private duck(now: number): void {
    const node = this.duckNode;
    if (!node) return;
    this.duckModel.request(now);
    const left = this.duckModel.remaining(now);
    this.automate(node.gain, this.duckModel.curve(now, curvePoints(left)), now, left);
  }

  // ------------------------------------------------------------ музыка

  /** Какая тема должна звучать (null — тишина). Смена — плавная, по равной мощности. */
  music(id: string | null): void {
    this.wanted = id;
    if (id !== null) this.load(id);
    this.syncMusic();
  }

  private load(id: string): void {
    if (this.trackData.has(id) || this.trackBuffers.has(id) || this.loading.has(id)) return;
    this.loading.add(id);
    this.deps.loadTrack(id).then(
      (track) => {
        this.loading.delete(id);
        this.trackData.set(id, track);
        this.syncMusic();
      },
      (e: unknown) => {
        this.loading.delete(id);
        this.fail(`тема ${id} не отрендерилась`, e);
      },
    );
  }

  private trackBuffer(ctx: AudioContext, id: string): AudioBuffer | null {
    let b = this.trackBuffers.get(id);
    if (b) return b;
    const data = this.trackData.get(id);
    if (!data) return null;
    b = ctx.createBuffer(2, Math.max(1, data.left.length), data.sampleRate);
    b.getChannelData(0).set(data.left);
    b.getChannelData(1).set(data.right);
    this.trackBuffers.set(id, b);
    // Отсчёты теперь живут в буфере контекста: вторая копия в памяти не нужна.
    this.trackData.delete(id);
    return b;
  }

  /** Привести дорожки к желаемому: что включить, что увести, какие кривые поставить. */
  private syncMusic(): void {
    const ctx = this.ctx;
    const into = this.duckNode;
    if (!ctx || !into || this.mix.isMuted('locked')) return;
    const now = this.now();
    const want = this.mix.settings.music ? this.wanted : null;
    if (want === null) {
      if (this.director.current !== null) this.director.stop(now);
    } else if (want !== this.director.current && this.trackBuffer(ctx, want)) {
      // Пока новая тема рендерится, играет прежняя: смена начнётся, когда будет что играть.
      this.director.play(want, now);
    }
    for (const st of this.director.plan(now)) {
      const fade = this.director.fade(st.id);
      if (!fade) continue;
      let node = this.tracks.get(st.id);
      if (!node) {
        const buf = this.trackBuffer(ctx, st.id);
        if (!buf) continue;
        try {
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          const gain = ctx.createGain();
          gain.gain.value = 0;
          src.connect(gain);
          gain.connect(into);
          src.start();
          node = { src, gain };
          this.tracks.set(st.id, node);
        } catch (e) {
          this.fail(`тема ${st.id} не запустилась`, e);
          continue;
        }
      }
      const left = fade.remaining(now);
      this.automate(node.gain.gain, fade.curve(now, curvePoints(left)), now, left);
    }
  }

  /** Работа раз в кадр: убрать затихшие дорожки, подготовить буфер ещё одного эффекта. */
  pump(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const id of this.director.collect(this.now())) {
      const node = this.tracks.get(id);
      if (!node) continue;
      this.tracks.delete(id);
      try {
        node.src.stop();
      } catch {
        // уже остановлена
      }
      node.gain.disconnect();
    }
    // Буферы эффектов — по одному за кадр, чтобы первое касание не ждало рендера.
    if (ctx.state === 'running') {
      const id = SFX_IDS.find((x) => !this.buffers.has(x));
      if (id) this.buffer(ctx, id);
    }
  }

  // ------------------------------------------------------------ расписание

  /**
   * Поставить кривую на параметр: удержать текущее значение (values[0]) в момент now и
   * от now + CURVE_EPS пройти по values за durMs. События не перекрываются — иначе Web Audio
   * бросает исключение, — а «удержание» не даёт отменённой кривой отдать скачок громкости.
   */
  private automate(p: AudioParam, values: number[], nowMs: number, durMs: number): void {
    const t = nowMs / 1000;
    const first = values[0] ?? 0;
    const last = values[values.length - 1] ?? first;
    try {
      if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(t);
      else p.cancelScheduledValues(t);
      p.setValueAtTime(first, t);
      if (durMs > 1 && values.length >= 2) p.setValueCurveAtTime(Float32Array.from(values), t + CURVE_EPS, durMs / 1000);
      else p.setValueAtTime(last, t + CURVE_EPS);
    } catch (e) {
      this.fail('кривая громкости не поставилась', e);
      try {
        p.cancelScheduledValues(t);
        p.setValueAtTime(last, t);
      } catch {
        // параметр недоступен: больше ничего не сделать
      }
    }
  }

  private fail(msg: string, e: unknown): void {
    this.counters.errors++;
    this.warn(msg, e);
  }

  private warn(msg: string, e?: unknown): void {
    this.deps.warn?.(msg, e);
  }

  // ------------------------------------------------------------ состояние

  status(): SoundStatus {
    const now = this.now();
    const ctx = this.ctx;
    const skipped = this.gate.stats();
    return {
      context: this.failed ? 'failed' : ctx ? ctx.state : 'none',
      silent: this.mix.silent,
      reasons: this.mix.muteReasons(),
      settings: { ...this.mix.settings },
      master: this.masterFade.gain(now),
      bus: { sfx: this.busRamp.sfx.value(now), music: this.busRamp.music.value(now) },
      duck: this.duckModel.gain(now),
      voices: this.voices.size,
      played: this.counters.played,
      skipped: { silent: this.counters.silent, gap: skipped.gap, voices: skipped.voices },
      music: {
        wanted: this.wanted,
        current: this.director.current,
        tracks: this.director.plan(now).map((x) => ({ id: x.id, gain: x.gain, rising: x.rising })),
        ready: [...new Set([...this.trackBuffers.keys(), ...this.trackData.keys()])].sort(),
        loading: [...this.loading].sort(),
      },
      suspends: this.counters.suspends,
      resumes: this.counters.resumes,
      errors: this.counters.errors,
    };
  }

  /** Узел общей громкости и контекст: отладка подключает к нему измеритель. null — контекста нет. */
  get output(): { ctx: AudioContext; node: AudioNode } | null {
    return this.ctx && this.master ? { ctx: this.ctx, node: this.master } : null;
  }
}
