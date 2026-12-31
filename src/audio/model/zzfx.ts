/**
 * Синтезатор звуков по алгоритму ZzFX (Frank Force, MIT, https://github.com/KilledByAPixel/ZzFX).
 * Переписан на TypeScript без Web Audio: на входе параметры, на выходе отсчёты Float32Array.
 * Поэтому звуки проверяются тестами в Node, а движок только кладёт отсчёты в AudioBuffer.
 *
 * Параметры совпадают с массивом из дизайнера ZzFX (тот же порядок), так что пресет из дизайнера
 * переносится как есть. Отличия от оригинала:
 * - случайность через переданный генератор, а не Math.random (звук повторяем в тестах);
 * - частота дискретизации — параметр (у телефонов бывает 48 000, а не 44 100);
 * - без общей громкости zzfxV: громкость задают шины микса.
 *
 * Лицензия ZzFX (MIT) — в `src/audio/LICENSE-zzfx.txt`.
 */

/** Параметры ZzFX по именам. Порядок полей = порядок в массиве дизайнера. */
export interface ZzfxParams {
  volume: number;
  randomness: number;
  frequency: number;
  attack: number;
  sustain: number;
  release: number;
  /** 0 синус, 1 треугольник, 2 пила, 3 тангенс, 4 шум. */
  shape: number;
  shapeCurve: number;
  slide: number;
  deltaSlide: number;
  pitchJump: number;
  pitchJumpTime: number;
  repeatTime: number;
  noise: number;
  modulation: number;
  bitCrush: number;
  delay: number;
  sustainVolume: number;
  decay: number;
  tremolo: number;
  /** Фильтр: > 0 — срез низких выше частоты (ВЧ), < 0 — срез высоких (НЧ), Гц. */
  filter: number;
}

export const ZZFX_ORDER = [
  'volume',
  'randomness',
  'frequency',
  'attack',
  'sustain',
  'release',
  'shape',
  'shapeCurve',
  'slide',
  'deltaSlide',
  'pitchJump',
  'pitchJumpTime',
  'repeatTime',
  'noise',
  'modulation',
  'bitCrush',
  'delay',
  'sustainVolume',
  'decay',
  'tremolo',
  'filter',
] as const satisfies readonly (keyof ZzfxParams)[];

export const ZZFX_DEFAULTS: Readonly<ZzfxParams> = {
  volume: 1,
  randomness: 0.05,
  frequency: 220,
  attack: 0,
  sustain: 0,
  release: 0.1,
  shape: 0,
  shapeCurve: 1,
  slide: 0,
  deltaSlide: 0,
  pitchJump: 0,
  pitchJumpTime: 0,
  repeatTime: 0,
  noise: 0,
  modulation: 0,
  bitCrush: 0,
  delay: 0,
  sustainVolume: 1,
  decay: 0,
  tremolo: 0,
  filter: 0,
};

/** Массив из дизайнера ZzFX (пропуски `,,` — значения по умолчанию) → параметры по именам. */
export function zzfxParams(arr: readonly (number | undefined)[]): ZzfxParams {
  const p: ZzfxParams = { ...ZZFX_DEFAULTS };
  ZZFX_ORDER.forEach((k, i) => {
    const v = arr[i];
    if (typeof v === 'number' && Number.isFinite(v)) p[k] = v;
  });
  return p;
}

/** Длина звука в секундах (без генерации). */
export function zzfxDuration(p: Partial<ZzfxParams>, sampleRate = 44100): number {
  const q = { ...ZZFX_DEFAULTS, ...p };
  const len = Math.floor(q.attack * sampleRate + 9 + q.decay * sampleRate + q.sustain * sampleRate + q.release * sampleRate + q.delay * sampleRate);
  return len / sampleRate;
}

const sign = (x: number): number => (x < 0 ? -1 : 1);

/**
 * Сгенерировать звук. rng — генератор [0, 1) для параметра randomness (по умолчанию без
 * случайности: середина диапазона).
 */
