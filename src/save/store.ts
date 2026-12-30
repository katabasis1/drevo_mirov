/**
 * Локальные сохранения: основная запись, запасная копия и карантин для испорченной записи.
 *
 *   main    — последнее сохранение;
 *   backup  — предыдущее (до последней записи main). Берётся, если main испорчен;
 *   broken  — испорченная запись main как была, для разбора. Не читается игрой.
 *
 * Сохранение из более новой версии игры (код 'future') не перезаписывается никогда: store
 * переходит в режим blocked и отказывается писать, пока игрок не обновит игру.
 *
 * Облачные сохранения Яндекса (S8.1) встанут рядом и будут сравнивать savedAt.
 */
import { createState, type GameState } from '../core/state.ts';
import { decodeSave, encodeSave, exportString, importString, type LoadedSave } from './codec.ts';
import { isSaveError, type SaveErrorCode } from './errors.ts';
import type { KeyValueStorage } from './storage.ts';

export const SAVE_KEYS = {
  main: 'drevo-mirov.save',
  backup: 'drevo-mirov.save.bak',
  broken: 'drevo-mirov.save.broken',
} as const;

export type LoadSource = 'main' | 'backup' | 'new';

export interface SlotError {
  slot: 'main' | 'backup';
  code: SaveErrorCode | 'storage';
  message: string;
}

export interface LoadOutcome {
  state: GameState;
  source: LoadSource;
  /** Когда записано выбранное сохранение; null для новой игры. */
  savedAt: number | null;
  fromVersion: number | null;
  issues: string[];
  /** Ошибки по записям, которые не удалось прочитать. */
  errors: SlotError[];
  /** В хранилище сохранение из новой версии игры: писать нельзя. */
  blocked: boolean;
}

export type SaveOutcome = { ok: true; bytes: number } | { ok: false; reason: 'blocked' | 'storage'; message: string };

export class SaveStore {
  private readonly storage: KeyValueStorage;
  private readonly now: () => number;
  private blockedFlag = false;
  /** main испорчен: при следующей записи его нельзя переносить в запасную копию. */
  private mainBad = false;

  constructor(storage: KeyValueStorage, now: () => number) {
    this.storage = storage;
    this.now = now;
  }

  get blocked(): boolean {
    return this.blockedFlag;
  }

  load(): LoadOutcome {
    const errors: SlotError[] = [];
    const main = this.read('main', errors);
    if (main.loaded) return outcome(main.loaded, 'main', errors, false);

    const blocked = errors.some((e) => e.slot === 'main' && e.code === 'future');
    if (main.text !== null && !blocked) {
      this.quarantine(main.text);
      this.mainBad = true;
    }

    const backup = this.read('backup', errors);
    if (blocked) this.blockedFlag = true;
    if (backup.loaded) return outcome(backup.loaded, 'backup', errors, this.blockedFlag);
    if (errors.some((e) => e.code === 'future')) this.blockedFlag = true;

    return {
      state: createState(this.now()),
      source: 'new',
      savedAt: null,
      fromVersion: null,
      issues: [],
      errors,
      blocked: this.blockedFlag,
    };
  }

  /** Записать состояние. Прежний main становится запасной копией. */
  save(state: GameState): SaveOutcome {
    if (this.blockedFlag) {
      return { ok: false, reason: 'blocked', message: 'в хранилище сохранение из новой версии игры' };
    }
    const text = encodeSave(state, this.now());
    try {
      const prev = this.storage.getItem(SAVE_KEYS.main);
      if (prev !== null && prev !== text && !this.mainBad) this.storage.setItem(SAVE_KEYS.backup, prev);
      this.storage.setItem(SAVE_KEYS.main, text);
      this.mainBad = false;
      return { ok: true, bytes: text.length };
    } catch (e) {
      return { ok: false, reason: 'storage', message: e instanceof Error ? e.message : String(e) };
    }
  }

  exportString(state: GameState): string {
    return exportString(state, this.now());
  }

  /** Проверить строку экспорта. Состояние не записывается: это решает вызывающий (save). Бросает SaveError. */
  parseImport(s: string): LoadedSave {
    return importString(s);
  }

  /** Стереть все записи и снять блокировку. Только для отладки и сброса прогресса по просьбе игрока. */
  clear(): void {
    for (const key of Object.values(SAVE_KEYS)) {
      try {
        this.storage.removeItem(key);
      } catch {
        // Хранилище недоступно — стирать нечего.
      }
    }
    this.blockedFlag = false;
    this.mainBad = false;
  }

  private read(slot: 'main' | 'backup', errors: SlotError[]): { text: string | null; loaded: LoadedSave | null } {
    let text: string | null;
    try {
      text = this.storage.getItem(SAVE_KEYS[slot]);
    } catch (e) {
      errors.push({ slot, code: 'storage', message: e instanceof Error ? e.message : String(e) });
      return { text: null, loaded: null };
    }
    if (text === null) return { text, loaded: null };
    try {
      return { text, loaded: decodeSave(text) };
    } catch (e) {
      if (!isSaveError(e)) throw e;
      errors.push({ slot, code: e.code, message: e.message });
      return { text, loaded: null };
    }
  }

  private quarantine(text: string): void {
    try {
      this.storage.setItem(SAVE_KEYS.broken, text);
    } catch {
      // Нет места — карантин не важнее игры.
    }
  }
}

function outcome(l: LoadedSave, source: LoadSource, errors: SlotError[], blocked: boolean): LoadOutcome {
  return { state: l.state, source, savedAt: l.savedAt, fromVersion: l.fromVersion, issues: l.issues, errors, blocked };
}
