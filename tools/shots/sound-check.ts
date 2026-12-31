/**
 * Проверка звука в настоящем браузере (S3.3).
 *
 *   node tools/shots/sound-check.ts <chromium>
 *
 * Сама собирает разработку и релиз в out/. В разработке открывает демо `?juice=1` с поддельным
 * SDK Яндекса и слушает выход через `drevoSound.level()` (анализатор на общей громкости):
 *
 * - до касания контекста нет, причина тишины `locked`;
 * - настоящее касание мышью (DevTools Protocol) открывает звук, тема «Сердце» отрендерилась
 *   в потоке и звучит, эффекты касаний играют;
 * - фоновая вкладка (`visibilitychange` → hidden): на выходе тишина, контекст уснул, эффекты
 *   не играют; вернулись — звук сам, без касания; то же для потери фокуса и паузы платформы
 *   (`game_api_pause`, как при рекламе);
 * - смена темы идёт плавно (две дорожки на переходе, потом одна), выключение музыки и
 *   эффектов в настройках, 60 касаний подряд без ошибок и с ограничением голосов;
 * - в консоли нет ошибок; в релизе нет `drevoSound`.
 *
 * В Computer кадр 300–500 мс, но звук живёт на звуковом потоке, а не по кадрам: проверки
 * ждут по часам, а не кадрами.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate, launchChromium, serve, sleep, type Cdp } from './cdp.ts';

const FAKE = resolve('tools/shots/fake-yandex-sdk.js');
const PROD = resolve('out/sound-yandex');
const DEV = resolve('out/sound-dev');
/** Тише этого на выходе — тишина (RMS). Музыка и эффекты дают 0,01…0,3. */
const SILENT = 1e-4;

interface Status {
  context: string;
  silent: boolean;
  reasons: string[];
  settings: { sound: boolean; music: boolean };
  master: number;
  voices: number;
  played: number;
  skipped: { silent: number; gap: number; voices: number };
  music: { wanted: string | null; current: string | null; tracks: { id: string; gain: number; rising: boolean }[]; ready: string[] };
  suspends: number;
  resumes: number;
  errors: number;
}

const fmt = (x: number): string => x.toExponential(1);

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

const status = (cdp: Cdp): Promise<Status> => evaluate<Status>(cdp, 'window.drevoSound.status()');
const listen = (cdp: Cdp, ms: number): Promise<number> => evaluate<number>(cdp, `window.drevoSound.listen(${ms})`);

async function tapAt(cdp: Cdp, p: { x: number; y: number }): Promise<void> {
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'] as const) {
    await cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
    if (type === 'mousePressed') await sleep(80);
  }
}

/** Вкладка уходит в фон и возвращается: подменяем visibilityState и шлём событие, как браузер. */
const visibility = (cdp: Cdp, hidden: boolean): Promise<unknown> =>
  evaluate(
    cdp,
    `Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => '${hidden ? 'hidden' : 'visible'}' });
     Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${hidden} });
     document.dispatchEvent(new Event('visibilitychange')); true`,
  );

