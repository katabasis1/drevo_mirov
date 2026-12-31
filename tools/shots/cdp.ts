/**
 * Общее для проверок в браузере без окна: свой статический сервер для dist/, запуск Chromium
 * и минимальный клиент DevTools Protocol. Используют shoot.ts (скриншоты), save-check.ts (сохранения)
 * и platform-check.ts (платформа).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect as tcpConnect } from 'node:net';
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

/**
 * WebSocket поверх TCP, без сжатия — только то, что нужно для DevTools: текст, продолжение,
 * ping и close. Встроенный WebSocket Node (undici) договаривается с Chromium о permessage-deflate
 * и рвёт связь на сообщении больше 4 МБ после распаковки (жёсткий предел undici, не настраивается).
 * Снимок игры 2560×1440 с настоящими картинками — около 9 МБ: связь закрывалась с кодом 1006,
 * ответ не приходил, и проверка висела без конца (найдено на S3.2 в i18n-check).
 */
function openSocket(wsUrl: string, onText: (text: string) => void, onClose: () => void): Promise<{ send(text: string): void; close(): void }> {
  const u = new URL(wsUrl);
  return new Promise((ok, fail) => {
    const sock = tcpConnect(Number(u.port), u.hostname);
    sock.setNoDelay(true);
    let upgraded = false;
    let chunks: Buffer[] = [];
    let have = 0;
    let need = 1;
    let parts: Buffer[] = [];

    const frame = (op: number, payload: Buffer): void => {
      if (sock.destroyed) return;
      const len = payload.length;
      const head = Buffer.alloc(len < 126 ? 2 : len < 65536 ? 4 : 10);
      head[0] = 0x80 | op;
      if (len < 126) head[1] = 0x80 | len;
      else if (len < 65536) {
        head[1] = 0x80 | 126;
        head.writeUInt16BE(len, 2);
      } else {
        head[1] = 0x80 | 127;
        head.writeBigUInt64BE(BigInt(len), 2);
      }
      // Кадры клиента обязаны быть замаскированы (RFC 6455, 5.3).
      const mask = randomBytes(4);
      const body = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) body[i] = payload[i]! ^ mask[i & 3]!;
      sock.write(Buffer.concat([head, mask, body]));
    };
    const api = {
      send: (text: string): void => frame(0x1, Buffer.from(text, 'utf8')),
      close: (): void => {
        frame(0x8, Buffer.alloc(0));
        sock.end();
      },
    };

    /** Разобрать buf: сколько байт съедено и сколько ещё нужно сверх остатка для следующего шага. */
    const parse = (buf: Buffer): { used: number; more: number } => {
      let at = 0;
      if (!upgraded) {
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) return { used: 0, more: 1 };
        const head = buf.subarray(0, end).toString('latin1');
        if (!head.startsWith('HTTP/1.1 101')) {
          sock.destroy();
          fail(new Error(`Нет связи с ${wsUrl}: ${head.split('\r\n')[0]}`));
          return { used: buf.length, more: 1 };
        }
        upgraded = true;
        ok(api);
        at = end + 4;
      }
      for (;;) {
        const rest = buf.length - at;
        if (rest < 2) return { used: at, more: 2 - rest };
        const fin = (buf[at]! & 0x80) !== 0;
        const op = buf[at]! & 0x0f;
        let len = buf[at + 1]! & 0x7f;
        let off = 2;
        if (len === 126) {
          if (rest < 4) return { used: at, more: 4 - rest };
          len = buf.readUInt16BE(at + 2);
          off = 4;
        } else if (len === 127) {
          if (rest < 10) return { used: at, more: 10 - rest };
          len = Number(buf.readBigUInt64BE(at + 2));
          off = 10;
        }
        if (rest < off + len) return { used: at, more: off + len - rest };
        const payload = buf.subarray(at + off, at + off + len);
        at += off + len;
        if (op === 0x1 || op === 0x0) {
          parts.push(payload);
          if (fin) {
            const text = Buffer.concat(parts).toString('utf8');
            parts = [];
            onText(text);
          }
        } else if (op === 0x9) frame(0xa, payload);
        else if (op === 0x8) sock.end();
      }
    };

    sock.on('connect', () => {
      const key = randomBytes(16).toString('base64');
      sock.write(
        `GET ${u.pathname}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    sock.on('data', (chunk: Buffer) => {
      // Склеиваем, только когда пришло всё нужное: снимок в 9 МБ идёт сотнями кусков,
      // и склейка на каждом куске копировала бы мегабайты сотни раз.
      chunks.push(chunk);
      have += chunk.length;
      if (have < need) return;
      const buf = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, have);
      const { used, more } = parse(buf);
      const tail = buf.length - used;
      chunks = tail > 0 ? [buf.subarray(used)] : [];
      have = tail;
      need = tail + more;
    });
    sock.on('error', (e) => {
      if (!upgraded) fail(new Error(`Нет связи с ${wsUrl}: ${e.message}`));
    });
    sock.on('close', onClose);
  });
}

/** Сколько ждать ответа на одну команду DevTools. Без предела проверка при сбое висела бы без конца. */
const SEND_TIMEOUT_MS = 90_000;

/** Минимальный клиент DevTools Protocol на своём WebSocket (см. openSocket). */
export async function connect(wsUrl: string): Promise<Cdp> {
  let seq = 0;
  const pending = new Map<number, (m: Record<string, unknown>) => void>();
  const logs: string[] = [];
  let closed = false;
  const ws = await openSocket(
    wsUrl,
    (data) => {
      const m = JSON.parse(data) as { id?: number; method?: string; params?: Record<string, any>; result?: Record<string, unknown>; error?: { message: string } };
      if (m.id !== undefined) {
        pending.get(m.id)?.(m.error ? { error: m.error.message } : (m.result ?? {}));
        pending.delete(m.id);
      } else if (m.method === 'Runtime.exceptionThrown') {
        const d = m.params?.exceptionDetails;
        logs.push(`исключение: ${d?.exception?.description ?? d?.text}`);
      } else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params?.type)) {
        logs.push(`${m.params?.type}: ${(m.params?.args ?? []).map((a: { value?: unknown; description?: string }) => a.value ?? a.description).join(' ')}`);
      }
    },
    () => {
      // Связь оборвалась: ждущим командам отвечаем ошибкой, а не тишиной.
      closed = true;
      for (const done of pending.values()) done({ error: 'связь с браузером закрыта' });
      pending.clear();
    },
  );
  return {
    logs,
    send: (method, params = {}) =>
      new Promise((ok) => {
        if (closed) {
          ok({ error: 'связь с браузером закрыта' });
          return;
        }
        const id = ++seq;
        const timer = setTimeout(() => {
          pending.delete(id);
          ok({ error: `${method}: нет ответа за ${SEND_TIMEOUT_MS / 1000} с` });
        }, SEND_TIMEOUT_MS);
        pending.set(id, (m) => {
          clearTimeout(timer);
          ok(m);
        });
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
