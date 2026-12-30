/**
 * Миграции сохранений: цепочка шагов n → n+1 над «сырым» JSON.
 *
 * Как добавить версию:
 *   1. Поднять SAVE_VERSION в src/core/version.ts.
 *   2. Добавить сюда шаг MIGRATIONS[старая] = (raw) => {...} — он получает JSON старой версии
 *      и возвращает JSON новой (поле version проставляет migrate(), не шаг).
 *   3. Обновить SaveData и fromSaveData в schema.ts.
 *   4. Добавить в tests/fixtures/saves.ts образец сохранения новой версии. Старые образцы не трогать:
 *      тест прогоняет каждый через все миграции.
 *
 * Шаг не должен бросать на испорченных полях: пусть оставит их как есть, их исправит fromSaveData.
 */
import { SAVE_VERSION } from '../core/version.ts';
import { SaveError } from './errors.ts';
import { isRecord } from './schema.ts';

export type RawSave = Record<string, unknown>;
export type Migration = (raw: RawSave) => RawSave;

/** Ключ — версия, С которой мигрируем. Пока версия одна, шагов нет. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

export interface MigrateResult {
  data: RawSave;
  /** Исходная версия. */
  from: number;
  /** Сколько шагов применено. */
  steps: number;
}

export function readVersion(raw: unknown): number {
  if (!isRecord(raw)) throw new SaveError('format', 'сохранение — не объект');
  const v = raw['version'];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    throw new SaveError('format', `нет версии сохранения: ${String(v)}`);
  }
  return v;
}

export function migrate(
  raw: unknown,
  target: number = SAVE_VERSION,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
): MigrateResult {
  const from = readVersion(raw);
  if (from > target) throw new SaveError('future', `сохранение версии ${from}, игра знает только до ${target}`);
  // Копия, чтобы шаги не портили исходный объект (он может понадобиться как запасная копия).
  let data = JSON.parse(JSON.stringify(raw)) as RawSave;
  for (let v = from; v < target; v++) {
    const step = migrations[v];
    if (!step) throw new SaveError('gap', `нет миграции ${v} → ${v + 1}`);
    const next = step(data);
    if (!isRecord(next)) throw new SaveError('format', `миграция ${v} → ${v + 1} вернула не объект`);
    data = { ...next, version: v + 1 };
  }
  return { data, from, steps: target - from };
}