async function main(): Promise<void> {
  const chromium = resolve(process.argv[2] ?? 'chromium');
  build(PROD, 'production');
  build(DEV, 'development');
  const results: [string, boolean, string][] = [];
  const check = (name: string, ok: boolean, detail = ''): void => {
    results.push([name, ok, detail]);
    console.info(`${ok ? '✔' : '✖'} ${name}${detail ? ` — ${detail}` : ''}`);
  };

  const js = readdirSync(join(PROD, 'assets'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(PROD, 'assets', f), 'utf8'))
    .join('\n');
  check('релиз: консоли звука нет', js.length > 0 && !js.includes('drevoSound'));
  check('релиз: поток для музыки собран отдельным файлом', readdirSync(join(PROD, 'assets')).some((f) => /music-worker.*\.js$/.test(f)));

  const browser = await launchChromium(chromium);
  const srv = await serve(DEV, { extra: { '/sdk.js': FAKE } });
  try {
    const tab = await browser.newTab();
    const cdp = tab.cdp;
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    // В безголовом режиме у страницы нет фокуса: без этого игра честно молчит по причине blur.
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${srv.port}/?juice=1&platform=yandex` });
    const up = await until(cdp, `window.drevoSound && window.drevoJuice && window.drevoJuice.ready && window.drevoJuice.at('heart')`, 30_000);
    check('демо открылось', up);
    if (!up) return;

    // 1. До касания.
    let st = await status(cdp);
    check('до касания: контекста нет, причина locked', st.context === 'none' && st.reasons.includes('locked'), `${st.context} [${st.reasons}]`);
    check('до касания: эффект не играет', (await evaluate<number | null>(cdp, `window.drevoSound.play('tap')`)) === null);

    // 2. Касание открывает звук.
    const heart = await evaluate<{ x: number; y: number }>(cdp, `window.drevoJuice.at('heart')`);
    await tapAt(cdp, heart);
    const running = await until(cdp, `window.drevoSound.status().context === 'running' && window.drevoSound.status().reasons.length === 0`, 3000);
    st = await status(cdp);
    check('касание открывает звук', running, `${st.context} [${st.reasons}]`);
    check('касание сыграло эффект', st.played >= 1, `сыграно ${st.played}`);
    const ready = await until(cdp, `window.drevoSound.status().music.ready.includes('heart')`, 60_000);
    check('тема «Сердце» отрендерилась', ready);
    await until(cdp, `(() => { const t = window.drevoSound.status().music.tracks; return t.length === 1 && t[0].gain > 0.99; })()`, 8000);
    const musicLevel = await listen(cdp, 800);
    check('музыка звучит на выходе', musicLevel > 1e-3, `RMS ${fmt(musicLevel)}`);

    // 3. Фоновая вкладка.
    await visibility(cdp, true);
    await sleep(250);
    st = await status(cdp);
    const hiddenLevel = await evaluate<number>(cdp, 'window.drevoSound.level()');
    check('фон: причина hidden, общая громкость 0', st.reasons.includes('hidden') && st.master === 0, `[${st.reasons}] ${st.master}`);
    check('фон: на выходе тишина', hiddenLevel < SILENT, `RMS ${fmt(hiddenLevel)}`);
    check('фон: контекст уснул', st.context === 'suspended' && st.suspends >= 1, `${st.context}, усыплений ${st.suspends}`);
    check('фон: эффекты не играют', (await evaluate<number | null>(cdp, `window.drevoSound.play('reward')`)) === null);
    await sleep(1000);
    check('фон: тишина держится', (await evaluate<number>(cdp, 'window.drevoSound.level()')) < SILENT);
    await visibility(cdp, false);
    const back = await until(cdp, `window.drevoSound.status().context === 'running' && window.drevoSound.status().reasons.length === 0`, 3000);
    const backLevel = await listen(cdp, 800);
    check('вернулись: звук сам, без касания', back && backLevel > 1e-3, `RMS ${fmt(backLevel)}`);

    // 4. Потеря фокуса и пауза платформы (реклама).
    await evaluate(cdp, `window.dispatchEvent(new Event('blur')); true`);
    await sleep(250);
    st = await status(cdp);
    check('нет фокуса: тишина', st.reasons.includes('blur') && (await evaluate<number>(cdp, 'window.drevoSound.level()')) < SILENT, `[${st.reasons}]`);
    await evaluate(cdp, `window.dispatchEvent(new Event('focus')); true`);
    check('фокус вернулся: звук', await until(cdp, `window.drevoSound.status().reasons.length === 0`, 2000));
    const hasYa = await evaluate<boolean>(cdp, `Boolean(window.__ya)`);
    if (hasYa) {
      await evaluate(cdp, `window.__ya.fire('game_api_pause'); true`);
      await sleep(250);
      st = await status(cdp);
      check('реклама (game_api_pause): тишина', st.reasons.includes('pause') && (await evaluate<number>(cdp, 'window.drevoSound.level()')) < SILENT, `[${st.reasons}]`);
      await evaluate(cdp, `window.__ya.fire('game_api_resume'); true`);
      check('реклама закончилась: звук', await until(cdp, `window.drevoSound.status().reasons.length === 0`, 2000));
    } else check('поддельный SDK подключён', false);

    // 5. Смена темы, настройки, нагрузка.
    await until(cdp, `window.drevoSound.status().music.tracks.every((t) => t.gain > 0.99)`, 4000);
    await evaluate(cdp, `window.drevoSound.music('dusk'); true`);
    const both = await until(cdp, `(() => { const t = window.drevoSound.status().music.tracks; return t.length === 2 && t.every((x) => x.gain > 0.05); })()`, 60_000);
    check('смена темы: на переходе звучат обе', both);
    const crossed = await until(cdp, `(() => { const t = window.drevoSound.status().music.tracks; return t.length === 1 && t[0].id === 'dusk' && t[0].gain > 0.99; })()`, 8000);
    check('смена темы: осталась одна новая', crossed, JSON.stringify((await status(cdp)).music.tracks));
    await evaluate(cdp, `window.drevoSound.set({ music: false }); true`);
    const musicOff = await until(cdp, `window.drevoSound.status().music.tracks.length === 0`, 6000);
    check('музыка выключается в настройках', musicOff);
    const before = (await status(cdp)).played;
    for (let i = 0; i < 60; i++) {
      await tapAt(cdp, heart);
      if (i % 20 === 0) await sleep(30);
    }
    st = await status(cdp);
    check('60 касаний: без ошибок, голосов не больше 12', st.errors === 0 && st.voices <= 12 && st.played > before, `сыграно ${st.played - before}, голосов ${st.voices}, пропущено ${JSON.stringify(st.skipped)}`);
    await evaluate(cdp, `window.drevoSound.set({ sound: false }); true`);
    check('эффекты выключаются в настройках', (await evaluate<number | null>(cdp, `window.drevoSound.play('tap')`)) === null);
    await sleep(500);
    const off = await evaluate<number>(cdp, 'window.drevoSound.level()');
    check('всё выключено: на выходе тишина', off < SILENT, `RMS ${fmt(off)}`);
    // Предупреждения движка звука («[drevo] звук: …») — тоже провал: поток не создался и т. п.
    const problems = cdp.logs.filter((l) => !l.startsWith('warning') || l.includes('звук'));
    check('в консоли нет ошибок звука', problems.length === 0, problems.slice(0, 3).join(' | '));
    check('движок без ошибок', (await status(cdp)).errors === 0);
    await tab.close();
  } finally {
    srv.close();
    browser.kill();
  }
  const failed = results.filter((r) => !r[1]).length;
  console.info(`\n${results.length - failed}/${results.length} проверок прошло`);
  if (failed > 0) process.exitCode = 1;
}

await main();
