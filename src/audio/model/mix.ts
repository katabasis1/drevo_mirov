/**
 * Модель микса (S3.3) без Web Audio: громкости шин, причины тишины и плавные переходы.
 * Звуковой движок (`audio/engine.ts`) только переносит эти числа в узлы GainNode.
 *
 * Шины: `sfx` (эффекты ZzFX) и `music`. Над ними — общая громкость, которую гасят причины тишины:
 * свёрнутая вкладка, потеря фокуса, пауза платформы, реклама. Причины независимы: звук вернётся,
 * только когда снята последняя (реклама кончилась, но вкладка всё ещё свёрнута — тишина).
 * Требование Яндекса: в фоновой вкладке и во время рекламы звука нет.
 *
 * Время — в миллисекундах снаружи, как в `fx/model`.
 */

export type Bus = 'sfx' | 'music';

/** Почему сейчас тихо. `locked` — браузер ещё не разрешил звук (не было касания). */
export type MuteReason = 'hidden' | 'blur' | 'pause' | 'ad' | 'locked';

export const MUTE_REASONS: readonly MuteReason[] = ['hidden', 'blur', 'pause', 'ad', 'locked'];

/** Настройки игрока. Хранение и экран настроек — S3.4. */
export interface SoundSettings {
  sound: boolean;
  music: boolean;
  /** Положение ползунка 0…1, не усиление: см. `sliderGain`. */
  sfxVolume: number;
  musicVolume: number;
}

export function defaultSoundSettings(): SoundSettings {
  return { sound: true, music: true, sfxVolume: 0.8, musicVolume: 0.6 };
}

/** Запас по громкости шин: музыка лежит под эффектами и не спорит с касаниями. */
export const BUS_LEVEL: Readonly<Record<Bus, number>> = { sfx: 0.9, music: 0.5 };

/** Нижний край ползунка, дБ. Ниже — тишина. */
export const SLIDER_MIN_DB = -40;

/** Длительности переходов, мс. */
export const FADE = {
  /** Тишина по причине (вкладка, реклама): быстро, но без щелчка. */
  mute: 60,
  /** Возврат звука: чуть мягче. */
  unmute: 250,
  /** Смена музыки. */
  cross: 2500,
  /** Первое появление музыки. */
  musicIn: 3000,
  /** Изменение громкости ползунком. */
  slider: 80,
} as const;

/** Приглушение музыки под крупное событие (рост яруса, фанфары). */
export const DUCK = { gain: 0.45, attackMs: 80, holdMs: 900, releaseMs: 700 } as const;

export function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : Number.isFinite(x) ? x : 0;
}

export function dbToGain(db: number): number {
  return 10 ** (db / 20);
}

export function gainToDb(gain: number): number {
  return gain > 0 ? 20 * Math.log10(gain) : -Infinity;
}

/**
 * Ползунок → усиление. Слух логарифмический: середина ползунка должна звучать как «вдвое
 * тише», а не почти как максимум. Поэтому ползунок идёт по децибелам от −40 дБ до 0, а 0 — тишина.
 */
export function sliderGain(v: number): number {
  const x = clamp01(v);
  if (x === 0) return 0;
  return dbToGain(SLIDER_MIN_DB * (1 - x));
}

/** Полуоборот: угол равной мощности, при котором усиление максимально. */
export const HALF_PI = Math.PI / 2;

/**
 * Смена по равной мощности: в точке p ∈ [0, 1] уходящая дорожка звучит с cos, входящая с sin.
 * Сумма квадратов всегда 1, поэтому посередине нет провала громкости, как при линейной смене.
 */
export function equalPower(p: number): { out: number; in: number } {
  const a = clamp01(p) * HALF_PI;
  return { out: Math.cos(a), in: Math.sin(a) };
}

/**
 * Плавный переход громкости по равной мощности. Состояние — угол: усиление = sin(угол),
 * 0 — тишина, π/2 — полная громкость. Если переход прерывают, новый начинается с текущего угла,
 * поэтому громкость не прыгает, а частичный переход занимает пропорционально меньше времени.
 */
