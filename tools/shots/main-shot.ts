/**
 * Снимки главного экрана для сравнения с макетом (S3.2): новичок и «середина главы 1».
 *
 *   node tools/shots/main-shot.ts <chromium> <папка-для-png> [окна через запятую]
 *
 * Окна: phone (390×844), phone-se (360×640), land (844×390), laptop (1366×768), tablet (768×1024).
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
  tablet: { w: 768, h: 1024, dpr: 1 },
};

/** Середина главы 1: три яруса, несколько генераторов, ресурсы как на макете. */
const MID = `(() => { const s = window.drevoGame.registry.get('session').state;
  const N = s.resources.zhiva.constructor;
  Object.assign(s.resources, { zhiva: N.from(1240), skazy: N.from(64), dary: N.from(37), samocvety: N.from(15) });
  Object.assign(s.levels, { svetlyachok: 13, rodnichok: 7, luchik: 2 });
  s.tiers = 2; return 'ok'; })()`;

const PROBE = `(() => { const g = window.drevoGame; return JSON.stringify({ frame: g?.loop?.frame ?? 0,
  scenes: g ? g.scene.getScenes(true).map((s) => s.sys.settings.key) : [] }); })()`;

async function main(): Promise<void> {
  const chromium = resolve(process.argv[2] ?? 'chromium');
  const outDir = resolve(process.argv[3] ?? 'out/main');
  const names = (process.argv[4] ?? 'phone').split(',');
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
        await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/?fresh=1` });
        for (let i = 0; i < 80; i++) {
          await sleep(250);
          const r = (await cdp.send('Runtime.evaluate', { expression: PROBE, returnByValue: true })) as { result?: { value?: string } };
          const st = JSON.parse(r.result?.value ?? '{"scenes":[],"frame":0}') as { scenes: string[]; frame: number };
          if (st.scenes.includes('UI') && st.frame > 10) break;
        }
        if (preset === 'mid') {
          await cdp.send('Runtime.evaluate', { expression: MID, returnByValue: true });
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
