import type { Scene } from 'phaser';
import type { SoundEngine } from '../audio/engine.ts';
import type { SaveSession } from '../save/session.ts';
import { REG } from './keys.ts';

/** Сессия сохранений из реестра игры (кладёт main.ts до запуска сцен). */
export function getSession(scene: Scene): SaveSession {
  const s = scene.game.registry.get(REG.session) as SaveSession | undefined;
  if (!s) throw new Error('В реестре нет сессии сохранений');
  return s;
}

/**
 * Звук из реестра игры (кладёт main.ts). null — звука нет (сцену запустили отдельно):
 * звук не обязателен, поэтому зовите через `?.`.
 */
export function getSound(scene: Scene): SoundEngine | null {
  return (scene.game.registry.get(REG.sound) as SoundEngine | undefined) ?? null;
}
