/**
 * Тексты по ключам. Пока только русский; выбор языка из SDK и английский — S2.9.
 * Нет ключа — возвращается сам ключ: так пропуск сразу виден на экране и в тестах.
 */
import { RU } from './ru.ts';

let table: Readonly<Record<string, string>> = RU;

export function setLocale(next: Readonly<Record<string, string>>): void {
  table = next;
}

/** Текст по ключу; `{name}` в тексте заменяется значением из vars. */
export function t(key: string, vars?: Readonly<Record<string, string | number>>): string {
  const s = table[key] ?? key;
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