export class Fade {
  private a0: number;
  private a1: number;
  private t0 = 0;
  private dur = 0;

  constructor(on = false) {
    this.a0 = this.a1 = on ? HALF_PI : 0;
  }

  /** Начать подъём (on = true) или спад к тишине за ms (полный переход). */
  to(on: boolean, now: number, ms: number): void {
    const a = this.angle(now);
    const target = on ? HALF_PI : 0;
    this.a0 = a;
    this.a1 = target;
    this.t0 = now;
    this.dur = ms > 0 ? (ms * Math.abs(target - a)) / HALF_PI : 0;
  }

  /** Сразу встать в положение без перехода. */
  set(on: boolean): void {
    this.a0 = this.a1 = on ? HALF_PI : 0;
    this.dur = 0;
  }

  angle(now: number): number {
    if (this.dur <= 0) return this.a1;
    const p = clamp01((now - this.t0) / this.dur);
    // Допуск: длительность частичного перехода — дробь от π, конец не должен «недотягивать».
    return p >= 1 - 1e-9 ? this.a1 : this.a0 + (this.a1 - this.a0) * p;
  }

  gain(now: number): number {
    return Math.sin(this.angle(now));
  }

  /** Куда идём: true — к полной громкости. */
  get rising(): boolean {
    return this.a1 > 0;
  }

  done(now: number): boolean {
    return this.dur <= 0 || now >= this.t0 + this.dur - 1e-6;
  }

  /** Сколько мс осталось до конца перехода. */
  remaining(now: number): number {
    return this.dur <= 0 ? 0 : Math.max(0, this.t0 + this.dur - now);
  }

  /**
   * Кривая от now до конца перехода для `AudioParam.setValueCurveAtTime`: points значений,
   * умноженных на peak. Первое значение — текущая громкость (без скачка), последнее — цель.
   */
  curve(now: number, points: number, peak = 1): number[] {
    const n = Math.max(2, Math.floor(points));
    const end = this.t0 + this.dur;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = now + ((end - now) * i) / (n - 1);
      out.push(peak * this.gain(t));
    }
    return out;
  }
}

/**
 * Приглушение музыки (ducking): под фанфары яруса музыка опускается до DUCK.gain и
 * возвращается. Повторный запрос продлевает удержание, а не складывает приглушения.
 */
export class Duck {
  private start = -Infinity;
  private until = -Infinity;

  request(now: number, holdMs: number = DUCK.holdMs): void {
    if (now >= this.until + DUCK.releaseMs) this.start = now;
    else if (now > this.until) this.start = now - DUCK.attackMs * this.depth(now);
    this.until = Math.max(this.until, now + holdMs);
  }

  /** Насколько приглушено: 0 — нет, 1 — полностью до DUCK.gain. */
  depth(now: number): number {
    if (now < this.start) return 0;
    if (now <= this.until) return clamp01((now - this.start) / DUCK.attackMs);
    return clamp01(1 - (now - this.until) / DUCK.releaseMs);
  }

  /** Множитель громкости музыки. */
  gain(now: number): number {
    return 1 - (1 - DUCK.gain) * this.depth(now);
  }

  /** Когда музыка вернётся к полной громкости (−Infinity, если приглушения не было). */
  get end(): number {
    return this.until + DUCK.releaseMs;
  }

  /** Сколько мс до полного возврата. */
  remaining(now: number): number {
    return Math.max(0, this.end - now);
  }

  /** Кривая множителя от now до полного возврата (для `setValueCurveAtTime`). */
  curve(now: number, points: number): number[] {
    return sampleCurve((t) => this.gain(t), now, Math.max(now, this.end), points);
  }
}

/**
 * Линейный переход числа: громкость шины при сдвиге ползунка. Прерванный переход
 * начинается с текущего значения, скачка нет.
 */
export class Ramp {
  private v0: number;
  private v1: number;
  private t0 = 0;
  private dur = 0;

  constructor(value = 0) {
    this.v0 = this.v1 = value;
  }