export function zzfxSamples(params: Partial<ZzfxParams>, sampleRate = 44100, rng: () => number = () => 0.5): Float32Array {
  const q = { ...ZZFX_DEFAULTS, ...params };
  const PI2 = Math.PI * 2;
  const sr = sampleRate;
  let slide = (q.slide * 500 * PI2) / sr / sr;
  const startSlide = slide;
  let frequency = (q.frequency * (1 + q.randomness * 2 * rng() - q.randomness) * PI2) / sr;
  let startFrequency = frequency;

  // Двухполюсный фильтр (биквад), как в ZzFX: добротность 2.
  const quality = 2;
  const w = (PI2 * Math.abs(q.filter) * 2) / sr;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / 2 / quality;
  const a0 = 1 + alpha;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  const b0 = (1 + sign(q.filter) * cos) / 2 / a0;
  const b1 = -(sign(q.filter) + cos) / a0;
  const b2 = b0;
  let x2 = 0;
  let x1 = 0;
  let y2 = 0;
  let y1 = 0;

  const attack = q.attack * sr + 9; // минимальная атака против щелчка
  const decay = q.decay * sr;
  const sustain = q.sustain * sr;
  const release = q.release * sr;
  const delay = q.delay * sr;
  const deltaSlide = (q.deltaSlide * 500 * PI2) / sr ** 3;
  const modulation = (q.modulation * PI2) / sr;
  const pitchJump = (q.pitchJump * PI2) / sr;
  const pitchJumpTime = q.pitchJumpTime * sr;
  const repeatTime = Math.floor(q.repeatTime * sr);
  const crush = Math.floor(q.bitCrush * 100);
  const length = Math.floor(attack + decay + sustain + release + delay);
  const volume = q.volume;

  const b = new Float32Array(Math.max(0, length));
  let t = 0;
  let tm = 0;
  let j = 1;
  let r = 0;
  let c = 0;
  let s = 0;

  for (let i = 0; i < length; i++) {
    // Понижение разрядности: новый отсчёт только каждые crush шагов (0 — каждый).
    if (!(crush > 0 && ++c % crush)) {
      const shape = q.shape;
      s =
        shape > 3
          ? Math.sin(t ** 3) // шум
          : shape > 2
            ? Math.max(Math.min(Math.tan(t), 1), -1) // тангенс
            : shape > 1
              ? 1 - ((((2 * t) / PI2) % 2) + 2) % 2 // пила
              : shape > 0
                ? 1 - 4 * Math.abs(Math.round(t / PI2) - t / PI2) // треугольник
                : Math.sin(t); // синус

      const env =
        i < attack
          ? i / attack
          : i < attack + decay
            ? 1 - ((i - attack) / decay) * (1 - q.sustainVolume)
            : i < attack + decay + sustain
              ? q.sustainVolume
              : i < length - delay
                ? ((length - i - delay) / release) * q.sustainVolume
                : 0;
      s = (repeatTime ? 1 - q.tremolo + q.tremolo * Math.sin((PI2 * i) / repeatTime) : 1) * sign(s) * Math.abs(s) ** q.shapeCurve * env;

      if (delay) {
        const back = i - delay;
        const echo = back < 0 ? 0 : ((i < length - delay ? 1 : (length - i) / delay) * (b[Math.floor(back)] ?? 0)) / 2 / (volume || 1);
        s = s / 2 + echo;
      }

      if (q.filter) {
        const y = b2 * x2 + b1 * x1 + b0 * s - a2 * y2 - a1 * y1;
        x2 = x1;
        x1 = s;
        y2 = y1;
        y1 = y;
        s = y;
      }
    }
    b[i] = s * volume;

    slide += deltaSlide;
    frequency += slide;
    const f = frequency * Math.cos(modulation * tm++);
    t += f + f * q.noise * Math.sin(i ** 5);

    if (j && ++j > pitchJumpTime) {
      frequency += pitchJump;
      startFrequency += pitchJump;
      j = 0;
    }
    if (repeatTime && !(++r % repeatTime)) {
      frequency = startFrequency;
      slide = startSlide;
      j = j || 1;
    }
  }
  return b;
}

/** Пик по модулю (для нормировки и проверок). */
export function peak(samples: Float32Array): number {
  let m = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i] ?? 0);
    if (v > m) m = v;
  }
  return m;
}

/** Среднеквадратичная громкость. */
export function rms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] ?? 0;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}
