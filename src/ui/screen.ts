/**
 * Раскладка экрана внутри Phaser (S2.2).
 *
 * Холст работает в режиме Scale.NONE: его размер в пикселях = CSS × плотность, а CSS-размер
 * задаётся через zoom = 1 / плотность. Так резкость на экранах высокой плотности не зависит
 * от настройки `resolution`, которой в Phaser 4 нет.
 *
 * Сцены рисуют в логических единицах (короткая сторона = 720): камера сцены масштабирует их
 * в пиксели через `layout.unit`. Тексты создаются с resolution = unit, иначе они мылятся.
 */
import type { Cameras, Game, GameObjects, Scene } from 'phaser';
import type { Layout } from './layout.ts';

export const LAYOUT_EVENT = 'layout';
const KEY = 'layout';

export function applyLayout(game: Game, layout: Layout): void {
  const prev = game.registry.get(KEY) as Layout | undefined;
  game.registry.set(KEY, layout);
  const scale = game.scale;
  if (!prev || prev.pxWidth !== layout.pxWidth || prev.pxHeight !== layout.pxHeight || prev.dpr !== layout.dpr) {
    scale.setZoom(1 / layout.dpr);
    scale.resize(layout.pxWidth, layout.pxHeight);
  }
  // Точный CSS-размер: zoom с дробной плотностью может дать округление на 1 px.
  const style = game.canvas.style;
  style.width = `${layout.cssWidth}px`;
  style.height = `${layout.cssHeight}px`;
  game.events.emit(LAYOUT_EVENT, layout);
}

export function getLayout(scene: Scene): Layout {
  const l = scene.game.registry.get(KEY) as Layout | undefined;
  if (!l) throw new Error('Раскладка ещё не посчитана: applyLayout() вызывается в main.ts до запуска сцен');
  return l;
}

/** Камера показывает логические координаты: (0, 0) — левый верхний угол экрана. */
export function fitCamera(cam: Cameras.Scene2D.Camera, layout: Layout): void {
  cam.setViewport(0, 0, layout.pxWidth, layout.pxHeight);
  cam.setOrigin(0, 0);
  cam.setZoom(layout.unit);
  cam.setScroll(0, 0);
}

/**
 * fn — один раз, когда сцена закончилась. `scene.stop` присылает 'shutdown', а `scene.remove`
 * (демо в отладке) — только 'destroy', без 'shutdown'. Подписка на одно из них оставляет
 * обработчики игры жить после удаления сцены: на следующей смене раскладки они трогают
 * уже уничтоженную камеру.
 */
export function onSceneEnd(scene: Scene, fn: () => void): void {
  let done = false;
  const run = (): void => {
    if (done) return;
    done = true;
    scene.events.off('shutdown', run);
    scene.events.off('destroy', run);
    fn();
  };
  scene.events.once('shutdown', run);
  scene.events.once('destroy', run);
}

/**
 * Подписка сцены на смену раскладки: fn вызывается сразу и при каждом изменении окна.
 * Отписка — автоматически, когда сцена остановлена или удалена.
 */
export function onLayout(scene: Scene, fn: (layout: Layout) => void): void {
  const handler = (l: Layout): void => {
    fitCamera(scene.cameras.main, l);
    fn(l);
  };
  scene.game.events.on(LAYOUT_EVENT, handler);
  onSceneEnd(scene, () => scene.game.events.off(LAYOUT_EVENT, handler));
  handler(getLayout(scene));
}

/** Плотность текстуры текста: под пиксели холста, но с шагом 0,25, чтобы не перерисовывать на каждый пиксель. */
export function textResolution(layout: Layout): number {
  return Math.max(1, Math.ceil(layout.unit * 4) / 4);
}

export function sharpenTexts(texts: readonly GameObjects.Text[], layout: Layout): void {
  const r = textResolution(layout);
  for (const t of texts) if (t.style.resolution !== r) t.setResolution(r);
}
