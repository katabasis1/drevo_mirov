/**
 * Проверка отладочной панели в настоящем браузере (S2.8).
 *
 *   node tools/shots/debug-check.ts <chromium> [папка для снимков]
 *
 * Сама собирает две версии в out/: разработку и релиз (для Яндекса, с поддельным /sdk.js).
 * Разработка с ?debug=1: панель есть, FPS считается, валюты начисляются, ускорение ×10 и ×100
 * действительно ускоряет экономику, пропуск времени даёт доход в отсутствие, ярус +1, экспорт,
 * сброс (двойным нажатием), импорт, пауза заглушки, ошибок в консоли нет. Без ?debug=1 панели нет.
 * Релиз: ни панели, ни консолей, ни их следов в собранном коде.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate, launchChromium, serve, sleep, type Cdp } from './cdp.ts';

const FAKE = resolve('tools/shots/fake-yandex-sdk.js');
const PROD = resolve('out/check-yandex');
const DEV = resolve('out/check-dev');
/** Следы отладки, которых не должно быть в релизе. */
const TRACES = ['drevo-debug', 'drevoDebug', 'drevoSave', 'drevoPlatform', 'drevoGame', 'Отладка', 'TimeWarp', 'drevoKit', 'KitScene'];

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

/** Нажать кнопку панели по надписи (в строке data-res, если задана). */
const click = (cdp: Cdp, label: string, res?: string) =>
  evaluate<boolean>(
    cdp,
    `(() => { const scope = document.querySelector('#drevo-debug${res ? ` [data-res="${res}"]` : ''}');
      const b = scope && [...scope.querySelectorAll('button')].find((x) => x.textContent === ${JSON.stringify(label)});
      if (b) b.click(); return Boolean(b); })()`,
  );

const STATE = `window.drevoGame.registry.get('session').state`;

/**
 * Сколько игровых секунд прошло за ms реального времени. Замер — в самом кадре: слушатель
 * PRE_STEP, подписанный после экономики (main.ts), запоминает playSeconds и Date.now() сразу
 * после её шага. Так в замер не попадает ни долгий кадр (по performance.now() в момент
 * замера после «+1M» выходило 0,25), ни разница между меткой кадра rAF и часами игры
 * (по loop.time и loop.now при кадрах 300–500 мс выходило 1,43 и 1,20).
 */
async function pace(cdp: Cdp, ms: number): Promise<number> {
  await evaluate(
    cdp,
    `(() => { if ('__pace' in window) return; window.__pace = null;
      window.drevoGame.events.on('prestep', () => { window.__pace = [${STATE}.playSeconds, Date.now()]; }); })()`,
  );
  const read = `window.__pace`;
  // Первая пара — только из кадра, не из момента подписки.
  await until(cdp, `window.__pace !== null`, 10_000);
  const a = await evaluate<[number, number]>(cdp, read);
  await sleep(ms);
  let b = await evaluate<[number, number]>(cdp, read);
  // Нужен хотя бы один новый кадр, иначе делить не на что.
  for (let i = 0; i < 20 && b[1] === a[1]; i++) {
    await sleep(200);
    b = await evaluate<[number, number]>(cdp, read);
  }
  return (b[0] - a[0]) / ((b[1] - a[1]) / 1000);
}

