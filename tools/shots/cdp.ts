/**
 * Общее для проверок в браузере без окна: свой статический сервер для dist/, запуск Chromium
 * и минимальный клиент DevTools Protocol. Используют shoot.ts (скриншоты), save-check.ts (сохранения)
 * и platform-check.ts (платформа).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join } from 'node:path';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

export interface ServeOptions {
  /** Дополнительные файлы по адресу, например { '/sdk.js': 'tools/shots/fake-yandex-sdk.js' }. */
  extra?: Record<string, string>;
  /** Эти адреса отвечают 404 (проверка, что игра живёт без SDK). */
  missing?: string[];
}

export function serve(root: string, opts: ServeOptions = {}): Promise<{ port: number; close: () => void }> {
  const server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0] ?? '/');
    if (opts.missing?.includes(path)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('нет');
      return;
    }
    const extra = opts.extra?.[path];
    if (extra) {
      res.writeHead(200, { 'content-type': MIME[extname(extra)] ?? 'application/octet-stream' });
      res.end(readFileSync(extra));
      return;
    }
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

export interface Cdp {
  send(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>>;
  close(): void;
  readonly logs: string[];
}

/** Минимальный клиент DevTools Protocol на встроенном WebSocket (Node 22+). */
export async function connect(wsUrl: string): Promise<Cdp> {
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

export const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

export async function waitEndpoint(port: number): Promise<string> {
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

export interface Browser {
  readonly debugPort: number;
  readonly proc: ChildProcess;
  /** Новая вкладка с подключённым клиентом; Runtime и Page уже включены. */
  newTab(): Promise<{ cdp: Cdp; close: () => Promise<void> }>;
  kill(): void;
}

export async function launchChromium(chromium: string): Promise<Browser> {
  const libs = dirname(chromium);
  const env = {
    ...process.env,
    // Библиотеки chrome-aws-lambda лежат рядом с бинарником: aws/lib, а SwiftShader — строго в swiftshader/
    // (Chromium ищет его там сам; при другом имени папки WebGL нет и игра не запускается).
    LD_LIBRARY_PATH: [join(libs, 'aws/lib'), join(libs, 'swiftshader'), process.env.LD_LIBRARY_PATH ?? ''].join(':'),
  };
  const debugPort = 9300 + Math.floor(Math.random() * 500);
  // Флаг --screenshot с работающим WebGL зависает (бесконечный requestAnimationFrame не даёт
  // виртуальному времени кончиться), поэтому снимаем через DevTools Protocol.
  const browser = spawn(
    chromium,
    ['--headless', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--use-gl=swiftshader', '--ignore-gpu-blocklist', `--remote-debugging-port=${debugPort}`, 'about:blank'],
    { env, stdio: 'ignore' },
  );
  try {
    await waitEndpoint(debugPort);
  } catch (e) {
    browser.kill('SIGKILL');
    throw e;
  }
  return {
    debugPort,
    proc: browser,
    newTab: async () => {
      const target = (await (await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, { method: 'PUT' })).json()) as { id: string; webSocketDebuggerUrl: string };
      const cdp = await connect(target.webSocketDebuggerUrl);
      await cdp.send('Runtime.enable');
      await cdp.send('Page.enable');
      return {
        cdp,
        close: async () => {
          await cdp.send('Page.close');
          cdp.close();
          await fetch(`http://127.0.0.1:${debugPort}/json/close/${target.id}`).catch(() => undefined);
        },
      };
    },
    kill: () => browser.kill('SIGKILL'),
  };
}

/** Выполнить выражение в странице и вернуть значение (JSON-совместимое). */
export async function evaluate<T>(cdp: Cdp, expression: string): Promise<T> {
  const r = (await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })) as {
    result?: { value?: T };
    exceptionDetails?: { exception?: { description?: string }; text?: string };
  };
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? 'ошибка в странице');
  return r.result?.value as T;
}
