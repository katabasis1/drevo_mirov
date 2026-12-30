import { Scene } from 'phaser';
import { SCENE } from './keys.ts';

/**
 * Первая сцена: ничего не грузит и сразу передаёт управление Preload.
 * Позже здесь — инициализация платформы (S2.7) и выбор языка (S2.9) до показа текста.
 */
export class BootScene extends Scene {
  constructor() {
    super(SCENE.boot);
  }

  create(): void {
    this.scene.start(SCENE.preload);
  }
}
