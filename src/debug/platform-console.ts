/**
 * Платформа из консоли браузера — только в разработке (__DEV__).
 *
 *   drevoPlatform.status()   — заглушка или Яндекс, язык, часы, готовность, start/stop
 *   drevoPlatform.pause()    — как game_api_pause (только заглушка)
 *   drevoPlatform.resume()   — как game_api_resume (только заглушка)
 *   drevoPlatform.calls()    — что ушло в «SDK» (только заглушка)
 */
import { MockPlatform } from '../platform/mock.ts';
import type { Platform, PlatformStatus } from '../platform/types.ts';

export interface PlatformConsole {
  status(): PlatformStatus;
  pause(): void;
  resume(): void;
  calls(): string[];
}

export function installPlatformConsole(p: Platform): PlatformConsole {
  const mock = p instanceof MockPlatform ? p : null;
  const only = (what: string): never => {
    throw new Error(`${what}: только для заглушки, а сейчас ${p.kind}`);
  };
  const api: PlatformConsole = {
    status: () => p.status(),
    pause: () => (mock ? mock.pause() : only('pause')),
    resume: () => (mock ? mock.resume() : only('resume')),
    calls: () => (mock ? [...mock.calls] : only('calls')),
  };
  (window as unknown as { drevoPlatform: PlatformConsole }).drevoPlatform = api;
  return api;
}
