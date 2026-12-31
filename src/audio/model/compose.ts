/**
 * Процедурная музыка (S3.3): лад, гармония и ноты → отсчёты, без файлов и без Web Audio.
 * Гусли (щипок, аддитивный синтез), свирель (синус с вибрато и дыханием), бурдон (низкий
 * тянущийся тон) и простая реверберация. Петля бесшовная: хвосты нот и эха с конца петли
 * дописываются в её начало, а частоты бурдона подогнаны под целое число периодов на петлю.
 *
 * Зачем так, а не файлы: ноль байт в архиве, нет вопросов к лицензии, тему яруса можно
 * поменять одной строкой. Если позже возьмём записи CC0 (план, раздел «Звук»), проигрыватель
 * их примет так же: ему всё равно, откуда отсчёты.
 *
 * Рендер пошаговый (`TrackRenderer.step`): движок растягивает его на несколько кадров, чтобы
 * игра не замирала. Всё детерминировано: одинаковая тема → одинаковые отсчёты.
 */

/** Ступени ладов, полутоны от тоники. */
export const MODES = {
  dorian: [0, 2, 3, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
} as const satisfies Record<string, readonly number[]>;

export type ModeName = keyof typeof MODES;

export interface TrackSpec {
  readonly id: string;
  readonly seed: number;
  readonly bpm: number;
  /** Тактов в петле (размер 4/4). */
  readonly bars: number;
  /** Тоника, номер MIDI (50 — ре малой октавы). */
  readonly root: number;
  readonly mode: ModeName;
  /** Ступень лада (с нуля) — основание аккорда каждого такта, по кругу. */
  readonly progression: readonly number[];
  /** Свирель во второй половине каждой восьмитактовой фразы. */
  readonly flute: boolean;
  /** Яркость гуслей 0…1: сколько высоких гармоник. */
  readonly bright: number;
  /** Доля «эха», 0…1. */
  readonly reverb: number;
}

/**
 * Темы. «Сердце Древа» — ре дорийский (Dm C G Dm F C Am Dm): светло, но по-сказочному.
 * «Сумерки» — ля эолийский, медленнее и темнее, без свирели (вечер, отсутствие, Корни).
 */
export const TRACKS = {
  heart: { id: 'heart', seed: 1901, bpm: 76, bars: 16, root: 50, mode: 'dorian', progression: [0, 6, 3, 0, 2, 6, 4, 0], flute: true, bright: 0.6, reverb: 0.32 },
  dusk: { id: 'dusk', seed: 4417, bpm: 64, bars: 8, root: 45, mode: 'aeolian', progression: [0, 5, 2, 6], flute: false, bright: 0.3, reverb: 0.4 },
} as const satisfies Record<string, TrackSpec>;

export type TrackId = keyof typeof TRACKS;

export const MUSIC_SAMPLE_RATE = 22050;
/** Хвост после петли, с: сюда звучат последние ноты и эхо, потом он переносится в начало. */
export const TAIL_SECONDS = 6;

export type Instrument = 'pluck' | 'bass' | 'flute';

export interface NoteEvent {
  /** Начало, с от начала петли. */
  readonly t: number;
  /** Длительность (для щипка — сколько звенеть), с. */
  readonly dur: number;
  readonly midi: number;
  readonly vel: number;
  readonly inst: Instrument;
  /** Панорама −1 (лево) … 1 (право). */
  readonly pan: number;
}

/** mulberry32: маленький детерминированный генератор [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function midiToHz(m: number): number {
  return 440 * 2 ** ((m - 69) / 12);
}

/** Номер MIDI ступени лада (ступени могут уходить за октаву и ниже нуля). */
export function degreeToMidi(spec: Pick<TrackSpec, 'root' | 'mode'>, deg: number): number {
  const steps = MODES[spec.mode];
  const oct = Math.floor(deg / 7);
  const i = ((deg % 7) + 7) % 7;
  return spec.root + 12 * oct + (steps[i] ?? 0);
}

export function loopSeconds(spec: Pick<TrackSpec, 'bpm' | 'bars'>): number {
  return (spec.bars * 4 * 60) / spec.bpm;
}

/** Узоры перебора на восьмые: индексы в [основание, терция, квинта, октава]. */
const ARP_PATTERNS = [
  [0, 1, 2, 3, 2, 1, 0, 2],
  [0, 2, 3, 2, 1, 2, 3, 2],
  [0, 1, 2, 1, 3, 2, 1, 2],
  [3, 2, 1, 2, 0, 2, 1, 2],
] as const;

const pick = <T>(rng: () => number, xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))] as T;

