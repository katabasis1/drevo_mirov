/**
 * Тексты по ключам: русский и английский (S2.9). Язык выбирает платформа (`platform.lang`:
 * SDK Яндекса или `?lang=` у заглушки), main.ts зовёт setLocale() до создания игры — до первых текстов.
 * Нет ключа — возвращается сам ключ: так пропуск сразу виден на экране и в тестах
 * (tests/i18n.test.ts следит, чтобы у ru и en были одни и те же ключи и подстановки).
 *
 * Все тексты очеловечены навыками (AGENTS.md, «Тексты»): ru — humanizer-ru, en — humanizer.
 */
import type { Lang } from '../platform/lang.ts';
import { EN } from './en.ts';
import { RU } from './ru.ts';

export const TABLES: Readonly<Record<Lang, Readonly<Record<string, string>>>> = { ru: RU, en: EN };

let current: Lang = 'ru';
let table: Readonly<Record<string, string>> = RU;

/**
 * Сменить язык. Уже созданные тексты на экране не меняются: зовите до создания сцен.
 * Модуль без DOM (его проверяет tsconfig.core.json): `<html lang>` и заголовок вкладки ставит main.ts.
 */
export function setLocale(lang: Lang): void {
  current = lang;
  table = TABLES[lang];
}

export function getLocale(): Lang {
  return current;
}

/** Текст по ключу; `{name}` в тексте заменяется значением из vars. */
export function t(key: string, vars?: Readonly<Record<string, string | number>>): string {
  const s = table[key] ?? key;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
