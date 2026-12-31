/**
 * Проверка связки с платформой в настоящем браузере (S2.7). Интернета нет, поэтому вместо
 * настоящего SDK — tools/shots/fake-yandex-sdk.js по адресу /sdk.js (ведёт себя по документации).
 *
 *   node tools/shots/platform-check.ts <chromium>
 *
 * Сама собирает две версии в out/: для Яндекса (как в архиве) и для разработки (заглушка + консоль).
 * Проверяет: SDK грузится по относительному /sdk.js, язык и серверное время берутся из SDK,
 * LoadingAPI.ready — один раз и после сцен, GameplayAPI.start/stop без повторов, реклама при
 * запуске и пауза останавливают игру, без SDK игра всё равно запускается, ошибок в консоли нет.
 */
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { evaluate, launchChromium, serve, sleep, type Cdp } from './cdp.ts';

const FAKE = resolve('tools/shots/fake-yandex-sdk.js');
const PROD = resolve('out/check-yandex');
const DEV = resolve('out/check-dev');
const H2 = 2 * 3_600_000;

interface Call {
  name: string;
  t: number;
}

function build(outDir: string, mode: string): void {
  execFileSync(join('node_modules', '.bin', 'vite'), ['build', '--mode', mode, '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
    stdio: 'inherit',
  });
}

async function until(cdp: Cdp, expr: string, ms: number): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await evaluate<boolean>(cdp, `Boolean(${expr})`).catch(() => false)) return true;
    await sleep(100);
  }
  return false;
}

const names = (calls: Call[]) => calls.map((c) => c.name).join(',');
const hasCanvas = `document.querySelector('#game canvas')`;

