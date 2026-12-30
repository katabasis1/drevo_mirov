import { Scene } from 'phaser';
import { SCENE } from './keys.ts';

/**
 * Первая сцена: ничего не грузит и сразу передаёт управление Preload.
 * Платформа (SDK, язык, часы) к этому моменту уже готова: её поднимает main.ts до создания игры.
 */
export class BootScene extends Scene {
  constructor() {
    super(SCENE.boot);
  }

  create(): void {
    this.scene.start(SCENE.preload);
  }
}
