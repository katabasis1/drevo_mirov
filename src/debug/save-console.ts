/**
 * Экспорт и импорт сохранения из консоли браузера — только в разработке (__DEV__).
 * Кнопки появятся в отладочной панели на S2.8, она будет звать эти же функции.
 *
 *   drevoSave.info()          — откуда загружено, когда записано, ошибки чтения
 *   drevoSave.export()        — строка DREVO1.… (и копия в буфер обмена, если можно)
 *   drevoSave.import('DREVO1.…')
 *   drevoSave.save()          — записать сейчас
 *   drevoSave.reset()         — начать заново
 *   drevoSave.raw()           — сохранение как JSON-объект
 */
import { toSaveData } from '../save/schema.ts';
import type { SaveSession } from '../save/session.ts';

export interface SaveConsole {
  info(): Record<string, unknown>;
  export(): string;
  import(code: string): string[];
  save(): boolean;
  reset(): void;
  raw(): unknown;
}

export function installSaveConsole(session: SaveSession, persistent: boolean): SaveConsole {
  const api: SaveConsole = {
    info: () => ({
      source: session.loaded.source,
      fromVersion: session.loaded.fromVersion,
      savedAt: session.loaded.savedAt === null ? null : new Date(session.loaded.savedAt).toISOString(),
      issues: session.loaded.issues,
      errors: session.loaded.errors,
      blocked: session.store.blocked,
      persistent,
      lastSavedAt: session.autosaver.lastSavedAt,
      lastResult: session.lastResult,
    }),
    export: () => {
      const code = session.exportString();
      void navigator.clipboard?.writeText(code).catch(() => {});
      return code;
    },
    import: (code) => session.importString(code),
    save: () => session.flush('manual'),
    reset: () => session.reset(),
    raw: () => toSaveData(session.state),
  };
  (window as unknown as { drevoSave: SaveConsole }).drevoSave = api;
  return api;
}
