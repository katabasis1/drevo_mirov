/**
 * Проверка языка и шрифтов в настоящем браузере (S2.9).
 *
 *   node tools/shots/i18n-check.ts <chromium> [папка для снимков]
 *
 * Сама собирает разработку и релиз (для Яндекса, с поддельным /sdk.js) в out/.
 * - Заглушка без ?lang — русский; ?lang=en — английский: <html lang>, заголовок вкладки, тексты сцен.
 * - Релиз: язык из SDK (`ya_lang=en` у поддельного SDK; `be` → русский, `de` → английский).
 * - Шрифты Ruslan Display и Nunito загружены до первых текстов, тексты сцен нарисованы ими.
 * - Без файлов шрифтов игра всё равно запускается — на запасных, с одним предупреждением.
 * - В консоли нет ошибок.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate, launchChromium, serve, sleep, type Cdp } from './cdp.ts';

const FAKE = resolve('tools/shots/fake-yandex-sdk.js');
const PROD = resolve('out/check-yandex');
const DEV = resolve('out/check-dev');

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

/** Что видно на экране: тексты всех сцен (с вложенными) и их шрифты, язык страницы, загруженные шрифты. */
interface Seen {
  lang: string;
  title: string;
  texts: string[];
  families: string[];
  fonts: { ruslan: boolean; nunito: boolean };
}

