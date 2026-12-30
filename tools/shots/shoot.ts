/**
 * Скриншоты сборки в разных окнах — проверка «без обрезки в любых пропорциях» (S2.2).
 *
 *   node tools/shots/shoot.ts <chromium> [папка-для-png] [имя-набора]
 *
 * Сборку берёт из dist/ (сначала `vite build --mode development`, чтобы работал ?layout=1).
 * Браузер — любой Chromium с headless-режимом. В Computer без npm: Chromium 92 из пакета
 * chrome-aws-lambda (см. AGENTS.md, раздел «Работа без npm»); WebGL рисует SwiftShader.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchChromium, serve, sleep } from './cdp.ts';

interface Shot {
  readonly name: string;
  readonly w: number;
  readonly h: number;
  readonly dpr: number;
  /** Безопасные отступы «телефона с вырезом»: верх,право,низ,лево (CSS px). */
  readonly safe?: string;
}

/** 8 окон: телефоны в портрете и ландшафте, планшет, квадрат, ноутбук, широкий монитор. */
export const SHOTS: readonly Shot[] = [
  { name: 'phone-se', w: 360, h: 640, dpr: 2 },
  { name: 'phone-notch', w: 390, h: 844, dpr: 3, safe: '47,0,34,0' },
  { name: 'phone-land', w: 844, h: 390, dpr: 3, safe: '0,47,21,47' },
  { name: 'tablet', w: 768, h: 1024, dpr: 2 },
  { name: 'square', w: 700, h: 700, dpr: 1 },
  { name: 'tablet-land', w: 1024, h: 768, dpr: 2 },
  { name: 'laptop', w: 1366, h: 768, dpr: 1 },
  { name: 'ultrawide', w: 2560, h: 1080, dpr: 1 },
];

/** Состояние игры после загрузки: сцены, кадры, число холстов. */
const PROBE = `(() => { const g = window.drevoGame; return JSON.stringify({
  canvas: document.querySelectorAll('canvas').length,
  webgl: g?.renderer?.type === 2, frame: g?.loop?.frame ?? 0,
  scenes: g ? g.scene.getScenes(true).map((s) => s.sys.settings.key) : [],
  canvasCss: (() => { const c = document.querySelector('canvas'); return c ? [c.clientWidth, c.clientHeight, c.width, c.height] : null; })(),
  scroll: [window.scrollX, window.scrollY],
}); })()`;

async function main(): Promise<void> {
  const chromium = resolve(process.argv[2] ?? 'chromium');
  const outDir = resolve(process.argv[3] ?? 'out/shots');
  const query = process.argv[4] ?? 'layout=1';
  mkdirSync(outDir, { recursive: true });
  const dist = resolve('dist');
  if (!existsSync(join(dist, 'index.html'))) throw new Error('Нет dist/index.html: сначала vite build --mode development');

  const { port, close } = await serve(dist);
  const browser = await launchChromium(chromium);
  let failed = 0;
  try {
    for (const s of SHOTS) {
      const tab = await browser.newTab();
      const cdp = tab.cdp;
      const q = [query, s.safe ? `safe=${s.safe}` : ''].filter(Boolean).join('&');
      const png = join(outDir, `${s.name}-${s.w}x${s.h}@${s.dpr}.png`);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: s.w, height: s.h, deviceScaleFactor: s.dpr, mobile: false });
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/?${q}` });
      // Ждём, пока запустятся World и UI и пройдёт несколько кадров (SwiftShader даёт ~30 к/с).
      let state: { scenes: string[]; frame: number } = { scenes: [], frame: 0 };
      let raw = '';
      for (let i = 0; i < 60; i++) {
        await sleep(250);
        const r = (await cdp.send('Runtime.evaluate', { expression: PROBE, returnByValue: true })) as { result?: { value?: string } };
        raw = r.result?.value ?? '';
        if (raw) state = JSON.parse(raw) as typeof state;
        if (state.scenes.includes('UI') && state.frame > 10) break;
      }
      const shot = (await cdp.send('Page.captureScreenshot', { format: 'png' })) as { data?: string };
      if (shot.data) writeFileSync(png, Buffer.from(shot.data, 'base64'));
      const ok = Boolean(shot.data) && state.scenes.includes('UI') && cdp.logs.length === 0;
      if (!ok) failed++;
      console.info(`${ok ? '✔' : '✖'} ${s.name} ${s.w}×${s.h}@${s.dpr}${s.safe ? ` safe=${s.safe}` : ''} ${raw}`);
      for (const l of cdp.logs) console.error(`   ${l}`);
      await tab.close();
    }
  } finally {
    browser.kill();
    close();
  }
  if (failed > 0) process.exit(1);
}

await main();
