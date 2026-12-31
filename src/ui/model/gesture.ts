/**
 * Распознавание жеста одного пальца (S3.1): касание, перетаскивание, долгое нажатие.
 * Чистая модель: время и координаты приходят снаружи, таймеров нет — долгое нажатие
 * определяет update(t), который компонент зовёт каждый кадр.
 *
 * Правила:
 * - палец ушёл дальше slop — это перетаскивание: касания и долгого нажатия уже не будет
 *   (кнопка в списке не срабатывает, когда список прокручивают);
 * - палец держат на месте longPressMs — долгое нажатие (карточка-подсказка); отпускание
 *   после него касанием не считается;
 * - axis = 'y' — перетаскивание засчитывается только по вертикали (список), горизонтальный
 *   сдвиг до slop не отменяет касание.
 */

export interface GestureConfig {
  /** Порог сдвига, после которого касание становится перетаскиванием, логические единицы. */
  readonly slop: number;
  /** Сколько держать палец для долгого нажатия, мс. */
  readonly longPressMs: number;
  readonly axis: 'x' | 'y' | 'both';
}

export const GESTURE_DEFAULTS: GestureConfig = { slop: 14, longPressMs: 450, axis: 'both' };

export type GesturePhase = 'idle' | 'pressed' | 'dragging' | 'held';

export type GestureEvent = 'none' | 'drag-start' | 'drag' | 'long-press' | 'tap' | 'drag-end' | 'hold-end' | 'cancel';

/** Событие старше минуты — значит, часы другие (эпоха), а не задержка. */
export const EVENT_CLOCK_SLACK_MS = 60_000;

/**
 * Время жеста берём из самого события касания (`event.timeStamp`), а не из кадра.
 * Время кадра запаздывает на целый кадр: на слабом телефоне (и в Computer) кадр бывает
 * 400–700 мс, и быстрое касание 120 мс выглядело как долгое нажатие и пропадало.
 * `timeStamp` и время кадра (requestAnimationFrame) идут от одного начала, performance.timeOrigin.
 * Старые браузеры отдают `timeStamp` в эпохе Unix или 0 — тогда берём `now` (performance.now()).
 */
export function pickEventTime(stamp: number | undefined, now: number): number {
  return typeof stamp === 'number' && Number.isFinite(stamp) && stamp > 0 && Math.abs(stamp - now) <= EVENT_CLOCK_SLACK_MS ? stamp : now;
}

export class GestureTracker {
  readonly cfg: GestureConfig;
  private ph: GesturePhase = 'idle';
  private x0 = 0;
  private y0 = 0;
  private t0 = 0;

  constructor(cfg: Partial<GestureConfig> = {}) {
    this.cfg = { ...GESTURE_DEFAULTS, ...cfg };
  }

  get phase(): GesturePhase {
    return this.ph;
  }
  /** Палец на элементе и жест ещё может стать касанием. */
  get pressed(): boolean {
    return this.ph === 'pressed';
  }
  /** Сколько держат палец, мс (0, если не держат). */
  heldFor(t: number): number {
    return this.ph === 'idle' ? 0 : Math.max(0, t - this.t0);
  }

  down(x: number, y: number, t: number): GestureEvent {
    this.ph = 'pressed';
    this.x0 = x;
    this.y0 = y;
    this.t0 = t;
    return 'none';
  }

  move(x: number, y: number, t: number): GestureEvent {
    if (this.ph === 'pressed') {
      const ev = this.update(t);
      if (ev === 'long-press') return ev;
      if (this.beyondSlop(x, y)) {
        this.ph = 'dragging';
        return 'drag-start';
      }
      return 'none';
    }
    if (this.ph === 'dragging') return 'drag';
    return 'none';
  }

  /** Зовётся каждый кадр, пока палец на элементе: отсюда приходит долгое нажатие. */
  update(t: number): GestureEvent {
    if (this.ph === 'pressed' && t - this.t0 >= this.cfg.longPressMs) {
      this.ph = 'held';
      return 'long-press';
    }
    return 'none';
  }

  up(x: number, y: number, t: number): GestureEvent {
    const ph = this.ph;
    this.ph = 'idle';
    switch (ph) {
      case 'pressed':
        // Долгое нажатие могли не успеть заметить в update(): проверяем по времени отпускания.
        if (t - this.t0 >= this.cfg.longPressMs) return 'hold-end';
        return this.beyondSlop(x, y) ? 'drag-end' : 'tap';
      case 'dragging':
        return 'drag-end';
      case 'held':
        return 'hold-end';
      default:
        return 'none';
    }
  }

  /** Палец ушёл с элемента или ввод перехватили (окно открылось поверх). */
  cancel(): GestureEvent {
    const was = this.ph;
    this.ph = 'idle';
    return was === 'idle' ? 'none' : 'cancel';
  }

  private beyondSlop(x: number, y: number): boolean {
    const dx = Math.abs(x - this.x0);
    const dy = Math.abs(y - this.y0);
    const s = this.cfg.slop;
    if (this.cfg.axis === 'y') return dy > s;
    if (this.cfg.axis === 'x') return dx > s;
    return dx * dx + dy * dy > s * s;
  }
}