// С S3.1 тексты лежат в контейнерах (кнопки, вкладки, панели): обходим дерево целиком,
// иначе с верхнего уровня видна одна строка «0/с» и готовность игры не наступает.
const SEEN = `(() => {
  const walk = (o) => (o.list ? [o, ...o.list.flatMap(walk)] : [o]);
  const objs = window.drevoGame ? window.drevoGame.scene.getScenes(true).flatMap((s) => s.children.list.flatMap(walk)) : [];
  const texts = objs.filter((o) => o.type === 'Text');
  return {
    lang: document.documentElement.lang,
    title: document.title,
    texts: texts.map((o) => o.text).filter((s) => s && !s.includes('css @')),
    families: [...new Set(texts.map((o) => o.style.fontFamily))],
    fonts: { ruslan: document.fonts.check('40px "Ruslan Display"'), nunito: document.fonts.check('900 20px "Nunito"') },
  };
})()`;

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

  const browser = await launchChromium(chromium);
  const servers: (() => void)[] = [];
  const open = async (root: string, query: string, opts: { extra?: Record<string, string>; missing?: string[]; w?: number; h?: number; init?: string } = {}) => {
    const srv = await serve(root, { ...(opts.extra ? { extra: opts.extra } : {}), ...(opts.missing ? { missing: opts.missing } : {}) });
    servers.push(srv.close);
    const tab = await browser.newTab();
    await tab.cdp.send('Emulation.setDeviceMetricsOverride', { width: opts.w ?? 390, height: opts.h ?? 844, deviceScaleFactor: 2, mobile: false });
    if (opts.init) await tab.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: opts.init });
    await tab.cdp.send('Page.navigate', { url: `http://127.0.0.1:${srv.port}/${query}` });
    return tab;
  };
  const shot = async (cdp: Cdp, name: string) => {
    const s = (await cdp.send('Page.captureScreenshot', { format: 'png' })) as { data?: string };
    if (s.data) writeFileSync(join(shotsDir, name), Buffer.from(s.data, 'base64'));
  };
  /** Дождаться мира и интерфейса (на экране есть вкладки). */
  const ready = (cdp: Cdp) => until(cdp, `window.drevoGame && window.drevoGame.scene.isActive('UI') && ${SEEN}.texts.length >= 3`, 25_000);
  const readyProd = (cdp: Cdp) => until(cdp, `window.__ya && window.__ya.calls.some((c) => c.name === 'ready')`, 25_000);

  try {
    // 1. Разработка, русский по умолчанию.
    {
      const tab = await open(DEV, '');
      await ready(tab.cdp);
      const s = await evaluate<Seen>(tab.cdp, SEEN);
      check('без ?lang: русский', s.lang === 'ru' && s.title === 'Древо миров' && s.texts.includes('Улучшения') && s.texts.includes('Берестяная светлица'), s.texts.join(' | '));
      check('шрифты загружены, тексты нарисованы ими', s.fonts.ruslan && s.fonts.nunito && s.families.every((f) => /Nunito|Ruslan/.test(f)), JSON.stringify(s.fonts) + ' ' + s.families.join(' / '));
      await shot(tab.cdp, 'i18n-ru-portrait.png');
      check('ru: в консоли нет ошибок и предупреждений', tab.cdp.logs.length === 0, tab.cdp.logs.join(' | '));
      await tab.close();
    }
    // 2. Разработка, ?lang=en: английский; экран загрузки тоже (снимок сразу).
    {
      const tab = await open(DEV, '?lang=en', { w: 1280, h: 720 });
      await ready(tab.cdp);
      const s = await evaluate<Seen>(tab.cdp, SEEN);
      const cyr = s.texts.filter((x) => /[А-Яа-яЁё]/.test(x));
      // С S3.1 помощники и улучшения в одном списке, вкладки подписаны только у выбранной:
      // вместо «Helpers» (панель S2.9) проверяем переведённое название яруса из контента.
      check('?lang=en: английский, ни одной русской строки', s.lang === 'en' && s.title === 'Tree of Worlds' && s.texts.includes('Upgrades') && s.texts.includes('Birch-bark Chamber') && cyr.length === 0, s.texts.join(' | '));
      await shot(tab.cdp, 'i18n-en-landscape.png');
      check('en: в консоли нет ошибок и предупреждений', tab.cdp.logs.length === 0, tab.cdp.logs.join(' | '));
      await tab.close();
    }
    // 3. Экран загрузки на английском. Он виден доли секунды, поэтому с самого начала страницы
    //    перехватываем рисование текста на canvas: так видно всё, что Phaser когда-либо нарисовал.
    {
      const init = `window.__drawn = new Set(); const f = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (s, ...a) { window.__drawn.add(String(s)); return f.call(this, s, ...a); };`;
      const tab = await open(DEV, '?lang=en', { init });
      await ready(tab.cdp);
      const all = await evaluate<string[]>(tab.cdp, `[...window.__drawn]`);
      check('экран загрузки по-английски', all.includes('The Tree is waking up…') && all.includes('Tree of Worlds') && !all.some((x) => /[А-Яа-яЁё]/.test(x)), all.join(' | '));
      await tab.close();
    }
    // 4. Релиз: язык из SDK.
    for (const [ya, want] of [['en', 'en'], ['be', 'ru'], ['de', 'en'], ['ru', 'ru']] as const) {
      const tab = await open(PROD, `?ya_lang=${ya}`, { extra: { '/sdk.js': FAKE } });
      const up = await readyProd(tab.cdp);
      const s = await evaluate<{ lang: string; title: string }>(tab.cdp, `({ lang: document.documentElement.lang, title: document.title })`);
      check(`релиз: SDK ${ya} → ${want}`, up && s.lang === want, `${s.lang} / ${s.title}`);
      if (tab.cdp.logs.length) check(`релиз ${ya}: консоль чистая`, false, tab.cdp.logs.join(' | '));
      await tab.close();
    }
    // 5. Нет файлов шрифтов — игра запускается на запасных, одно предупреждение.
    {
      const tab = await open(DEV, '', { missing: ['/fonts/nunito.woff', '/fonts/ruslan-display.woff'] });
      const up = await ready(tab.cdp);
      const warns = tab.cdp.logs.filter((l) => l.includes('шрифты'));
      const other = tab.cdp.logs.filter((l) => !l.includes('шрифты') && !/Failed to load resource|404|OTS parsing/.test(l));
      check('без файлов шрифтов игра запускается, одно предупреждение', up && warns.length === 1 && other.length === 0, `запуск ${up}; ${tab.cdp.logs.join(' | ')}`);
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