/** Ноты петли (без бурдона: он тянется всю петлю и рисуется отдельно). */
export function compose(spec: TrackSpec): NoteEvent[] {
  const rng = mulberry32(spec.seed);
  const beat = 60 / spec.bpm;
  const out: NoteEvent[] = [];
  let pattern: readonly number[] = ARP_PATTERNS[0];
  let fluteDeg = 9;

  for (let bar = 0; bar < spec.bars; bar++) {
    const deg = spec.progression[bar % spec.progression.length] ?? 0;
    const chord = [deg, deg + 2, deg + 4, deg + 7];
    const t0 = bar * 4 * beat;
    if (bar % 2 === 0) pattern = pick(rng, ARP_PATTERNS);

    // Бас: основание аккорда на сильную долю, и иногда квинта на третью.
    out.push({ t: t0, dur: 3.2, midi: degreeToMidi(spec, deg - 7), vel: 0.75, inst: 'bass', pan: -0.1 });
    if (rng() < 0.5) out.push({ t: t0 + 2 * beat, dur: 2.4, midi: degreeToMidi(spec, deg - 3), vel: 0.5, inst: 'bass', pan: -0.1 });

    // Перебор гуслей восьмыми; на сильной доле нота всегда, остальные иногда молчат.
    for (let e = 0; e < 8; e++) {
      if (e > 0 && rng() < 0.16) continue;
      const tone = chord[pattern[e] ?? 0] ?? deg;
      const vel = e === 0 ? 0.85 : e === 4 ? 0.7 : 0.5 + rng() * 0.2;
      const swing = e % 2 === 1 ? beat * 0.04 : 0;
      out.push({ t: t0 + (e * beat) / 2 + swing, dur: 2.6, midi: degreeToMidi(spec, tone), vel, inst: 'pluck', pan: -0.35 + (pattern[e] ?? 0) * 0.23 });
    }

    // Свирель: вторая половина каждой восьмитактовой фразы.
    if (spec.flute && bar % 8 >= 4) {
      let b = 0;
      while (b < 4) {
        const len = Math.min(4 - b, pick(rng, [1, 1, 2, 2, 3]));
        if (rng() < 0.2 && b > 0) {
          b += 1;
          continue;
        }
        if (b === 0 || len >= 2) {
          // Сильная доля и долгие ноты — ближайший звук аккорда.
          const targets = chord.map((c) => c + 7).concat(chord.map((c) => c));
          fluteDeg = targets.reduce((best, c) => (Math.abs(c - fluteDeg) < Math.abs(best - fluteDeg) ? c : best), targets[0] ?? fluteDeg);
        } else {
          fluteDeg += rng() < 0.5 ? -1 : 1;
        }
        fluteDeg = Math.max(7, Math.min(13, fluteDeg));
        out.push({ t: t0 + b * beat, dur: len * beat * 0.95, midi: degreeToMidi(spec, fluteDeg), vel: 0.55, inst: 'flute', pan: 0.25 });
        b += len;
      }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

// ---------------------------------------------------------------- синтез

/** Панорама с равной мощностью. */
function panGains(p: number): [number, number] {
  const a = ((Math.max(-1, Math.min(1, p)) + 1) * Math.PI) / 4;
  return [Math.cos(a), Math.sin(a)];
}

/** Щипок: несколько гармоник с затуханием, высокие гаснут быстрее. Рекурсивные осцилляторы. */
function renderPluck(L: Float32Array, R: Float32Array, start: number, sr: number, n: NoteEvent, bright: number, bass: boolean): void {
  const f = midiToHz(n.midi);
  const partials = bass ? 4 : 6;
  const base = Math.min(n.dur, 2.4 * (220 / f) ** 0.3);
  // Не длиннее хвоста петли (иначе обрежется на шве), конец — короткое затухание без щелчка.
  const len = Math.min(L.length - start, Math.floor(Math.min(n.dur * 1.6, base * 4.5, TAIL_SECONDS - 0.5) * sr));
  if (len <= 0) return;
  const fadeLen = Math.floor(0.05 * sr);
  const fadeFrom = len - fadeLen;
  const [gl, gr] = panGains(n.pan);
  const attack = Math.floor(0.004 * sr);
  const amp = n.vel * (bass ? 0.32 : 0.22);
  for (let k = 1; k <= partials; k++) {
    const fk = f * k * Math.sqrt(1 + 0.0004 * k * k);
    if (fk >= sr / 2 - 200) break;
    const w = (2 * Math.PI * fk) / sr;
    const c = 2 * Math.cos(w);
    let s1 = Math.sin(-w);
    let s0 = 0;
    const tau = base / (1 + (bass ? 1.2 : 0.8) * (k - 1));
    const decay = Math.exp(-1 / (tau * sr));
    let env = amp * (k === 1 ? 1 : (bright * 0.9 + 0.1) / k ** 1.2);
    for (let i = 0; i < len; i++) {
      const s = c * s0 - s1;
      s1 = s0;
      s0 = s;
      const a = i < attack ? i / attack : i > fadeFrom ? (len - i) / fadeLen : 1;
      const v = s1 * env * a;
      const j = start + i;
      L[j] = (L[j] ?? 0) + v * gl;
      R[j] = (R[j] ?? 0) + v * gr;
      env *= decay;
      if (env < 1e-5) break;
    }
  }
}

/** Свирель: синус с обертонами, вибрато после атаки и немного «дыхания». */
function renderFlute(L: Float32Array, R: Float32Array, start: number, sr: number, n: NoteEvent, rng: () => number): void {
  const f = midiToHz(n.midi);
  const len = Math.min(L.length - start, Math.floor((n.dur + 0.15) * sr));
  const [gl, gr] = panGains(n.pan);
  const att = 0.08 * sr;
  const rel = 0.15 * sr;
  const body = n.dur * sr;
  let ph = 0;
  let breath = 0;
  const amp = n.vel * 0.16;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const vib = 1 + 0.006 * Math.sin(2 * Math.PI * 5.2 * t) * Math.min(1, t / 0.3);
    ph += (2 * Math.PI * f * vib) / sr;
    const env = i < att ? i / att : i < body ? 1 - 0.15 * ((i - att) / Math.max(1, body - att)) : Math.max(0, 0.85 * (1 - (i - body) / rel));
    breath = breath * 0.9 + (rng() * 2 - 1) * 0.1;
    const v = (Math.sin(ph) + 0.18 * Math.sin(2 * ph) + 0.06 * Math.sin(3 * ph) + breath * 0.25) * env * amp;
    const j = start + i;
    L[j] = (L[j] ?? 0) + v * gl;
    R[j] = (R[j] ?? 0) + v * gr;
  }
}

/** Частота, подогнанная под целое число периодов на петлю (бесшовный бурдон). */
export function loopFrequency(hz: number, loopSec: number): number {
  return Math.max(1, Math.round(hz * loopSec)) / loopSec;
}

/** Реверберация по схеме Freeverb (4 гребёнки и 2 фазовращателя на канал), пошагово. */
class Reverb {
  private readonly combs: { buf: Float32Array; i: number; store: number }[][];
  private readonly alls: { buf: Float32Array; i: number }[][];
  private readonly feedback = 0.8;
  private readonly damp = 0.3;

  constructor(sr: number) {
    const k = sr / 44100;
    const spread = 23;
    const combLens = [1116, 1188, 1277, 1356];
    const allLens = [556, 441];
    this.combs = [0, spread].map((s) => combLens.map((n) => ({ buf: new Float32Array(Math.max(1, Math.round((n + s) * k))), i: 0, store: 0 })));
    this.alls = [0, spread].map((s) => allLens.map((n) => ({ buf: new Float32Array(Math.max(1, Math.round((n + s) * k))), i: 0 })));
  }

  /** Обработать отрезок [from, to): эхо добавляется к самим каналам с долей wet. */
  process(L: Float32Array, R: Float32Array, from: number, to: number, wet: number): void {
    const chans = [L, R];
    for (let i = from; i < to; i++) {
      const x = ((L[i] ?? 0) + (R[i] ?? 0)) * 0.5 * 0.04;
      for (let c = 0; c < 2; c++) {
        let out = 0;
        for (const cb of this.combs[c] ?? []) {
          const y = cb.buf[cb.i] ?? 0;
          cb.store = y * (1 - this.damp) + cb.store * this.damp;
          cb.buf[cb.i] = x + cb.store * this.feedback;
          cb.i = cb.i + 1 === cb.buf.length ? 0 : cb.i + 1;
          out += y;
        }
        for (const ap of this.alls[c] ?? []) {
          const b = ap.buf[ap.i] ?? 0;
          ap.buf[ap.i] = out + b * 0.5;
          ap.i = ap.i + 1 === ap.buf.length ? 0 : ap.i + 1;
          out = b - out;
        }
        const ch = chans[c];
        if (ch) ch[i] = (ch[i] ?? 0) + out * wet;
      }
    }
  }
}

export interface RenderedTrack {
  readonly id: string;
  readonly sampleRate: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
}

/** Пошаговый рендер темы: `step()` делает кусок работы (несколько мс) и говорит, всё ли готово. */
export class TrackRenderer {
  readonly spec: TrackSpec;
  readonly sampleRate: number;
  readonly loopSamples: number;
  private readonly L: Float32Array;
  private readonly R: Float32Array;
  private readonly jobs: (() => void)[] = [];
  private next = 0;
  private resultValue: RenderedTrack | null = null;

  /** Сколько отсчётов обрабатывает один шаг бурдона и реверберации. */
  static readonly CHUNK = 8192;

  constructor(spec: TrackSpec, sampleRate = MUSIC_SAMPLE_RATE) {
    this.spec = spec;
    this.sampleRate = sampleRate;
    const loopSec = loopSeconds(spec);
    this.loopSamples = Math.round(loopSec * sampleRate);
    const total = this.loopSamples + Math.round(TAIL_SECONDS * sampleRate);
    this.L = new Float32Array(total);
    this.R = new Float32Array(total);
    const sr = sampleRate;
    const rng = mulberry32(spec.seed ^ 0x5eed);

    for (const n of compose(spec)) {
      this.jobs.push(() => {
        const start = Math.round(n.t * sr);
        if (n.inst === 'flute') renderFlute(this.L, this.R, start, sr, n, rng);
        else renderPluck(this.L, this.R, start, sr, n, spec.bright, n.inst === 'bass');
      });
    }

    // Бурдон: тоника и квинта двумя октавами ниже, медленно «дышит» (2 волны на петлю).
    const drone = [
      { hz: loopFrequency(midiToHz(spec.root - 12), loopSec), amp: 0.05, pan: -0.2 },
      { hz: loopFrequency(midiToHz(spec.root - 5), loopSec), amp: 0.03, pan: 0.2 },
    ];
    const lfo = (2 * Math.PI * 2) / this.loopSamples;
    for (let from = 0; from < this.loopSamples; from += TrackRenderer.CHUNK) {
      const to = Math.min(this.loopSamples, from + TrackRenderer.CHUNK);
      this.jobs.push(() => {
        for (const d of drone) {
          const [gl, gr] = panGains(d.pan);
          const w = (2 * Math.PI * d.hz) / sr;
          for (let i = from; i < to; i++) {
            const ph = w * i;
            const v = (Math.sin(ph) + 0.25 * Math.sin(2 * ph) + 0.08 * Math.sin(3 * ph)) * d.amp * (0.7 + 0.3 * Math.sin(lfo * i));
            this.L[i] = (this.L[i] ?? 0) + v * gl;
            this.R[i] = (this.R[i] ?? 0) + v * gr;
          }
        }
      });
    }

    const reverb = new Reverb(sr);
    for (let from = 0; from < total; from += TrackRenderer.CHUNK) {
      const to = Math.min(total, from + TrackRenderer.CHUNK);
      this.jobs.push(() => reverb.process(this.L, this.R, from, to, spec.reverb * 2.2));
    }

    this.jobs.push(() => this.finish());
  }

  get done(): boolean {
    return this.next >= this.jobs.length;
  }

  /** Доля сделанной работы 0…1. */
  get progress(): number {
    return this.jobs.length === 0 ? 1 : this.next / this.jobs.length;
  }

  /** Сделать один кусок работы. Возвращает true, когда тема готова. */
  step(): boolean {
    const job = this.jobs[this.next];
    if (job) {
      job();
      this.next++;
    }
    return this.done;
  }

  get result(): RenderedTrack | null {
    return this.resultValue;
  }

  /** Перенести хвост в начало, обрезать до петли, выровнять громкость (пик 0,8). */
  private finish(): void {
    const n = this.loopSamples;
    const tail = this.L.length - n;
    for (let i = 0; i < tail; i++) {
      const j = i % n;
      this.L[j] = (this.L[j] ?? 0) + (this.L[n + i] ?? 0);
      this.R[j] = (this.R[j] ?? 0) + (this.R[n + i] ?? 0);
    }
    const left = this.L.slice(0, n);
    const right = this.R.slice(0, n);
    let p = 0;
    for (let i = 0; i < n; i++) p = Math.max(p, Math.abs(left[i] ?? 0), Math.abs(right[i] ?? 0));
    const k = p > 0 ? 0.8 / p : 1;
    for (let i = 0; i < n; i++) {
      left[i] = (left[i] ?? 0) * k;
      right[i] = (right[i] ?? 0) * k;
    }
    this.resultValue = { id: this.spec.id, sampleRate: this.sampleRate, left, right };
  }
}

/** Отрендерить тему целиком (тесты и инструменты; в игре — пошагово). */
export function renderTrack(spec: TrackSpec, sampleRate = MUSIC_SAMPLE_RATE): RenderedTrack {
  const r = new TrackRenderer(spec, sampleRate);
  while (!r.step());
  const out = r.result;
  if (!out) throw new Error(`Тема ${spec.id} не отрендерилась`);
  return out;
}
