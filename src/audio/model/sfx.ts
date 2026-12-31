/**
 * Звуковые эффекты (S3.3): пресеты ZzFX, разброс высоты касаний и ограничитель голосов.
 * Без Web Audio: движок спрашивает у `SfxGate`, можно ли играть, и получает план — с какой
 * скоростью (высотой) и громкостью, и какие старые голоса заглушить.
 *
 * Чек-лист «сочности»: касание — «звук с небольшим разбросом высоты»; «не хватает ресурса» —
 * «без звукового спама». Поэтому у каждого звука есть наименьший промежуток и предел голосов.
 */
import { zzfxDuration, type ZzfxParams } from './zzfx.ts';

export type SfxId = 'tap' | 'tapCrit' | 'buy' | 'coin' | 'deny' | 'reward' | 'hit' | 'crack' | 'tier';

export const SFX_IDS: readonly SfxId[] = ['tap', 'tapCrit', 'buy', 'coin', 'deny', 'reward', 'hit', 'crack', 'tier'];

/** Как выбирается высота при каждом проигрывании. */
export type PitchMode = 'fixed' | 'scale' | 'jitter';

export interface SfxDef {
  /** Параметры ZzFX (как из дизайнера, по именам). */
  readonly zzfx: Partial<ZzfxParams>;
  /** Громкость внутри шины эффектов. */
  readonly gain: number;
  /** Сколько копий этого звука могут звучать одновременно. */
  readonly maxVoices: number;
  /** Не чаще чем раз в столько мс; чаще — молча пропускаем. */
  readonly minGapMs: number;
  /** При пределе голосов: заглушить самый старый (true) или пропустить новый (false). */
  readonly steal: boolean;
  readonly pitch: PitchMode;
  /** Приглушить музыку на время звука (фанфары). */
  readonly duck: boolean;
}

/**
 * Пресеты. Арпеджио (награда, ярус) построены на гармониках: шаг скачка высоты равен половине
 * основной частоты, поэтому ноты идут по ряду 2 : 3 : 4 : 5 : 6 и звучат как мажорное трезвучие.
 */
