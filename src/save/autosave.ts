/**
 * Когда сохраняться. Без таймеров и браузера: время берётся из now(), а вызывает update()
 * игровой цикл (каждый кадр) и flush() — обработчики сворачивания и закрытия вкладки.
 */
export type SaveReason = 'interval' | 'hidden' | 'pagehide' | 'pause' | 'manual' | 'import' | 'reset';

export interface AutoSaveOptions {
  /** Период автосохранения, мс. По плану — 10 с. */
  intervalMs?: number;
  /**
   * Пропускать flush(), если с прошлого flush() прошло меньше, мс. При закрытии вкладки
   * браузер шлёт подряд visibilitychange и pagehide — второй раз писать незачем.
   * Запись по периоду flush() не глушит: после неё игрок мог успеть что-то купить.
   */
  minGapMs?: number;
}

export const AUTOSAVE_INTERVAL_MS = 10_000;

export class AutoSaver {
  private readonly save: (reason: SaveReason) => boolean;
  private readonly now: () => number;
  private readonly intervalMs: number;
  private readonly minGapMs: number;
  /** Время последней попытки записи (удачной или нет): от него отсчитывается следующий период. */
  private lastAttempt: number;
  private lastOk: number | null = null;
  /** Время последней удачной записи через flush(): повтор сразу за ним пропускаем. */
  private lastFlush: number | null = null;
  private enabled = true;
  private failures = 0;

  constructor(save: (reason: SaveReason) => boolean, now: () => number, opts: AutoSaveOptions = {}) {
    this.save = save;
    this.now = now;
    this.intervalMs = opts.intervalMs ?? AUTOSAVE_INTERVAL_MS;
    this.minGapMs = opts.minGapMs ?? 1_000;
    if (!(this.intervalMs > 0) || !(this.minGapMs >= 0)) throw new RangeError('AutoSaver: неверные параметры');
    this.lastAttempt = now();
  }

  /** Вызывать каждый кадр. Пишет не чаще раза в intervalMs; при неудаче следующая попытка — через период. */
  update(): boolean {
    const t = this.now();
    // Часы ушли назад (перевели время) — отсчитываем период заново, а не ждём до старой отметки.
    if (t < this.lastAttempt) this.lastAttempt = t;
    if (t - this.lastAttempt < this.intervalMs) return false;
    return this.run('interval', t);
  }

  /** Записать сразу: свернули, закрывают вкладку, игрок нажал «Сохранить». */
  flush(reason: SaveReason): boolean {
    const t = this.now();
    const urgent = reason === 'manual' || reason === 'import' || reason === 'reset';
    const lf = this.lastFlush;
    if (!urgent && lf !== null && t >= lf && t - lf < this.minGapMs) return false;
    const ok = this.run(reason, t);
    if (ok) this.lastFlush = t;
    return ok;
  }

  /** Больше не писать (например, перед перезагрузкой страницы после сброса). */
  disable(): void {
    this.enabled = false;
  }

  enable(): void {
    this.enabled = true;
    this.lastAttempt = this.now();
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** Время последней удачной записи или null. */
  get lastSavedAt(): number | null {
    return this.lastOk;
  }

  /** Сколько записей подряд не удалось. Для значка «не сохраняется» в интерфейсе. */
  get failureCount(): number {
    return this.failures;
  }

  private run(reason: SaveReason, t: number): boolean {
    if (!this.enabled) return false;
    this.lastAttempt = t;
    const ok = this.save(reason);
    if (ok) {
      this.lastOk = t;
      this.failures = 0;
    } else this.failures += 1;
    return ok;
  }
}
