/**
 * Часы игры, мс. Пока — часы устройства. На S2.7 YandexPlatform заменит их на
 * ysdk.serverTime(), и всё время в состоянии и сохранениях станет серверным.
 */
export function now(): number {
  return Date.now();
}