async function main(): Promise<void> {
  const chromium = resolve(process.argv[2] ?? 'chromium');
  const shotsDir = resolve(process.argv[3] ?? 'out/shots');
  mkdirSync(shotsDir, { recursive: true });
  build(PROD, 'production');
  build(DEV, 'development');
  const results: [string, boolean, string][] = [];
  const check = (name: string, ok: boolean, detail = ''): void => {
    results.push([name, ok, detail]);
  };

  // Релиз: следов отладки нет даже в тексте собранного кода.
  const js = readdirSync(join(PROD, 'assets'))
    .filter((f) => f.startsWith('index') && f.endsWith('.js'))
    .map((f) => readFileSync(join(PROD, 'assets', f), 'utf8'))
    .join('\n');
  const found = TRACES.filter((w) => js.includes(w));
  check('релиз: в собранном коде нет следов отладки', js.length > 0 && found.length === 0, found.join(', '));

  const browser = await launchChromium(chromium);
  const servers: (() => void)[] = [];
  const open = async (root: string, query: string, w: number, h: number, extra: Record<string, string> = {}) => {
    const srv = await serve(root, { extra });
    servers.push(srv.close);
    const tab = await browser.newTab();
    await tab.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false });
    await tab.cdp.send('Page.navigate', { url: `http://127.0.0.1:${srv.port}/${query}` });
    return tab;
  };
  const shot = async (cdp: Cdp, name: string) => {
    const s = (await cdp.send('Page.captureScreenshot', { format: 'png' })) as { data?: string };
    if (s.data) writeFileSync(join(shotsDir, name), Buffer.from(s.data, 'base64'));
  };

  try {
    // 1. Разработка, ?debug=1, телефон в портрете.
    {
      const tab = await open(DEV, '?debug=1', 390, 844);
      const cdp = tab.cdp;
      const up = await until(cdp, `document.querySelector('#drevo-debug') && window.drevoGame && window.drevoGame.loop.actualFps > 1`, 20_000);
      // Счётчику нужно несколько кадров, а кадр в Computer бывает и 500 мс: ждём саму строку, а не 1 с.
      await until(cdp, `/^FPS [1-9]/.test(document.querySelector('#drevo-debug .fps').textContent)`, 10_000);
      const head = await evaluate<string>(cdp, `document.querySelector('#drevo-debug .fps').textContent`);
      check('?debug=1: панель открыта, FPS считается', up && /^FPS [1-9]\d* · \d+\/\d+ мс · ×1$/.test(head), head);

      // Валюты
      const okBtn = (await click(cdp, '+1M', 'zhiva')) && (await click(cdp, '+1K', 'samocvety'));
      const res = await evaluate<Record<string, string>>(cdp, `window.drevoDebug.info().resources`);
      check('валюты: +1M Живы и +1K Самоцветов', okBtn && Number(res['zhiva']) >= 1e6 && Number(res['samocvety']) >= 1e3, JSON.stringify(res));

      // Ускорение: экономика с генераторами, затем ×1, ×10, ×100.
      await evaluate(cdp, `${STATE}.levels.svetlyachok = 10`);
      const p1 = await pace(cdp, 3_000);
      await click(cdp, '×10');
      const p10 = await pace(cdp, 1_500);
      await click(cdp, '×100');
      const p100 = await pace(cdp, 1_500);
      const fps = await evaluate<number>(cdp, `window.drevoDebug.info().fps`);
      await shot(cdp, 'debug-portrait.png');
      await click(cdp, '×1');
      const pBack = await pace(cdp, 3_000);
      const off = await evaluate<unknown>(cdp, `window.drevoSave.offline()`);
      check('×1: игра идёт в реальном темпе', Math.abs(p1 - 1) < 0.15, p1.toFixed(2));
      check('×10: экономика в 10 раз быстрее', p10 > 8.5 && p10 < 11, p10.toFixed(2));
      // Кадры в браузере без видеокарты медленные (~300 мс) — время всё равно досчитывается целиком.
      check('×100: экономика в 100 раз быстрее, доход в отсутствие не включается', p100 > 85 && p100 < 110 && off === null, `${p100.toFixed(1)} при ${fps} FPS`);
      check('×1 после ускорения: обычный темп', Math.abs(pBack - 1) < 0.15, pBack.toFixed(2));

      // Пропуск времени: +1 ч → окно «Пока вас не было» с часом отсутствия.
      await click(cdp, '+1 ч');
      await until(cdp, `window.drevoSave.offline()`, 3_000);
      const rep = await evaluate<{ awaySeconds: number; worthShowing: boolean } | null>(cdp, `window.drevoSave.offline()`);
      check('+1 ч: начислен доход в отсутствие за час', rep !== null && Math.abs(rep.awaySeconds - 3600) < 2 && rep.worthShowing, JSON.stringify(rep));

      // Ярус +1
      await click(cdp, 'Ярус +1');
      const tiers = await evaluate<number>(cdp, `${STATE}.tiers`);
      check('Ярус +1', tiers === 2, String(tiers));

      // Экспорт → сброс двойным нажатием → импорт.
      await click(cdp, 'Экспорт');
      const code = await evaluate<string>(cdp, `document.querySelector('#drevo-debug textarea').value`);
      await click(cdp, 'Сброс');
      const afterOne = await evaluate<number>(cdp, `${STATE}.tiers`);
      await click(cdp, 'Точно?');
      const afterTwo = await evaluate<[number, string, number]>(cdp, `[${STATE}.tiers, window.drevoDebug.info().resources.zhiva, window.drevoDebug.info().speed]`);
      check('сброс: первое нажатие только спрашивает, второе стирает', afterOne === 2 && afterTwo[0] === 1 && Number(afterTwo[1]) < 1 && afterTwo[2] === 1, `${afterOne} → ${afterTwo.join('/')}`);
      await evaluate(cdp, `document.querySelector('#drevo-debug textarea').value = ${JSON.stringify(code)}`);
      await click(cdp, 'Импорт');
      const back = await evaluate<[number, string, string]>(cdp, `[${STATE}.tiers, window.drevoDebug.info().resources.zhiva, document.querySelector('#drevo-debug .msg').textContent]`);
      check('экспорт и импорт: прогресс вернулся', code.startsWith('DREVO1.') && back[0] === 2 && Number(back[1]) >= 1e6, `${back[0]} / ${back[1]} / ${back[2]}`);

      // Пауза заглушки из панели.
      await click(cdp, 'Пауза');
      await sleep(300);
      const paused = await evaluate<[boolean, string]>(cdp, `[window.drevoGame.isPaused, document.querySelector('#drevo-debug').textContent]`);
      await click(cdp, 'Продолжить');
      await sleep(300);
      const running = await evaluate<boolean>(cdp, `!window.drevoGame.isPaused`);
      check('платформа: пауза и продолжение из панели, статус виден', paused[0] && running && paused[1].includes('mock · ru'), '');

      // Свернуть панель — касание по заголовку.
      await evaluate(cdp, `document.querySelector('#drevo-debug .hd').click()`);
      const min = await evaluate<boolean>(cdp, `document.querySelector('#drevo-debug').classList.contains('min')`);
      check('панель сворачивается по заголовку', min, '');
      check('?debug=1: в консоли нет ошибок', cdp.logs.length === 0, cdp.logs.join(' | '));
      await tab.close();
    }

    // 2. Разработка без ?debug=1: панели нет, но консоль drevoDebug есть. Ландшафт — снимок.
    {
      const tab = await open(DEV, '', 1280, 720);
      const cdp = tab.cdp;
      await until(cdp, `window.drevoDebug && window.drevoGame && window.drevoGame.loop.actualFps > 1`, 20_000);
      const none = await evaluate<boolean>(cdp, `document.querySelector('#drevo-debug') === null`);
      const shown = await evaluate<boolean>(cdp, `window.drevoDebug.panel(true)`);
      await sleep(600);
      await shot(cdp, 'debug-landscape.png');
      check('без ?debug=1 панели нет; drevoDebug.panel() её открывает', none && shown, '');
      check('без ?debug=1: в консоли нет ошибок', cdp.logs.length === 0, cdp.logs.join(' | '));
      await tab.close();
    }

    // 3. Релиз (сборка для Яндекса) с ?debug=1: ничего отладочного.
    {
      const tab = await open(PROD, '?debug=1', 390, 844, { '/sdk.js': FAKE });
      const cdp = tab.cdp;
      const up = await until(cdp, `window.__ya && window.__ya.calls.some((c) => c.name === 'ready')`, 20_000);
      const leaks = await evaluate<string[]>(
        cdp,
        `['drevoDebug', 'drevoSave', 'drevoPlatform', 'drevoGame'].filter((k) => k in window).concat(document.querySelector('#drevo-debug') ? ['#drevo-debug'] : [])`,
      );
      check('релиз с ?debug=1: игра запущена, панели и консолей нет', up && leaks.length === 0, leaks.join(', '));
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
