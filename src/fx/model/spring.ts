/**
 * Пружина (S3.2): значение тянется к цели с затуханием и лёгким перелётом — «упругое»
 * касание, подпрыгивание иконки, отскок окна. Чистая модель без Phaser.
 *
 * Шаг — полунеявный метод Эйлера с подшагами не длиннее 1/120 с: результат почти не зависит
 * от частоты кадров (30 и 144 Гц выглядят одинаково), а большой скачок времени (вкладка
 * была в фоне) не раскачивает пружину.
 */

export interface SpringConfig {
  /** Жёсткость: чем больше, тем быстрее возврат. */
  readonly stiffness: number;
  /** Затухание: 2·√stiffness — без перелёта, меньше — с отскоком. */
  readonly damping: number;
  /** Порог покоя: отклонение и скорость меньше него — пружина остановлена. */
  readonly rest: number;
}

/** Готовые характеры пружины. */
export const SPRING = {
  /** Касание по цели: быстрый короткий отскок. */
  tap: { stiffness: 900, damping: 22, rest: 0.0005 },
  /** Подпрыгивание иконки или счётчика при покупке. */
  pop: { stiffness: 520, damping: 16, rest: 0.0005 },
  /** Мягкое появление окна или карточки. */
  soft: { stiffness: 260, damping: 20, rest: 0.0005 },
} as const satisfies Record<string, SpringConfig>;

const MAX_STEP = 1 / 120;
/** Больше этого за кадр не считаем: после долгой паузы пружина просто успокаивается. */
const MAX_DT = 0.25;

export class Spring {
  readonly cfg: SpringConfig;
  value: number;
  velocity = 0;
  target: number;

  constructor(value: number, cfg: SpringConfig = SPRING.pop) {
    this.cfg = cfg;
    this.value = value;
    this.target = value;
  }

  /**
   * Толчок: добавить скорость (единиц в секунду). limit — предел скорости по модулю:
   * 30 касаний за кадр не должны подбрасывать иконку за край экрана.
   */
  kick(velocity: number, limit = Infinity): this {
    this.velocity = clamp(this.velocity + velocity, limit);
    return this;
  }

  /**
   * Сдвинуть значение мгновенно (например, сжать до 0,9 и отпустить к 1). limit — предел
   * отклонения от цели по модулю: частые толчки складываются, но не дальше него.
   */
  displace(delta: number, limit = Infinity): this {
    this.value = this.target + clamp(this.value - this.target + delta, limit);
    return this;
  }

  get settled(): boolean {
    return Math.abs(this.value - this.target) < this.cfg.rest && Math.abs(this.velocity) < this.cfg.rest * 10;
  }

  /** Продвинуть на dt секунд. Возвращает текущее значение. */
  step(dt: number): number {
    let left = Math.min(Math.max(dt, 0), MAX_DT);
    const { stiffness: k, damping: c } = this.cfg;
    while (left > 1e-9) {
      const h = Math.min(MAX_STEP, left);
      const a = -k * (this.value - this.target) - c * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
      left -= h;
    }
    if (this.settled) {
      this.value = this.target;
      this.velocity = 0;
    }
    return this.value;
  }
}

function clamp(v: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, v));
}
