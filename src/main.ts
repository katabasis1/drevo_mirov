import { AUTO, Core, Game, Scale } from 'phaser';
import { installSaveConsole } from './debug/save-console.ts';
import { openBrowserStorage } from './platform/browser-storage.ts';
import { now } from './platform/clock.ts';
import { EconomyLoop } from './core/loop.ts';
import type { OfflineReport } from './core/offline.ts';
import { onPageHide } from './platform/lifecycle.ts';
import { SaveSession } from './save/session.ts';
import { BootScene } from './scenes/BootScene.ts';
import { PreloadScene } from './scenes/PreloadScene.ts';
import { UIScene } from './scenes/UIScene.ts';
import { EVT, REG } from './scenes/keys.ts';
import { WorldScene } from './scenes/WorldScene.ts';
import { installInputGuard } from './ui/input-guard.ts';
import { computeLayout } from './ui/layout.ts';
import { css } from './ui/palette.ts';
import { applyLayout } from './ui/screen.ts';
import { readViewport, watchViewport } from './ui/viewport.ts';

const parent = document.getElementById('game');
if (!parent) throw new Error('В index.html нет элемента #game');

installInputGuard();

// Сохранения поднимаем до игры: сцены сразу получают загруженное состояние.
const opened = openBrowserStorage();
const session = new SaveSession(opened.storage, now, {
  onSave: (reason, r) => {
    if (__DEV__ && !r.ok) console.warn(`Сохранение (${reason}) не записано: ${r.reason} — ${r.message}`);
  },
});
if (__DEV__) {
  const l = session.loaded;
  if (l.errors.length > 0 || l.issues.length > 0) console.warn('Сохранение прочитано с замечаниями', l.errors, l.issues);
  if (!opened.persistent) console.warn('localStorage недоступен: прогресс хранится только до закрытия вкладки');
}
// Экономика идёт по часам: первый update сразу начисляет доход за время, пока игры не было.
const loop = new EconomyLoop(session.state);
const startup = loop.update(now()).offline;
// Перед записью при уходе досчитываем до «сейчас», чтобы lastTickAt в сохранении был точным.
onPageHide((reason) => {
  loop.settle(now());
  session.flush(reason);
});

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

game.registry.set(REG.session, session);
game.registry.set(REG.loop, loop);
game.registry.set(REG.offline, null);
const reportOffline = (rep: OfflineReport | null): void => {
  if (!rep) return;
  if (__DEV__ && (rep.creditedSeconds > 0 || rep.clock !== 'ok')) console.info('Доход в отсутствие', rep);
  if (!rep.worthShowing) return;
  game.registry.set(REG.offline, rep);
  game.events.emit(EVT.offline, rep);
};
reportOffline(startup);
// Экономика — до сцен (PRE_STEP), автосохранение раз в 10 с — после (POST_STEP).
// Свёрнутая вкладка цикл останавливает: при возвращении первый update начислит доход в отсутствие.
game.events.on(Core.Events.PRE_STEP, () => reportOffline(loop.update(now()).offline));
game.events.on(Core.Events.POST_STEP, () => session.update());

watchViewport(() => applyLayout(game, computeLayout(readViewport(parent))));

if (__DEV__) {
  (window as unknown as { drevoGame: Game }).drevoGame = game;
  installSaveConsole(session, opened.persistent, () => game.registry.get(REG.offline) as OfflineReport | null);
}
