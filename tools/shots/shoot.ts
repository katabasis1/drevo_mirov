/**
 * Скриншоты сборки в разных окнах — проверка «без обрезки в любых пропорциях» (S2.2).
 *
 *   node tools/shots/shoot.ts <chromium> [папка-для-png] [имя-набора]
 *
 * Сборку берёт из dist/ (сначала `vite build --mode development`, чтобы работал ?layout=1).
 * Браузер — любой Chromium с headless-режимом. В Computer без npm: Chromium 92 из пакета
 * chrome-aws-lambda (см. AGENTS.md, раздел «Работа без npm»); WebGL рисует SwiftShader.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve } from 'node:path';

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

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

function serve(root: string): Promise<{ port: number; close: () => void }> {
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
    let file = join(root, path === '/' ? 'index.html' : path);
    if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((ok) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      ok({ port: typeof addr === 'object' && addr ? addr.port : 0, close: () => server.close() });
    });
  });
}

interface Cdp {
  send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  close(): void;
  readonly logs: string[];
}

/** Минимальный клиент DevTools Protocol на встроенном WebSocket (Node 22+). */
async function connect(wsUrl: string): Promise<Cdp> {
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((ok, fail) => {
    ws.addEventListener('open', () => ok());
    ws.addEventListener('error', () => fail(new Error(`Нет связи с ${wsUrl}`)));
  });
  let seq = 0;
  const pending = new Map<number, (m: Record<string, unknown>) => void>();
  const logs: string[] = [];
  ws.addEventListener('message', (ev: MessageEvent<string>) => {
    const m = JSON.parse(ev.data) as { id?: number; method?: string; params?: Record<string, any>; result?: Record<string, unknown>; error?: { message: string } };
    if (m.id !== undefined) {
      pending.get(m.id)?.(m.error ? { error: m.error.message } : (m.result ?? {}));
      pending.delete(m.id);
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params?.exceptionDetails;
      logs.push(`исключение: ${d?.exception?.description ?? d?.text}`);
    } else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params?.type)) {
      logs.push(`${m.params?.type}: ${(m.params?.args ?? []).map((a: { value?: unknown; description?: string }) => a.value ?? a.description).join(' ')}`);
    }
  });
  return {
    logs,
    send: (method, params = {}) =>
      new Promise((ok) => {
        const id = ++seq;
        pending.set(id, ok);
        ws.send(JSON.stringify({ id, method, params }));
      }),
    close: () => ws.close(),
  };
}

const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

async function waitEndpoint(port: number): Promise<string> {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return ((await r.json()) as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl;
    } catch {
      // браузер ещё запускается
    }
    await sleep(100);
  }
  throw new Error('Chromium не открыл порт отладки за 10 с');
}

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

  const libs = dirname(chromium);
  const env = {
    ...process.env,
    // Библиотеки chrome-aws-lambda лежат рядом с бинарником: aws/lib, а SwiftShader — строго в swiftshader/
    // (Chromium ищет его там сам; при другом имени папки WebGL нет и игра не запускается).
    LD_LIBRARY_PATH: [join(libs, 'aws/lib'), join(libs, 'swiftshader'), process.env.LD_LIBRARY_PATH ?? ''].join(':'),
  };
  const { port, close } = await serve(dist);
  const debugPort = 9300 + Math.floor(Math.random() * 500);
  // Флаг --screenshot с работающим WebGL зависает (бесконечный requestAnimationFrame не даёт
  // виртуальному времени кончиться), поэтому снимаем через DevTools Protocol.
  const browser = spawn(
    chromium,
    ['--headless', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--use-gl=swiftshader', '--ignore-gpu-blocklist', `--remote-debugging-port=${debugPort}`, 'about:blank'],
    { env, stdio: 'ignore' },
  );
  let failed = 0;
  try {
    await waitEndpoint(debugPort);
    for (const s of SHOTS) {
      const target = (await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json()) as { id: string; webSocketDebuggerUrl: string };
      const cdp = await connect(target.webSocketDebuggerUrl);
      const q = [query, s.safe ? `safe=${s.safe}` : ''].filter(Boolean).join('&');
      const png = join(outDir, `${s.name}-${s.w}x${s.h}@${s.dpr}.png`);
      await cdp.send('Runtime.enable');
      await cdp.send('Page.enable');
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
      await cdp.send('Page.close');
      cdp.close();
      await fetch(`http://127.0.0.1:${debugPort}/json/close/${target.id}`).catch(() => undefined);
    }
  } finally {
    browser.kill('SIGKILL');
    close();
  }
  if (failed > 0) process.exit(1);
}

await main();