async function main(): Promise<void> {
  const chromium = resolve(process.argv[2] ?? 'chromium');
  build(PROD, 'production');
  build(DEV, 'development');
  const results: [string, boolean, string][] = [];
  const check = (name: string, ok: boolean, detail = ''): void => {
    results.push([name, ok, detail]);
  };
  const browser = await launchChromium(chromium);
  const servers: (() => void)[] = [];
  const open = async (root: string, query: string, opts: Parameters<typeof serve>[1]) => {
    const srv = await serve(root, opts);
    servers.push(srv.close);
    const tab = await browser.newTab();
    await tab.cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    await tab.cdp.send('Page.navigate', { url: `http://127.0.0.1:${srv.port}/${query}` });
    return tab;
  };
  try {
    // 1. Сборка для Яндекса с SDK: язык en, сервер спешит на 2 ч, реклама при запуске 6 с.
    // С S3.1 игра грузит настоящие картинки, и в Computer от init до ready проходит больше 2 с:
    // двухсекундная реклама кончалась раньше, чем проверка успевала её застать.
    {
      const tab = await open(PROD, '?ya_lang=en&ya_offset=' + H2 + '&ya_ad=6000', { extra: { '/sdk.js': FAKE } });
      const cdp = tab.cdp;
      const ready = await until(cdp, `window.__ya && window.__ya.calls.some((c) => c.name === 'ready')`, 20_000);
      let calls = await evaluate<Call[]>(cdp, `window.__ya.calls`);
      check('Яндекс: SDK загружен по /sdk.js и инициализирован', names(calls).startsWith('init'), names(calls));
      check('Яндекс: LoadingAPI.ready вызван, пока идёт реклама при запуске', ready && !names(calls).includes('start'), names(calls));
      await until(cdp, `window.__ya.calls.some((c) => c.name === 'start')`, 15_000);
      await sleep(300);
      calls = await evaluate<Call[]>(cdp, `window.__ya.calls`);
      const n = names(calls);
      check(
        'Яндекс: после рекламы — ровно один start, ready — один раз',
        n === 'init,game_api_pause,ready,game_api_resume,start' || n === 'init,game_api_pause,game_api_resume,ready,start',
        n,
      );
      // Пауза посреди игры: платформа сама шлёт stop/start, игра не дублирует; сохранение пишется.
      await evaluate(cdp, `localStorage.removeItem('drevo-mirov.save'); window.__ya.fire('game_api_pause')`);
      await sleep(300);
      const saved = await evaluate<string | null>(cdp, `localStorage.getItem('drevo-mirov.save')`);
      await evaluate(cdp, `window.__ya.fire('game_api_resume')`);
      await sleep(300);
      calls = await evaluate<Call[]>(cdp, `window.__ya.calls`);
      const after = names(calls.slice(5));
      check('Яндекс: пауза платформы — сохранение записано сразу', saved !== null, saved ? `${saved.length} символов` : 'нет записи');
      check('Яндекс: пауза и снятие без лишних start/stop', after === 'auto-stop,game_api_pause,auto-start,game_api_resume' && !n.includes('dup'), after);
      const tick = Number(/"lastTickAt":(\d+)/.exec(saved ?? '')?.[1] ?? 0);
      const skew = tick - Date.now();
      check('Яндекс: время игры — серверное (сервер +2 ч)', Math.abs(skew - H2) < 60_000, `${(skew / 3_600_000).toFixed(2)} ч`);
      check('Яндекс: в консоли нет ошибок и предупреждений', cdp.logs.length === 0, cdp.logs.join(' | '));
      await tab.close();
    }

    // 2. Сборка для Яндекса без SDK (открыли архив не на Яндексе): игра всё равно запускается.
    {
      const tab = await open(PROD, '', { missing: ['/sdk.js'] });
      const cdp = tab.cdp;
      const started = await until(cdp, hasCanvas, 20_000);
      await sleep(1_000);
      const errors = cdp.logs.filter((l) => !l.startsWith('warning: Яндекс SDK недоступен'));
      check('без SDK: игра запускается на заглушке', started, '');
      check('без SDK: только предупреждение, ошибок нет', errors.length === 0 && cdp.logs.length === 1, cdp.logs.join(' | '));
      await tab.close();
    }

    // 3. Разработка, заглушка: язык из адреса, реклама при запуске, пауза, сворачивание.
    {
      const tab = await open(DEV, '?lang=en&ad=6000', {});
      const cdp = tab.cdp;
      await until(cdp, `window.drevoPlatform && window.drevoPlatform.status().gameplay.ready`, 20_000);
      const st = await evaluate<{ kind: string; lang: string; gameplay: { ready: boolean; platformPaused: boolean } }>(cdp, `window.drevoPlatform.status()`);
      check('заглушка: язык из ?lang=en', st.kind === 'mock' && st.lang === 'en', `${st.kind}/${st.lang}`);
      const pausedAtReady = st.gameplay.platformPaused;
      const gamePaused = await evaluate<boolean>(cdp, `window.drevoGame.isPaused`);
      check('заглушка: во время рекламы при запуске Phaser стоит', pausedAtReady && gamePaused, `пауза ${pausedAtReady}, Phaser ${gamePaused}`);
      await until(cdp, `!window.drevoGame.isPaused`, 10_000);
      let calls = await evaluate<string[]>(cdp, `window.drevoPlatform.calls()`);
      check('заглушка: после рекламы — ready, resume, start', calls.join(',') === 'pause,ready,resume,start', calls.join(','));

      // Пауза: экономика стоит, Phaser стоит; снятие — всё идёт.
      await evaluate(cdp, `window.drevoGame.registry.get('session').state.levels.svetlyachok = 10`);
      await sleep(500);
      await evaluate(cdp, `window.drevoPlatform.pause()`);
      const tick0 = await evaluate<number>(cdp, `window.drevoGame.registry.get('session').state.lastTickAt`);
      await sleep(1_500);
      const tick1 = await evaluate<number>(cdp, `window.drevoGame.registry.get('session').state.lastTickAt`);
      // Звук здесь не проверить: без жеста пользователя AudioContext заблокирован и gain не меняется
      // (геттер mute врёт). Проверяем экономику и Phaser; звук — на телефоне в S5.
      const halted = await evaluate<boolean>(cdp, `window.drevoGame.isPaused`);
      check('заглушка: пауза останавливает экономику и Phaser', tick1 === tick0 && halted, `тик +${tick1 - tick0} мс`);
      await evaluate(cdp, `window.drevoPlatform.resume()`);
      await sleep(500);
      const tick2 = await evaluate<number>(cdp, `window.drevoGame.registry.get('session').state.lastTickAt`);
      const running = await evaluate<boolean>(cdp, `!window.drevoGame.isPaused`);
      check('заглушка: снятие паузы — игра идёт дальше', tick2 > tick1 && running, `тик +${tick2 - tick1} мс`);

      // Сворачивание вкладки (visibilitychange): stop, возвращение — start.
      const setVis = (v: string) =>
        evaluate(cdp, `Object.defineProperty(document, 'visibilityState', { value: '${v}', configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`);
      await setVis('hidden');
      await setVis('visible');
      calls = await evaluate<string[]>(cdp, `window.drevoPlatform.calls()`);
      check('заглушка: свернули и вернулись — stop, затем start', calls.slice(4).join(',') === 'pause,resume,stop,start', calls.slice(4).join(','));
      check('заглушка: в консоли нет ошибок', cdp.logs.length === 0, cdp.logs.join(' | '));
      await tab.close();
    }

    // 4. Разработка с ?platform=yandex и поддельным SDK: часы серверные, сдвиг виден в статусе.
    {
      const tab = await open(DEV, '?platform=yandex&ya_offset=' + H2 + '&ya_lang=tr&ya_delay=300', { extra: { '/sdk.js': FAKE } });
      const cdp = tab.cdp;
      await until(cdp, `window.drevoPlatform && window.drevoPlatform.status().gameplay.ready`, 20_000);
      const st = await evaluate<{ kind: string; lang: string; rawLang: string; clock: string; clockOffsetMs: number; initMs: number }>(cdp, `window.drevoPlatform.status()`);
      check(
        'Яндекс (разработка): статус — серверные часы, язык tr → en',
        st.kind === 'yandex' && st.clock === 'server' && Math.abs(st.clockOffsetMs - H2) < 1_000 && st.rawLang === 'tr' && st.lang === 'en',
        JSON.stringify(st),
      );
      check('Яндекс (разработка): init с задержкой учтён', st.initMs >= 250, `${st.initMs} мс`);
      await tab.close();
    }
  } finally {
    browser.kill();
    for (const c of servers) c();
  }
  for (const [name, ok, detail] of results) console.info(`${ok ? '✔' : '✖'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (results.some(([, ok]) => !ok)) process.exit(1);
}

await main();
