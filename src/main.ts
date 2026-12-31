import { AUTO, Core, Game, Scale } from 'phaser';
import { createSound } from './audio/browser.ts';
import { prefersReducedMotion, setJuiceSettings } from './fx/juice.ts';
import { SettingsStore, type PlayerSettings } from './settings/settings.ts';
import { juiceRequested, toggleJuice } from './debug/juice-scene.ts';
import { kitRequested, toggleKit } from './debug/kit-scene.ts';
import { debugRequested, installDebug } from './debug/panel.ts';
import { installPlatformConsole } from './debug/platform-console.ts';
import { installSaveConsole } from './debug/save-console.ts';
import { installSoundConsole } from './debug/sound-console.ts';
import { openBrowserStorage } from './platform/browser-storage.ts';
import { now } from './platform/clock.ts';
import { setLocale, t } from './i18n/index.ts';
import { loadFonts } from './ui/fonts.ts';
import { createPlatform } from './platform/index.ts';
import { EconomyLoop } from './core/loop.ts';
import type { OfflineReport } from './core/offline.ts';
import { TimeWarp } from './core/timewarp.ts';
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

async function start(): Promise<void> {
  const parent = document.getElementById('game');
  if (!parent) throw new Error('В index.html нет элемента #game');

  installInputGuard();

  // Платформа — первой: от неё часы (серверное время Яндекса) и язык. Сохранения и доход
  // в отсутствие считаются уже по её часам.
  // Шрифты грузятся параллельно с платформой; ждём их перед созданием сцен (S2.9).
  const fonts = loadFonts();
  const platform = await createPlatform();
  // Язык — до создания сцен: уже нарисованные тексты сами не переводятся (S2.9).
  setLocale(platform.lang);
  document.documentElement.lang = platform.lang;
  document.title = t('ui.game.title');
  const fontsResult = await fonts;
  if (fontsResult.failed.length || fontsResult.timedOut) {
    console.warn(`[drevo] шрифты: не загружены ${fontsResult.failed.join(', ') || '—'}${fontsResult.timedOut ? ', время вышло' : ''}; работают запасные`);
  }
  const platformConsole = __DEV__ ? installPlatformConsole(platform) : null;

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
  // Ускорение ×10/×100 из отладочной панели (S2.8). В релизе null — и вызовов нет.
  const warp = __DEV__ ? new TimeWarp() : null;
  const startup = loop.update(now()).offline;
  // Перед записью при уходе досчитываем до «сейчас», чтобы lastTickAt в сохранении был точным.
  onPageHide((reason) => {
    loop.settle(now());
    session.flush(reason);
  });

  // Звук (S3.3): контекст появится с первым касанием, а тема «Сердце» рендерится уже сейчас
  // (в отдельном потоке) — к первому касанию она готова.
  const sound = createSound({ verbose: __DEV__ });

  // Настройки игрока (S3.4): отдельно от сохранения игры; применяются сразу и при каждом изменении.
  const settings = new SettingsStore(opened.storage, prefersReducedMotion());
  const applySettings = (s: PlayerSettings): void => {
    sound.configure(s.sound);
    setJuiceSettings(s.juice);
  };
  applySettings(settings.get());
  settings.onChange(applySettings);
  sound.music('heart');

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
    // Звук ведёт свой движок (src/audio): второй AudioContext от Phaser не нужен.
    audio: { noAudio: true },
    callbacks: {
      postBoot: (g) => applyLayout(g, first),
    },
    scene: [BootScene, PreloadScene, WorldScene, UIScene],
  });

  game.registry.set(REG.platform, platform);
  game.registry.set(REG.session, session);
  game.registry.set(REG.loop, loop);
  game.registry.set(REG.offline, null);
  game.registry.set(REG.sound, sound);
  game.registry.set(REG.settings, settings);
  const reportOffline = (rep: OfflineReport | null): void => {
    if (!rep) return;
    if (__DEV__ && (rep.creditedSeconds > 0 || rep.clock !== 'ok')) console.info('Доход в отсутствие', rep);
    if (!rep.worthShowing) return;
    game.registry.set(REG.offline, rep);
    game.events.emit(EVT.offline, rep);
  };
  reportOffline(startup);

  // Пауза от платформы: реклама (в том числе при запуске), окно покупки, смена вкладки.
  // Экономика и звук стоят сразу; Phaser целиком останавливаем только после готовности,
  // чтобы реклама при запуске не задерживала загрузку и Game Ready.
  let paused = platform.status().gameplay.platformPaused;
  let scenesReady = false;
  const applyPause = (): void => {
    sound.setMuted('pause', paused);
    if (paused && scenesReady) game.pause();
    else game.resume();
  };
  sound.setMuted('pause', paused);
  platform.onPause((p) => {
    paused = p;
    warp?.skip();
    if (p) {
      loop.settle(now());
      session.flush('pause');
    }
    applyPause();
  });

  // Экономика — до сцен (PRE_STEP), автосохранение раз в 10 с — после (POST_STEP).
  // Свёрнутая вкладка цикл останавливает: при возвращении первый update начислит доход в отсутствие.
  game.events.on(Core.Events.PRE_STEP, () => {
    if (paused) return;
    const at = now();
    warp?.advance(session.state, at, (step) => reportOffline(loop.update(step).offline));
    reportOffline(loop.update(at).offline);
  });
  game.events.on(Core.Events.POST_STEP, () => {
    session.update();
    sound.pump();
  });

  // Game Ready — после первого кадра с готовыми сценами: экрана загрузки уже не видно.
  game.events.once(EVT.scenesReady, () => {
    game.events.once(Core.Events.POST_RENDER, () => {
      scenesReady = true;
      platform.markReady();
      if (paused) applyPause();
    });
  });

  // Разметка геймплея: свёрнутая вкладка — stop, вернулись — start (пауза платформы — отдельно).
  const syncHidden = (): void => platform.setStopped('hidden', document.visibilityState === 'hidden');
  document.addEventListener('visibilitychange', syncHidden);
  syncHidden();

  watchViewport(() => applyLayout(game, computeLayout(readViewport(parent))));

  if (__DEV__) {
    (window as unknown as { drevoGame: Game }).drevoGame = game;
    const saveConsole = installSaveConsole(session, opened.persistent, () => game.registry.get(REG.offline) as OfflineReport | null);
    // Отладочная панель: ?debug=1 (или drevoDebug.panel() в консоли). В релизной сборке её нет.
    const kit = (want?: boolean): boolean => toggleKit(game, want);
    const juice = (want?: boolean): boolean => toggleJuice(game, want);
    const soundConsole = installSoundConsole(sound);
    if (warp && platformConsole) {
      installDebug({ game, session, platform, warp, saveConsole, platformConsole, soundConsole, now, kit, juice }, debugRequested());
    }
    // Витрина набора интерфейса (S3.1): ?kit=1 или кнопка «Витрина» в отладочной панели.
    if (kitRequested()) game.events.once(EVT.scenesReady, () => kit(true));
    // Демо «сочности» (S3.2): ?juice=1 или кнопка «Сочность» в отладочной панели.
    else if (juiceRequested()) game.events.once(EVT.scenesReady, () => juice(true));
  }
}

start().catch((e: unknown) => {
  // Без игры показывать нечего: пусть ошибка будет видна в консоли и в debug-панели Яндекса.
  console.error('Игра не запустилась', e);
});
