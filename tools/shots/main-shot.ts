/**
 * Снимки главного экрана для сравнения с макетом (S3.2): новичок и «середина главы 1».
 *
 *   node tools/shots/main-shot.ts <chromium> <папка-для-png> [окна через запятую или пробел]
 *
 * Окна: phone (390×844), phone-se (360×640), land (844×390), laptop (1366×768), fullhd (1920×1080),
 * tablet (768×1024).
 * Сборку берёт из dist/. «Середина главы» — состояние, подставленное через window.drevoGame.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchChromium, serve, sleep } from './cdp.ts';

const VIEWS: Record<string, { w: number; h: number; dpr: number }> = {
  phone: { w: 390, h: 844, dpr: 2 },
  'phone-se': { w: 360, h: 640, dpr: 2 },
  land: { w: 844, h: 390, dpr: 2 },
  laptop: { w: 1366, h: 768, dpr: 1 },
  fullhd: { w: 1920, h: 1080, dpr: 1 },
  tablet: { w: 768, h: 1024, dpr: 1 },
};

/**
 * Середина главы 1: второй ярус, несколько генераторов, ресурсы как на макете.
 * Новая игра хранит только полученные ресурсы (resources = {}), поэтому ресурсы — через
 * drevoDebug.grant (он есть в сборке для разработки), а уровни — прямо в состоянии.
 */
const MID = `(() => { const d = window.drevoDebug;
  if (!d) throw new Error('нет drevoDebug: нужна сборка vite build --mode development');
  d.grant('zhiva', 1240); d.grant('skazy', 64); d.grant('dary', 37); d.grant('samocvety', 15);
  const s = window.drevoGame.registry.get('session').state;
  Object.assign(s.levels, { svetlyachok: 13, rodnichok: 7, luchik: 2 });
  if (s.tiers < 2) d.tier();
  return 'ok'; })()`;

const PROBE = `(() => { const g = window.drevoGame; return JSON.stringify({ frame: g?.loop?.frame ?? 0,
  scenes: g ? g.scene.getScenes(true).map((s) => s.sys.settings.key) : [] }); })()`;

async function main(): Promise<void> {
  const chromium = resolve(process.argv[2] ?? 'chromium');
  const outDir = resolve(process.argv[3] ?? 'out/main');
  // Окна — через запятую или пробел: `laptop,phone` и `laptop phone` одинаковы.
  const names = (process.argv.slice(4).join(',') || 'phone').split(',').filter(Boolean);
  mkdirSync(outDir, { recursive: true });
  const dist = resolve('dist');
  if (!existsSync(join(dist, 'index.html'))) throw new Error('Нет dist/index.html: сначала vite build');
  const { port, close } = await serve(dist);
  const browser = await launchChromium(chromium);
  try {
    for (const name of names) {
      const v = VIEWS[name];
      if (!v) throw new Error(`нет окна ${name}`);
      for (const preset of ['new', 'mid'] as const) {
        const tab = await browser.newTab();
        const cdp = tab.cdp;
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: v.w, height: v.h, deviceScaleFactor: v.dpr, mobile: false });
        // Каждый снимок — с чистого сохранения: игра не знает ?fresh=1, и без очистки «середина
        // главы» ложилась поверх прошлой (Жива копилась от окна к окну: 1,39K → 3,67K → 6,2K).
        await cdp.send('Storage.clearDataForOrigin', { origin: `http://127.0.0.1:${port}`, storageTypes: 'all' });
        await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/?fresh=1` });
        for (let i = 0; i < 80; i++) {
          await sleep(250);
          const r = (await cdp.send('Runtime.evaluate', { expression: PROBE, returnByValue: true })) as { result?: { value?: string } };
          const st = JSON.parse(r.result?.value ?? '{"scenes":[],"frame":0}') as { scenes: string[]; frame: number };
          if (st.scenes.includes('UI') && st.frame > 10) break;
        }
        if (preset === 'mid') {
          const r = (await cdp.send('Runtime.evaluate', { expression: MID, returnByValue: true })) as {
            exceptionDetails?: { exception?: { description?: string } };
          };
          if (r.exceptionDetails) throw new Error(`середина главы: ${r.exceptionDetails.exception?.description ?? 'ошибка'}`);
        }
        await sleep(1500);
        const shot = (await cdp.send('Page.captureScreenshot', { format: 'png' })) as { data?: string };
        const png = join(outDir, `${name}-${preset}.png`);
        if (shot.data) writeFileSync(png, Buffer.from(shot.data, 'base64'));
        console.info(`${shot.data ? '✔' : '✖'} ${png}`);
        for (const l of cdp.logs) console.error(`   ${l}`);
        await tab.close();
      }
    }
  } finally {
    browser.kill();
    close();
  }
}

await main();
