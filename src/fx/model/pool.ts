/**
 * Пул объектов (S3.2): всплывающие числа, летящие монеты и вспышки не создаются заново на каждое
 * касание, а берутся из пула. При частых касаниях пул не растёт без предела: когда свободных
 * нет и достигнут предел, переиспользуется самый старый занятый объект — старое число
 * исчезает чуть раньше, зато кадр не проседает и память не течёт.
 */

export class Pool<T> {
  private free: T[] = [];
  /** Занятые в порядке выдачи: первый — самый старый. */
  private used: T[] = [];
  private created = 0;

  private readonly make: () => T;
  private readonly reset: (item: T) => void;
  readonly limit: number;

  constructor(make: () => T, limit: number, reset: (item: T) => void = () => {}) {
    this.make = make;
    this.limit = limit;
    this.reset = reset;
    if (limit < 1) throw new Error('Pool: предел должен быть ≥ 1');
  }

  /** Взять объект: свободный, новый (если предел не достигнут) или самый старый занятый. */
  acquire(): T {
    let item = this.free.pop();
    if (item === undefined) {
      if (this.created < this.limit) {
        item = this.make();
        this.created++;
      } else {
        item = this.used.shift()!;
        this.reset(item);
      }
    }
    this.used.push(item);
    return item;
  }

  /** Вернуть объект. Повторный возврат ничего не делает. */
  release(item: T): void {
    const i = this.used.indexOf(item);
    if (i < 0) return;
    this.used.splice(i, 1);
    this.reset(item);
    this.free.push(item);
  }

  /** Был ли объект отнят у прежнего владельца (тот должен прекратить с ним работу). */
  isUsed(item: T): boolean {
    return this.used.includes(item);
  }

  get active(): number {
    return this.used.length;
  }

  get size(): number {
    return this.created;
  }

  forEachActive(fn: (item: T) => void): void {
    for (const item of this.used.slice()) fn(item);
  }
}
