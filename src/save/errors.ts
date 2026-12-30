/** Ошибки чтения сохранения. По коду решаем, что делать: взять запасную копию, отложить сохранение и т. п. */
export type SaveErrorCode =
  /** Не JSON, не объект, нет обязательных полей. */
  | 'format'
  /** Контрольная сумма не совпала: данные обрезаны или испорчены. */
  | 'checksum'
  /** Сохранение из более новой версии игры. Его нельзя перезаписывать. */
  | 'future'
  /** Нет миграции с какой-то версии (ошибка в коде, а не в данных). */
  | 'gap';

export class SaveError extends Error {
  readonly code: SaveErrorCode;

  constructor(code: SaveErrorCode, message: string) {
    super(message);
    this.name = 'SaveError';
    this.code = code;
  }
}

export function isSaveError(e: unknown): e is SaveError {
  return e instanceof SaveError;
}
