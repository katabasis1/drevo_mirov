/**
 * Инерционная прокрутка по одной оси (S3.1). Чистая модель без Phaser и DOM: время и координаты
 * пальца приходят снаружи, поэтому поведение проверяется тестами в Node.
 *
 * Как ведёт себя список:
 * - пока палец тянет — содержимое идёт за пальцем, за краем — с сопротивлением «резинки»;
 * - отпустили — летит по инерции с экспоненциальным затуханием;
 * - вылетели за край — пружина возвращает к краю, без дёрганий и без бесконечных колебаний;
 * - колесо мыши и scrollTo — плавный доезд пружиной к цели внутри границ.
 *
 * Все величины — в логических единицах (короткая сторона экрана = 720) и секундах.
 */

export interface ScrollConfig {
  /** Затухание инерции, 1/с: скорость умножается на exp(−decay·dt). Путь по инерции = v / decay. */
  readonly decay: number;
  /** Скорость, ниже которой инерция останавливается, ед/с. */
  readonly minVelocity: number;
  /** Предел скорости броска, ед/с. */
  readonly maxVelocity: number;
  /** Окно оценки скорости пальца, мс. */
  readonly sampleMs: number;
  /** Если палец стоял дольше — бросок без инерции, мс. */
  readonly stillMs: number;
  /** Жёсткость «резинки» за краем: 0,55 — как в iOS. */
  readonly rubber: number;
  /** Угловая частота пружины возврата к краю, рад/с (критическое затухание). */
  readonly springOmega: number;
  /** То же для доезда по колесу и scrollTo. */
  readonly seekOmega: number;
  /** Насколько далеко за край может унести бросок — доля высоты окна. */
  readonly maxOverscroll: number;
}

export const SCROLL_DEFAULTS: ScrollConfig = {
  decay: 3.2,
  minVelocity: 12,
  maxVelocity: 7000,
  sampleMs: 100,
  stillMs: 80,
  rubber: 0.55,
  springOmega: 16,
  seekOmega: 20,
  maxOverscroll: 0.25,
};

export type ScrollPhase = 'idle' | 'drag' | 'fling' | 'spring';

interface Sample {
  t: number;
  at: number;
}

/** Смещение «резинки»: x единиц пальца за краем дают меньше d·(1 − 1/(c·x/d + 1)) на экране. */
export function rubberBand(x: number, d: number, c: number): number {
  if (x <= 0 || d <= 0) return 0;
  return (1 - 1 / ((x * c) / d + 1)) * d;
}

/** Обратная функция: сколько пальца нужно, чтобы край ушёл на y. */
export function rubberBandInverse(y: number, d: number, c: number): number {
  if (y <= 0 || d <= 0) return 0;
  const yy = Math.min(y, d * 0.999);
  return (yy * d) / (c * (d - yy));
}

export class ScrollModel {
  readonly cfg: ScrollConfig;
  private viewport = 0;
  private content = 0;
  private p = 0;
  private v = 0;
  private ph: ScrollPhase = 'idle';
  private target = 0;
  private omega = 0;
  // Перетаскивание: позиция «без резинки» в момент касания и точка пальца.
  private dragRaw = 0;
  private dragAt = 0;
  private samples: Sample[] = [];

  constructor(cfg: Partial<ScrollConfig> = {}) {
    this.cfg = { ...SCROLL_DEFAULTS, ...cfg };
  }

  /** Текущая позиция: 0 — начало, max — конец. За краем бывает меньше 0 и больше max. */
  get pos(): number {
    return this.p;
  }
  get velocity(): number {
    return this.v;
  }
  get phase(): ScrollPhase {
    return this.ph;
  }
  get max(): number {
    return Math.max(0, this.content - this.viewport);
  }
  /** Есть что прокручивать. */
  get scrollable(): boolean {
    return this.max > 0.5;
  }
  /** Движется сам (инерция или пружина) — значит, нужен следующий step(). */
  get moving(): boolean {
    return this.ph === 'fling' || this.ph === 'spring';
  }

  /** Размер окна и содержимого. Позиция остаётся в границах (если не тянут пальцем). */
  setSize(viewport: number, content: number): void {
    this.viewport = Math.max(0, viewport);
    this.content = Math.max(0, content);
    if (this.ph === 'idle') this.p = clamp(this.p, 0, this.max);
    else if (this.ph === 'spring') this.target = clamp(this.target, 0, this.max);
  }

  /** Палец коснулся: останавливает инерцию — список «ловится» пальцем. */
  beginDrag(at: number, t: number): void {
    this.dragRaw = this.toRaw(this.p);
    this.dragAt = at;
    this.v = 0;
    this.ph = 'drag';
    this.samples = [{ t, at }];
  }

  drag(at: number, t: number): void {
    if (this.ph !== 'drag') return;
    const raw = this.dragRaw + (this.dragAt - at);
    this.p = this.fromRaw(raw);
    this.samples.push({ t, at });
    const from = t - this.cfg.sampleMs;
    while (this.samples.length > 2 && this.samples[0]!.t < from) this.samples.shift();
  }

  /** Палец отпущен: инерция, возврат к краю или остановка. */
  endDrag(t: number): void {
    if (this.ph !== 'drag') return;
    this.v = this.releaseVelocity(t);
    this.samples = [];
    if (this.p < 0 || this.p > this.max) this.startSpring(this.edgeFor(this.p), this.cfg.springOmega);
    else if (Math.abs(this.v) >= this.cfg.minVelocity && this.scrollable) this.ph = 'fling';
    else {
      this.v = 0;
      this.ph = 'idle';
    }
  }

