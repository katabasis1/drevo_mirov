/**
 * Упаковка сохранения в строку и обратно.
 *
 * В хранилище лежит JSON-конверт: { game, savedAt, sum, data }. sum — FNV-1a от JSON поля data:
 * обрезанная или вручную испорченная запись не пройдёт проверку, и загрузка возьмёт запасную копию.
 * Это защита от случайной порчи, а не от читов: подделать сумму несложно.
 *
 * Строка экспорта для отладки и поддержки: "DREVO1." + base64url(UTF-8 конверта) — её удобно
 * копировать целиком, в ней нет пробелов и кавычек.
 *
 * Сжатия пока нет: сохранение весит 1–3 КБ. Если на S8.1 (облако, лимит Яндекса на player.setData)
 * станет тесно — добавить сжатие здесь, не меняя схему.
 */
import type { GameState } from '../core/state.ts';
import { SaveError } from './errors.ts';
import { migrate } from './migrations.ts';
import { fromSaveData, isRecord, toSaveData } from './schema.ts';

export const SAVE_GAME_ID = 'drevo-mirov';
export const EXPORT_PREFIX = 'DREVO1.';

/** Что получилось после чтения: состояние текущей версии и подробности. */
export interface LoadedSave {
  state: GameState;
  /** Когда записано, мс (по часам, которые дала игра). */
  savedAt: number;
  /** Версия, в которой сохранение было записано. */
  fromVersion: number;
  /** Что пришлось исправить при чтении. */
  issues: string[];
}

export function encodeSave(state: GameState, savedAt: number): string {
  const data = JSON.stringify(toSaveData(state));
  return `{"game":"${SAVE_GAME_ID}","savedAt":${Math.round(savedAt)},"sum":"${fnv1a(data)}","data":${data}}`;
}

/** Разбор конверта: JSON, своя игра, контрольная сумма. Возвращает «сырые» данные до миграций. */
export function decodeEnvelope(text: string): { raw: unknown; savedAt: number } {
  let env: unknown;
  try {
    env = JSON.parse(text);
  } catch {
    throw new SaveError('format', 'не JSON');
  }
  if (!isRecord(env) || env['game'] !== SAVE_GAME_ID) throw new SaveError('format', 'не сохранение «Древа миров»');
  const sum = env['sum'];
  const savedAt = env['savedAt'];
  if (typeof sum !== 'string' || typeof savedAt !== 'number' || !Number.isFinite(savedAt) || !isRecord(env['data'])) {
    throw new SaveError('format', 'испорчен конверт');
  }
  if (fnv1a(JSON.stringify(env['data'])) !== sum) throw new SaveError('checksum', 'контрольная сумма не совпала');
  return { raw: env['data'], savedAt };
}

/** Полное чтение: конверт → миграции → проверка полей. Бросает SaveError. */
export function decodeSave(text: string): LoadedSave {
  const { raw, savedAt } = decodeEnvelope(text);
  const { data, from } = migrate(raw);
  const { state, issues } = fromSaveData(data);
  return { state, savedAt, fromVersion: from, issues };
}

export function exportString(state: GameState, savedAt: number): string {
  return EXPORT_PREFIX + base64url(utf8Encode(encodeSave(state, savedAt)));
}

export function importString(s: string): LoadedSave {
  const t = s.replace(/\s+/g, '');
  if (!t.startsWith(EXPORT_PREFIX)) throw new SaveError('format', `строка экспорта начинается с ${EXPORT_PREFIX}`);
  let text: string;
  try {
    text = utf8Decode(fromBase64url(t.slice(EXPORT_PREFIX.length)));
  } catch {
    throw new SaveError('format', 'строка экспорта испорчена');
  }
  return decodeSave(text);
}

/** FNV-1a, 32 бита, по кодам UTF-16. 8 шестнадцатеричных знаков. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Свои UTF-8 и base64: src/save работает и в Node-тестах без DOM-типов, и в браузере.

export function utf8Encode(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

export function utf8Decode(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; ) {
    const x = b[i]!;
    let c: number;
    let n: number;
    if (x < 0x80) [c, n] = [x, 0];
    else if (x >= 0xf0 && x < 0xf8) [c, n] = [x & 7, 3];
    else if (x >= 0xe0) [c, n] = [x & 15, 2];
    else if (x >= 0xc0) [c, n] = [x & 31, 1];
    else throw new RangeError('utf8: лишний байт продолжения');
    for (let k = 1; k <= n; k++) {
      const y = b[i + k];
      if (y === undefined || (y & 0xc0) !== 0x80) throw new RangeError('utf8: обрезано или испорчено');
      c = (c << 6) | (y & 63);
    }
    if (c > 0x10ffff) throw new RangeError('utf8: вне Unicode');
    s += String.fromCodePoint(c);
    i += n + 1;
  }
  return s;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function base64url(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    if (i + 1 < b.length) s += B64[(n >> 6) & 63]!;
    if (i + 2 < b.length) s += B64[n & 63]!;
  }
  return s;
}

export function fromBase64url(s: string): Uint8Array {
  if (s.length % 4 === 1) throw new RangeError('base64: неверная длина');
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) throw new RangeError('base64: чужой символ');
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 255);
    }
  }
  return Uint8Array.from(out);
}
