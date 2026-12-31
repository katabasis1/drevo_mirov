/**
 * Стек экранов и окон (S3.1), по навыку game-ui-ux: «меню — стек, а не набор флагов».
 * Открыть окно — push, «назад» (Esc, кнопка закрытия, системная «назад») — pop.
 * Ввод получает только верхний слой; слой под ним при закрытии верхнего получает фокус обратно.
 *
 * Модель чистая: что рисовать и как блокировать ввод, решают компоненты по isActive().
 */

export interface Layer {
  readonly id: string;
  /** Окно перекрывает всё под собой: затемнение, ввод ниже не проходит. */
  readonly modal: boolean;
  /** «Назад» на этом слое. Вернёт false — слой не закрывается (например, идёт покупка). */
  readonly onBack?: () => boolean;
}

interface Entry {
  layer: Layer;
  /** Какой элемент был в фокусе, когда слой перекрыли: вернём его при закрытии верхнего. */
  focus: string | null;
}

export class ScreenStack {
  private entries: Entry[] = [];
  private listeners: ((top: string | null) => void)[] = [];

  /** Подписка на смену верхнего слоя. Возвращает отписку. */
  onChange(fn: (top: string | null) => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((f) => f !== fn);
    };
  }

  get size(): number {
    return this.entries.length;
  }

  get top(): string | null {
    return this.last()?.layer.id ?? null;
  }

  has(id: string): boolean {
    return this.entries.some((e) => e.layer.id === id);
  }

  /** Открыть слой поверх. Уже открытый с тем же id поднимается наверх, а не дублируется. */
  push(layer: Layer, focusBelow: string | null = null): void {
    const prev = this.last();
    if (prev) prev.focus = focusBelow;
    this.entries = this.entries.filter((e) => e.layer.id !== layer.id);
    this.entries.push({ layer, focus: null });
    this.emit();
  }

  /**
   * Закрыть слой (по умолчанию — верхний). Возвращает фокус, сохранённый у нового верхнего слоя,
   * или null. Закрыть слой из середины тоже можно — например, окно, которое закрылось само.
   */
  pop(id?: string): string | null {
    const i = id === undefined ? this.entries.length - 1 : this.entries.findIndex((e) => e.layer.id === id);
    if (i < 0) return null;
    const wasTop = i === this.entries.length - 1;
    this.entries.splice(i, 1);
    this.emit();
    if (!wasTop) return null;
    return this.last()?.focus ?? null;
  }

  /** «Назад»: спросить верхний слой и закрыть его. false — закрывать нечего или слой отказался. */
  back(): boolean {
    const top = this.last();
    if (!top) return false;
    if (top.layer.onBack && !top.layer.onBack()) return false;
    // onBack мог сам закрыть слой.
    if (this.last() === top) this.pop();
    return true;
  }

  /**
   * Получает ли слой ввод. Активны верхний слой и всё, что лежит над последним модальным
   * (немодальные плашки поверх окна тоже активны). Слой не из стека (основной экран)
   * активен, только если модальных окон нет.
   */
  isActive(id: string | null): boolean {
    let lastModal = -1;
    this.entries.forEach((e, i) => {
      if (e.layer.modal) lastModal = i;
    });
    if (id === null) return lastModal < 0;
    const i = this.entries.findIndex((e) => e.layer.id === id);
    if (i < 0) return lastModal < 0;
    return i >= lastModal;
  }

  /** Есть ли открытое модальное окно. */
  get blocked(): boolean {
    return this.entries.some((e) => e.layer.modal);
  }

  clear(): void {
    if (this.entries.length === 0) return;
    this.entries = [];
    this.emit();
  }

  private last(): Entry | undefined {
    return this.entries[this.entries.length - 1];
  }

  private emit(): void {
    const top = this.top;
    for (const fn of this.listeners) fn(top);
  }
}