  to(value: number, now: number, ms: number): void {
    this.v0 = this.value(now);
    this.v1 = value;
    this.t0 = now;
    this.dur = Math.max(0, ms);
  }

  /** Куда идём. */
  get target(): number {
    return this.v1;
  }

  value(now: number): number {
    if (this.dur <= 0) return this.v1;
    const p = clamp01((now - this.t0) / this.dur);
    return p >= 1 ? this.v1 : this.v0 + (this.v1 - this.v0) * p;
  }

  remaining(now: number): number {
    return this.dur <= 0 ? 0 : Math.max(0, this.t0 + this.dur - now);
  }

  curve(now: number, points: number): number[] {
    return sampleCurve((t) => this.value(t), now, now + this.remaining(now), points);
  }
}

/** Значения fn в points равных точках от from до to включительно (не меньше двух точек). */
export function sampleCurve(fn: (t: number) => number, from: number, to: number, points: number): number[] {
  const n = Math.max(2, Math.floor(points));
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(fn(from + ((to - from) * i) / (n - 1)));
  return out;
}

/**
 * Сколько точек брать на кривую длиной ms: одна на 8 мс, не меньше 2 и не больше 256.
 * Между точками Web Audio ведёт громкость прямой, так что синус равной мощности остаётся гладким.
 */
export function curvePoints(ms: number): number {
  if (!(ms > 0)) return 2;
  return Math.max(2, Math.min(256, Math.ceil(ms / 8) + 1));
}

/**
 * Состояние микса: настройки игрока и причины тишины. Отдаёт целевые усиления; как к ним
 * прийти (рампы, кривые) — забота движка, длительности в FADE.
 */
export class Mix {
  private settingsValue: SoundSettings;
  private readonly reasons = new Set<MuteReason>();

  constructor(settings: SoundSettings = defaultSoundSettings()) {
    this.settingsValue = sanitize(settings);
  }

  get settings(): Readonly<SoundSettings> {
    return this.settingsValue;
  }

  /** Поменять настройки. Возвращает true, если что-то изменилось. */
  configure(patch: Partial<SoundSettings>): boolean {
    const next = sanitize({ ...this.settingsValue, ...patch });
    const s = this.settingsValue;
    const changed = next.sound !== s.sound || next.music !== s.music || next.sfxVolume !== s.sfxVolume || next.musicVolume !== s.musicVolume;
    this.settingsValue = next;
    return changed;
  }

  /** Включить или снять причину тишины. Возвращает true, если общая тишина поменялась. */
  setMuted(reason: MuteReason, on: boolean): boolean {
    const was = this.silent;
    if (on) this.reasons.add(reason);
    else this.reasons.delete(reason);
    return was !== this.silent;
  }

  isMuted(reason: MuteReason): boolean {
    return this.reasons.has(reason);
  }

  /** Есть хоть одна причина тишины. */
  get silent(): boolean {
    return this.reasons.size > 0;
  }

  /** Причины по порядку MUTE_REASONS (для отладки и проверок). */
  muteReasons(): MuteReason[] {
    return MUTE_REASONS.filter((r) => this.reasons.has(r));
  }

  /** Общая громкость: 0 при любой причине тишины. */
  masterGain(): number {
    return this.silent ? 0 : 1;
  }

  /** Громкость шины по настройкам игрока (без причин тишины и приглушения). */
  busGain(bus: Bus): number {
    const s = this.settingsValue;
    if (bus === 'sfx') return s.sound ? BUS_LEVEL.sfx * sliderGain(s.sfxVolume) : 0;
    return s.music ? BUS_LEVEL.music * sliderGain(s.musicVolume) : 0;
  }

  /** Стоит ли вообще запускать звук шины: при тишине эффекты не копим, а пропускаем. */
  audible(bus: Bus): boolean {
    return !this.silent && this.busGain(bus) > 0;
  }
}

function sanitize(s: SoundSettings): SoundSettings {
  return { sound: s.sound === true, music: s.music === true, sfxVolume: clamp01(s.sfxVolume), musicVolume: clamp01(s.musicVolume) };
}
