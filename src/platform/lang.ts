/**
 * Язык игры по языку платформы (ysdk.environment.i18n.lang, ISO 639-1). Требование 2.14:
 * язык определяется автоматически. Переводы есть только для ru и en: русский для русскоязычной
 * аудитории Яндекса (СНГ), английский — для всех остальных. Без браузера и SDK.
 */
export const LANGS = ['ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];

/** Языки, где игрокам привычнее русский интерфейс, чем английский. */
const RU_AUDIENCE = new Set(['ru', 'be', 'kk', 'uk', 'uz', 'ky', 'tg', 'tt', 'ba', 'cv', 'sah', 'hy', 'az', 'tk']);

/** 'ru-RU', 'RU', ' be ' → основа языка в нижнем регистре; мусор → ''. */
export function baseLang(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const m = /^\s*([a-zA-Z]{2,3})(?:[-_][a-zA-Z0-9]+)*\s*$/.exec(raw);
  return m?.[1]?.toLowerCase() ?? '';
}

export function resolveLang(raw: unknown, fallback: Lang = 'ru'): Lang {
  const b = baseLang(raw);
  if (b === '') return fallback;
  if (b === 'en') return 'en';
  return RU_AUDIENCE.has(b) ? 'ru' : 'en';
}
