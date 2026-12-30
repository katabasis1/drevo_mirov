/**
 * Сессия сохранений: одно живое состояние игры, хранилище и автосохранение вместе.
 *
 * Состояние — один объект на всю игру: сцены держат ссылку на session.state. Поэтому импорт
 * и сброс не подменяют объект, а переписывают его поля (replaceState).
 */
import { createState, type GameState } from '../core/state.ts';
import { AutoSaver, type AutoSaveOptions, type SaveReason } from './autosave.ts';
import { SaveError } from './errors.ts';
import type { KeyValueStorage } from './storage.ts';
import { SaveStore, type LoadOutcome, type SaveOutcome } from './store.ts';

export interface SessionEvents {
  /** Каждая попытка записи — для отладки и значка в интерфейсе. */
  onSave?: (reason: SaveReason, result: SaveOutcome) => void;
}

export class SaveSession {
  readonly state: GameState;
  readonly store: SaveStore;
  readonly loaded: LoadOutcome;
  private readonly auto: AutoSaver;
  private readonly now: () => number;
  private readonly events: SessionEvents;
  private last: SaveOutcome | null = null;

  constructor(storage: KeyValueStorage, now: () => number, opts: AutoSaveOptions & SessionEvents = {}) {
    this.now = now;
    this.events = opts.onSave ? { onSave: opts.onSave } : {};
    this.store = new SaveStore(storage, now);
    this.loaded = this.store.load();
    this.state = this.loaded.state;
    this.auto = new AutoSaver((reason) => this.write(reason), now, opts);
  }

  /** Каждый кадр. */
  update(): void {
    this.auto.update();
  }

  flush(reason: SaveReason): boolean {
    return this.auto.flush(reason);
  }

  get lastResult(): SaveOutcome | null {
    return this.last;
  }

  get autosaver(): AutoSaver {
    return this.auto;
  }

  exportString(): string {
    return this.store.exportString(this.state);
  }

  /** Заменить прогресс строкой экспорта и сразу записать. Бросает SaveError, ничего не меняя. */
  importString(s: string): LoadOutcome['issues'] {
    const l = this.store.parseImport(s);
    replaceState(this.state, l.state);
    if (!this.auto.flush('import')) throw new SaveError('format', 'импорт прочитан, но не записан: ' + this.describeLast());
    return l.issues;
  }

  /** Начать заново: стереть записи (и блокировку новой версии) и записать чистое состояние. */
  reset(): void {
    this.store.clear();
    replaceState(this.state, createState(this.now()));
    this.auto.flush('reset');
  }

  private write(reason: SaveReason): boolean {
    const r = this.store.save(this.state);
    this.last = r;
    this.events.onSave?.(reason, r);
    return r.ok;
  }

  private describeLast(): string {
    const r = this.last;
    return r === null ? 'нет записи' : r.ok ? 'ok' : `${r.reason}: ${r.message}`;
  }
}

/** Переписать поля target полями source (ссылка на target остаётся прежней). */
export function replaceState(target: GameState, source: GameState): void {
  Object.assign(target, source);
}
