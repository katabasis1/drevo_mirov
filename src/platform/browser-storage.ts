/**
 * localStorage, если он работает. В приватном режиме Safari, в iframe с запретом сторонних данных
 * и при переполнении он бросает исключения — тогда игра работает на памяти (прогресс живёт до
 * закрытия вкладки), а на S8.1 его подхватит облачное сохранение Яндекса.
 */
import { MemoryStorage, type KeyValueStorage } from '../save/storage.ts';

export interface OpenedStorage {
  storage: KeyValueStorage;
  /** false — пишем в память, после закрытия вкладки прогресс пропадёт. */
  persistent: boolean;
}

export function openBrowserStorage(): OpenedStorage {
  try {
    const ls = window.localStorage;
    const probe = 'drevo-mirov.probe';
    ls.setItem(probe, '1');
    const ok = ls.getItem(probe) === '1';
    ls.removeItem(probe);
    if (ok) return { storage: ls, persistent: true };
  } catch {
    // Доступ запрещён — ниже память.
  }
  return { storage: new MemoryStorage(), persistent: false };
}
