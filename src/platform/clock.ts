/**
 * Часы игры, мс. Источник задаёт платформа: на Яндексе — ysdk.serverTime() (его не накрутить
 * часами устройства), в заглушке и до инициализации — часы устройства.
 *
 * Защита от сбоев источника: нечисловое, отрицательное или неправдоподобное значение заменяется
 * часами устройства с последним известным сдвигом, а мелкие откаты назад (до 2 с, пересинхронизация
 * сервера) сглаживаются — время не дёргается назад. Крупный откат пропускается как есть: его
 * ловят loop.ts и offline.ts (stats['clock.max']), иначе время «замёрзло» бы до момента, когда
 * источник догонит прежнюю отметку. Без браузера: проверяется тестами.
 */
export type TimeSource = () => number;

/** 2020-01-01 и 2200-01-01: всё вне — сбой источника. */
const MIN_TS = 1_577_836_800_000;
const MAX_TS = 7_258_118_400_000;
/** Откат назад не больше этого сглаживается. */
const JITTER_MS = 2000;

export interface ClockState {
  /** Сервер − устройство по последнему верному ответу источника. */
  offsetMs: number;
  /** Сколько раз источник дал негодное значение. */
  failures: number;
}

export class GameClock {
  private source: TimeSource | null = null;
  private readonly device: TimeSource;
  private last = 0;
  private offset = 0;
  private failures = 0;

  constructor(device: TimeSource = () => Date.now()) {
    this.device = device;
  }

  /** null — снова часы устройства. */
  setSource(source: TimeSource | null): void {
    this.source = source;
    this.last = 0;
    if (source) this.read();
  }

  get hasSource(): boolean {
    return this.source !== null;
  }

  now(): number {
    let t = this.read();
    if (t < this.last && this.last - t <= JITTER_MS) t = this.last;
    this.last = t;
    return t;
  }

  state(): ClockState {
    return { offsetMs: this.offset, failures: this.failures };
  }

  private read(): number {
    const dev = this.device();
    if (!this.source) return dev + this.offset;
    let t: number;
    try {
      t = this.source();
    } catch {
      t = Number.NaN;
    }
    if (typeof t === 'number' && Number.isFinite(t) && t >= MIN_TS && t <= MAX_TS) {
      this.offset = t - dev;
      return t;
    }
    this.failures++;
    return dev + this.offset;
  }
}

/** Часы игры. Платформа подключает источник в createPlatform(). */
export const clock = new GameClock();

export function now(): number {
  return clock.now();
}