export const SFX: Readonly<Record<SfxId, SfxDef>> = {
  // Касание Сердца: мягкий стеклянный «тинь» Живы, чуть вверх.
  tap: {
    zzfx: { volume: 0.55, randomness: 0, frequency: 660, attack: 0.002, decay: 0.02, sustain: 0.012, sustainVolume: 0.6, release: 0.11, shape: 0, slide: 3 },
    gain: 0.7,
    maxVoices: 6,
    minGapMs: 30,
    steal: true,
    pitch: 'scale',
    duck: false,
  },
  // Крит: ярче и с подскоком на октаву.
  tapCrit: {
    zzfx: { volume: 0.6, randomness: 0, frequency: 880, attack: 0.002, sustain: 0.03, release: 0.18, shape: 1, pitchJump: 880, pitchJumpTime: 0.035 },
    gain: 0.8,
    maxVoices: 3,
    minGapMs: 60,
    steal: true,
    pitch: 'jitter',
    duck: false,
  },
  // Покупка: монетный «дзынь» (классический пресет «монетка», ниже и мягче).
  buy: {
    zzfx: { volume: 0.5, randomness: 0, frequency: 1200, sustain: 0.05, release: 0.22, shape: 1, shapeCurve: 1.8, pitchJump: 600, pitchJumpTime: 0.05 },
    gain: 0.75,
    maxVoices: 3,
    minGapMs: 50,
    steal: true,
    pitch: 'jitter',
    duck: false,
  },
  // Монета долетела до счётчика: короткий щелчок, их может быть десяток подряд.
  coin: {
    zzfx: { volume: 0.35, randomness: 0, frequency: 1600, sustain: 0.005, release: 0.05, shape: 1 },
    gain: 0.5,
    maxVoices: 4,
    minGapMs: 40,
    steal: true,
    pitch: 'scale',
    duck: false,
  },
  // Не хватает: глухое «тук» вниз. Редко: игрок жмёт много раз, а слышит один отказ.
  deny: {
    zzfx: { volume: 0.45, randomness: 0, frequency: 200, sustain: 0.04, release: 0.08, shape: 1, slide: -2, filter: -1400 },
    gain: 0.6,
    maxVoices: 1,
    minGapMs: 400,
    steal: false,
    pitch: 'fixed',
    duck: false,
  },
  // Награда: искристое восходящее арпеджио (гармоники 2–5 от E4).
  reward: {
    zzfx: { volume: 0.5, randomness: 0, frequency: 659, attack: 0.01, decay: 0.02, sustain: 0.24, sustainVolume: 0.8, release: 0.25, shape: 1, pitchJump: 329.5, pitchJumpTime: 0.065, repeatTime: 0.07 },
    gain: 0.8,
    maxVoices: 2,
    minGapMs: 120,
    steal: true,
    pitch: 'fixed',
    duck: false,
  },
  // Удар по пелене: низкий шумный толчок вниз.
  hit: {
    zzfx: { volume: 0.5, randomness: 0, frequency: 110, decay: 0.03, sustain: 0.04, sustainVolume: 0.7, release: 0.22, shape: 2, slide: -4, noise: 0.9, filter: -1000 },
    gain: 0.9,
    maxVoices: 3,
    minGapMs: 50,
    steal: true,
    pitch: 'jitter',
    duck: false,
  },
  // Трещина: сухой хруст (шум, срез низких).
  crack: {
    zzfx: { volume: 0.5, randomness: 0, frequency: 1800, decay: 0.01, sustain: 0.02, sustainVolume: 0.6, release: 0.12, shape: 4, pitchJump: -600, pitchJumpTime: 0.03, bitCrush: 0.2, filter: 1200 },
    gain: 0.7,
    maxVoices: 2,
    minGapMs: 90,
    steal: true,
    pitch: 'jitter',
    duck: false,
  },
  // Новый ярус: фанфара G-D-G-B-D (гармоники 2–6 от G3) с эхом. Музыка на это время тише.
  tier: {
    zzfx: { volume: 0.9, randomness: 0, frequency: 392, attack: 0.02, decay: 0.05, sustain: 0.6, sustainVolume: 0.7, release: 0.6, shape: 1, pitchJump: 196, pitchJumpTime: 0.11, repeatTime: 0.12, delay: 0.12, tremolo: 0.1 },
    gain: 0.9,
    maxVoices: 1,
    minGapMs: 500,
    steal: true,
    pitch: 'fixed',
    duck: true,
  },
};

/** Всего голосов эффектов одновременно (слабые телефоны). */
export const MAX_VOICES = 12;

/** Ступени мажорной пентатоники, полутоны: любые две подряд звучат согласно. */
export const PENTATONIC = [0, 2, 4, 7, 9] as const;

/** Случайная расстройка «вживую», центы (±). */
export const DETUNE_CENTS = 12;

/** Разброс для режима 'jitter', полутоны (±). */
export const JITTER_SEMITONES = 0.6;

export function semitonesToRate(semi: number): number {
  return 2 ** (semi / 12);
}

/**
 * Высота следующего касания: ступень пентатоники, не та же, что в прошлый раз, плюс лёгкая
 * расстройка. Частые касания звучат мелодией, а не пулемётом одной ноты.
 */
export class PitchPicker {
  private last = -1;

  next(rng: () => number): number {
    const n = PENTATONIC.length;
    let i = Math.min(n - 1, Math.floor(rng() * n));
    if (i === this.last) i = (i + 1 + Math.min(n - 2, Math.floor(rng() * (n - 1)))) % n;
    this.last = i;
    const cents = (rng() * 2 - 1) * DETUNE_CENTS;
    return semitonesToRate((PENTATONIC[i] ?? 0) + cents / 100);
  }
}

export interface Voice {
  readonly id: number;
  readonly sound: SfxId;
  readonly start: number;
  readonly end: number;
}

/** Решение ограничителя: что играть и что заглушить. */
export interface PlayPlan {
  /** Номер нового голоса (движок хранит по нему узел, чтобы заглушить при краже). */
  readonly voice: number;
  readonly sound: SfxId;
  /** Скорость проигрывания = высота (1 — как записано). */
  readonly rate: number;
  /** Громкость внутри шины эффектов. */
  readonly gain: number;
  /** Голоса, которые надо заглушить (кража при пределе). */
  readonly stop: number[];
  readonly duck: boolean;
  /** Длительность с учётом скорости, мс. */
  readonly durationMs: number;
}

