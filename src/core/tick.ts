/**
 * Фиксированный шаг симуляции. Кадры приходят с разным dt, а экономика считается ровными шагами:
 * так результат не зависит от частоты кадров, и его легко проверять тестами.
 *
 * Длинный перерыв (вкладка была скрыта) сюда не попадает целиком: всё сверх maxFrame
 * возвращается как overflow и считается формулой дохода в отсутствие игрока (S2.6).
 */
export interface StepResult {
  /** Сколько шагов выполнено. */
  steps: number;
  /** Доля следующего шага 0..1 — для плавной интерполяции анимаций. */
  alpha: number;
  /** Секунды сверх maxFrame, которые нужно досчитать формулой отсутствия. */
  overflow: number;
}

export class FixedStep {
  readonly step: number;
  readonly maxFrame: number;
  private acc = 0;

  /**
   * @param step длина шага в секундах (по умолчанию 0,1 с — 10 тиков экономики в секунду)
   * @param maxFrame наибольший dt кадра, который досчитывается шагами (по умолчанию 5 с)
   */
  constructor(step = 0.1, maxFrame = 5) {
    if (!(step > 0) || !(maxFrame >= step)) throw new RangeError('FixedStep: неверные параметры');
    this.step = step;
    this.maxFrame = maxFrame;
  }

  advance(dtSeconds: number, onStep: (dt: number) => void): StepResult {
    const dt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? dtSeconds : 0;
    const used = Math.min(dt, this.maxFrame);
    this.acc += used;
    let steps = 0;
    // Допуск 1e-9: 0.1 + 0.2 не должно терять шаг из-за погрешности.
    while (this.acc + 1e-9 >= this.step) {
      this.acc -= this.step;
      onStep(this.step);
      steps++;
    }
    if (this.acc < 0) this.acc = 0;
    return { steps, alpha: this.acc / this.step, overflow: dt - used };
  }

  reset(): void {
    this.acc = 0;
  }
}
