/**
 * Стоп-кадр (S3.2): на 40–60 мс мир замирает, и удар ощущается весомым (чек-лист «сочности»:
 * удар по пелене). Модель хранит только время и отдаёт множитель скорости: 0 — стоп, 1 — норма,
 * между ними — замедление (рост яруса: «короткое замедление»).
 *
 * Защита от «залипания»: длительность ограничена, перекрывающиеся запросы не складываются
 * (берётся больший), а после стоп-кадра есть пауза, в которую новые запросы отбрасываются —
 * частые удары не превращают игру в слайд-шоу. Время в миллисекундах снаружи.
 */

export interface HitStopConfig {
  /** Самый длинный стоп-кадр, мс. */
  readonly maxMs: number;
  /** После окончания столько мс новые стоп-кадры не начинаются. */
  readonly cooldownMs: number;
}

export const HITSTOP_DEFAULTS: HitStopConfig = { maxMs: 120, cooldownMs: 90 };

/** Длительности по смыслу, мс. */
export const HITSTOP = { hit: 45, crit: 60, slowmo: 380 } as const;

export class HitStop {
  readonly cfg: HitStopConfig;
  private until = -Infinity;
  private scaleValue = 1;
  enabled = true;

  constructor(cfg: Partial<HitStopConfig> = {}) {
    this.cfg = { ...HITSTOP_DEFAULTS, ...cfg };
  }

  /**
   * Запросить стоп-кадр (scale = 0) или замедление (0 < scale < 1) на ms миллисекунд.
   * Возвращает true, если запрос принят.
   */
  request(ms: number, now: number, scale = 0): boolean {
    if (!this.enabled || ms <= 0) return false;
    const active = now < this.until;
    if (!active && now < this.until + this.cfg.cooldownMs) return false;
    const cap = scale > 0 ? this.cfg.maxMs * 4 : this.cfg.maxMs;
    const end = now + Math.min(ms, cap);
    if (active) {
      this.until = Math.max(this.until, end);
      this.scaleValue = Math.min(this.scaleValue, clamp01(scale));
    } else {
      this.until = end;
      this.scaleValue = clamp01(scale);
    }
    return true;
  }

  /** Множитель скорости мира в момент now. */
  scale(now: number): number {
    return now < this.until ? this.scaleValue : 1;
  }

  active(now: number): boolean {
    return now < this.until;
  }

  cancel(): void {
    this.until = -Infinity;
    this.scaleValue = 1;
  }
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