export type SkipReason = 'gap' | 'voices';

/**
 * Ограничитель голосов. Время — мс на часах движка (AudioContext.currentTime × 1000):
 * звук можно запросить и на будущее (монеты долетают по очереди).
 */
export class SfxGate {
  private voices: Voice[] = [];
  private readonly lastStart = new Map<SfxId, number>();
  private readonly pickers = new Map<SfxId, PitchPicker>();
  private nextId = 1;
  private skipped: Record<SkipReason, number> = { gap: 0, voices: 0 };

  readonly defs: Readonly<Record<SfxId, SfxDef>>;
  readonly maxVoices: number;
  /** Длительность пресетов при скорости 1, мс (считается один раз). */
  private readonly baseMs = new Map<SfxId, number>();

  constructor(defs: Readonly<Record<SfxId, SfxDef>> = SFX, maxVoices = MAX_VOICES) {
    this.defs = defs;
    this.maxVoices = maxVoices;
    for (const id of SFX_IDS) this.baseMs.set(id, zzfxDuration(defs[id].zzfx) * 1000);
  }

  /** Высота для режима звука. */
  pitch(sound: SfxId, rng: () => number): number {
    const mode = this.defs[sound].pitch;
    if (mode === 'fixed') return 1;
    if (mode === 'jitter') return semitonesToRate((rng() * 2 - 1) * JITTER_SEMITONES);
    let p = this.pickers.get(sound);
    if (!p) this.pickers.set(sound, (p = new PitchPicker()));
    return p.next(rng);
  }

  /**
   * Можно ли играть sound в момент at. Если да — голос уже учтён, вернётся план; если нет — null.
   * rate — высота (если не задана, выбирается по режиму звука).
   */
  request(sound: SfxId, at: number, rng: () => number = Math.random, rate?: number): PlayPlan | null {
    const def = this.defs[sound];
    this.prune(at);
    const last = this.lastStart.get(sound);
    if (last !== undefined && Math.abs(at - last) < def.minGapMs) {
      this.skipped.gap++;
      return null;
    }
    const stop: number[] = [];
    const same = this.voices.filter((v) => v.sound === sound);
    if (same.length >= def.maxVoices) {
      if (!def.steal) {
        this.skipped.voices++;
        return null;
      }
      const oldest = same[0];
      if (oldest) stop.push(oldest.id);
    }
    if (this.voices.length - stop.length >= this.maxVoices) {
      const victim = this.voices.find((v) => !stop.includes(v.id));
      if (victim) stop.push(victim.id);
    }
    if (stop.length > 0) this.voices = this.voices.filter((v) => !stop.includes(v.id));

    const r = rate ?? this.pitch(sound, rng);
    const durationMs = (this.baseMs.get(sound) ?? 0) / r;
    const voice: Voice = { id: this.nextId++, sound, start: at, end: at + durationMs };
    this.voices.push(voice);
    this.voices.sort((a, b) => a.start - b.start);
    this.lastStart.set(sound, at);
    return { voice: voice.id, sound, rate: r, gain: def.gain, stop, duck: def.duck, durationMs };
  }

  /** Голос закончился раньше (движок заглушил его сам). */
  release(id: number): void {
    this.voices = this.voices.filter((v) => v.id !== id);
  }

  /** Заглушить всё (уход в тишину): голоса и отметки времени сбрасываются. */
  clear(): number[] {
    const ids = this.voices.map((v) => v.id);
    this.voices = [];
    this.lastStart.clear();
    return ids;
  }

  /** Сколько голосов звучит в момент at. */
  active(at: number): number {
    this.prune(at);
    return this.voices.length;
  }

  stats(): Readonly<Record<SkipReason, number>> {
    return { ...this.skipped };
  }

  private prune(at: number): void {
    if (this.voices.some((v) => v.end <= at)) this.voices = this.voices.filter((v) => v.end > at);
  }
}