  /** Отмена касания (например, палец ушёл в другой элемент): как отпускание без броска. */
  cancelDrag(): void {
    if (this.ph !== 'drag') return;
    this.samples = [];
    this.v = 0;
    if (this.p < 0 || this.p > this.max) this.startSpring(this.edgeFor(this.p), this.cfg.springOmega);
    else this.ph = 'idle';
  }

  /** Колесо мыши или тачпад: сдвиг на delta единиц с плавным доездом. */
  wheel(delta: number): void {
    if (this.ph === 'drag' || !this.scrollable) return;
    const base = this.ph === 'spring' ? this.target : this.p;
    this.startSpring(clamp(base + delta, 0, this.max), this.cfg.seekOmega);
  }

  /** Прокрутить к позиции. animate=false — сразу. */
  scrollTo(pos: number, animate = true): void {
    const to = clamp(pos, 0, this.max);
    if (!animate) {
      this.p = to;
      this.v = 0;
      this.ph = 'idle';
      return;
    }
    this.startSpring(to, this.cfg.seekOmega);
  }

  /** Прокрутить минимально, чтобы отрезок [start, end] был виден целиком (с отступом). */
  ensureVisible(start: number, end: number, margin = 0, animate = true): void {
    const base = this.ph === 'spring' ? this.target : this.p;
    let to = base;
    if (start - margin < base) to = start - margin;
    else if (end + margin > base + this.viewport) to = end + margin - this.viewport;
    if (to !== base) this.scrollTo(to, animate);
  }

  /** Шаг времени в секундах. Длинные кадры дробятся, чтобы пружина не «взрывалась». */
  step(dt: number): void {
    if (!this.moving || dt <= 0) return;
    let left = Math.min(dt, 0.25);
    while (left > 0) {
      const h = Math.min(left, 1 / 120);
      left -= h;
      if (this.ph === 'fling') this.stepFling(h);
      else if (this.ph === 'spring') this.stepSpring(h);
      else break;
    }
  }

  /** Полоса прокрутки: доля видимого и положение ползунка 0..1. */
  thumb(): { size: number; offset: number } {
    if (!this.scrollable || this.content <= 0) return { size: 1, offset: 0 };
    const over = this.p < 0 ? -this.p : this.p > this.max ? this.p - this.max : 0;
    const size = clamp((this.viewport - over) / this.content, 0.05, 1);
    return { size, offset: clamp(this.p / this.max, 0, 1) };
  }

  private stepFling(h: number): void {
    this.p += this.v * h;
    this.v *= Math.exp(-this.cfg.decay * h);
    if (this.p < 0 || this.p > this.max) {
      // Вылетели за край: пружина с текущей скоростью, но не дальше maxOverscroll.
      this.startSpring(this.edgeFor(this.p), this.cfg.springOmega);
      return;
    }
    if (Math.abs(this.v) < this.cfg.minVelocity) {
      this.v = 0;
      this.ph = 'idle';
    }
  }

  private stepSpring(h: number): void {
    const w = this.omega;
    const a = -w * w * (this.p - this.target) - 2 * w * this.v;
    this.v += a * h;
    this.p += this.v * h;
    const lim = this.viewport * this.cfg.maxOverscroll;
    if (this.p < -lim) {
      this.p = -lim;
      this.v = Math.max(0, this.v);
    } else if (this.p > this.max + lim) {
      this.p = this.max + lim;
      this.v = Math.min(0, this.v);
    }
    if (Math.abs(this.p - this.target) < 0.25 && Math.abs(this.v) < 4) {
      this.p = this.target;
      this.v = 0;
      this.ph = 'idle';
    }
  }

  /** Пружина к цели. Текущая скорость сохраняется: бросок за край плавно переходит в возврат. */
  private startSpring(target: number, omega: number): void {
    this.target = target;
    this.omega = omega;
    this.ph = 'spring';
  }

  private edgeFor(p: number): number {
    return p < 0 ? 0 : p > this.max ? this.max : p;
  }

  private releaseVelocity(t: number): number {
    const s = this.samples;
    if (s.length < 2) return 0;
    const last = s[s.length - 1]!;
    if (t - last.t > this.cfg.stillMs) return 0;
    const first = s.find((x) => x.t >= last.t - this.cfg.sampleMs) ?? s[0]!;
    const dt = (last.t - first.t) / 1000;
    if (dt <= 0) return 0;
    const v = -(last.at - first.at) / dt;
    return clamp(v, -this.cfg.maxVelocity, this.cfg.maxVelocity);
  }

  private toRaw(p: number): number {
    const d = this.viewport;
    if (p < 0) return -rubberBandInverse(-p, d, this.cfg.rubber);
    if (p > this.max) return this.max + rubberBandInverse(p - this.max, d, this.cfg.rubber);
    return p;
  }

  private fromRaw(raw: number): number {
    const d = this.viewport;
    if (raw < 0) return -rubberBand(-raw, d, this.cfg.rubber);
    if (raw > this.max) return this.max + rubberBand(raw - this.max, d, this.cfg.rubber);
    return raw;
  }
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}
