/**
 * Выбор платформы при запуске (браузер).
 *
 * - Сборка для Яндекса (`vite build`, __PLATFORM__ = 'yandex'): грузим SDK; если он не ответил
 *   (открыли архив не на Яндексе, SDK заблокирован) — заглушка, игра всё равно работает.
 * - Разработка (__PLATFORM__ = 'mock'): заглушка. В адресе:
 *   `?lang=en` — язык «платформы», `?ad=3000` — реклама при запуске на 3 с,
 *   `?platform=yandex` — попробовать настоящий SDK (нужен свой /sdk.js, см. tools/shots/fake-yandex-sdk.js).
 */
import { clock } from './clock.ts';
import { MockPlatform } from './mock.ts';
import type { Platform } from './types.ts';
import { loadYandexSdk, YandexPlatform } from './yandex.ts';

/** Сколько ждём SDK. Game Ready должен прийти за 90 с, а игра ещё грузит ассеты. */
const SDK_TIMEOUT_MS = 15_000;

const setTimer = (fn: () => void, ms: number): void => void setTimeout(fn, ms);

export async function createPlatform(): Promise<Platform> {
  const q = new URLSearchParams(location.search);
  const want = __DEV__ ? (q.get('platform') ?? __PLATFORM__) : __PLATFORM__;
  const mockOpts = () => {
    const ad = __DEV__ ? Number(q.get('ad')) : 0;
    const lang = (__DEV__ ? q.get('lang') : null) ?? navigator.language;
    return { clock, lang, setTimer, ...(ad > 0 ? { startupAdMs: ad } : {}) };
  };
  if (want !== 'yandex') return new MockPlatform(mockOpts());

  const t0 = performance.now();
  try {
    const sdk = await loadYandexSdk(SDK_TIMEOUT_MS);
    return new YandexPlatform(sdk, clock, Math.round(performance.now() - t0));
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    // warn, а не error: на Яндексе SDK есть всегда, а вне его ошибка в консоли ни к чему.
    console.warn(`Яндекс SDK недоступен, работаем без него: ${why}`);
    return new MockPlatform({ ...mockOpts(), fallback: why });
  }
}
