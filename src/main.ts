import { AUTO, Game, Scale } from 'phaser';
import { BootScene } from './scenes/BootScene.ts';
import { PreloadScene } from './scenes/PreloadScene.ts';
import { UIScene } from './scenes/UIScene.ts';
import { WorldScene } from './scenes/WorldScene.ts';
import { installInputGuard } from './ui/input-guard.ts';
import { computeLayout } from './ui/layout.ts';
import { css } from './ui/palette.ts';
import { applyLayout } from './ui/screen.ts';
import { readViewport, watchViewport } from './ui/viewport.ts';

const parent = document.getElementById('game');
if (!parent) throw new Error('В index.html нет элемента #game');

installInputGuard();

const first = computeLayout(readViewport(parent));

// Scale.NONE + zoom = 1 / плотность: холст в пикселях устройства, на странице — в CSS-пикселях.
// Раскладку и размер холста ведёт src/ui/screen.ts, а не ScaleManager.
const game = new Game({
  type: AUTO,
  parent,
  width: first.pxWidth,
  height: first.pxHeight,
  backgroundColor: css('ink-900'),
  scale: {
    mode: Scale.NONE,
    zoom: 1 / first.dpr,
  },
  render: {
    antialias: true,
    powerPreference: 'high-performance',
  },
  callbacks: {
    postBoot: (g) => applyLayout(g, first),
  },
  scene: [BootScene, PreloadScene, WorldScene, UIScene],
});

watchViewport(() => applyLayout(game, computeLayout(readViewport(parent))));

if (__DEV__) {
  (window as unknown as { drevoGame: Game }).drevoGame = game;
}
