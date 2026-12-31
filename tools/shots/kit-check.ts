/**
 * Проверка витрины набора интерфейса в настоящем браузере (S3.1).
 *
 *   node tools/shots/kit-check.ts <chromium> [папка для снимков]
 *
 * Сама собирает разработку и релиз в out/. В разработке открывает `?kit=1` и нажимает
 * настоящими событиями мыши (DevTools Protocol) по координатам из `drevoKit.at()`:
 * покупка, «не хватает», перетаскивание и инерция списка, касание с перетаскиванием не
 * покупает, долгое нажатие показывает карточку, вкладки (повторное касание — к началу
 * списка), окно, окно поверх окна, Esc, крестик, окно не пропускает касания к экрану под
 * ним, всплывающие сообщения, выход из витрины, поворот после выхода и посреди докрутки
 * полос прогресса игры. Снимки в трёх размерах и на английском.
 * Релиз: витрины нет ни по адресу, ни в тексте сборки.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate, launchChromium, serve, sleep, type Cdp } from './cdp.ts';

const FAKE = resolve('tools/shots/fake-yandex-sdk.js');
const PROD = resolve('out/kit-yandex');
const DEV = resolve('out/kit-dev');
const TRACES = ['drevoKit', 'KitScene', 'Витрина', 'Гусли-самогуды'];

type Pt = { x: number; y: number };
interface Probe {
  zhiva: number;
  bought: number;
  denied: number;
  tab: string;
  stackTop: string | null;
  stackSize: number;
  list: { pos: number; max: number; rows: number; phase: string };
  toasts: number;
  dialogs: [boolean, boolean];
  card: boolean;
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

const probe = (cdp: Cdp): Promise<Probe> =>
  evaluate<Probe>(
    cdp,
    `(() => { const k = window.drevoKit; return { zhiva: k.zhiva, bought: k.bought, denied: k.denied, tab: k.tab, stackTop: k.stackTop,
      stackSize: k.stackSize, list: k.list, toasts: k.toasts, dialogs: k.dialogs, card: k.card }; })()`,
  );

const at = (cdp: Cdp, name: string): Promise<Pt | null> => evaluate<Pt | null>(cdp, `window.drevoKit.at(${JSON.stringify(name)})`);

/** Кадр в Computer бывает 300–500 мс: после каждого действия даём игре прожить пару кадров. */
const frames = (n = 3): Promise<void> => sleep(n * 350);

async function mouse(cdp: Cdp, type: 'mousePressed' | 'mouseReleased' | 'mouseMoved', p: Pt): Promise<void> {
  await cdp.send('Input.dispatchMouseEvent', {
    type,
    x: p.x,
    y: p.y,
    button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1,
    clickCount: type === 'mouseMoved' ? 0 : 1,
  });
}

/**
 * Касание на holdMs по часам браузера: отпускание шлём, не дожидаясь ответа на нажатие.
 * CDP отвечает, только когда страница обработала событие, а кадр в Computer 400–600 мс —
 * иначе касание выходит долгим по `event.timeStamp` (см. tap в juice-check.ts).
 */
async function tap(cdp: Cdp, p: Pt | null, holdMs = 120): Promise<boolean> {
  if (!p) return false;
  await mouse(cdp, 'mouseMoved', p);
  const down = mouse(cdp, 'mousePressed', p);
  await sleep(holdMs);
  await Promise.all([down, mouse(cdp, 'mouseReleased', p)]);
  await frames();
  return true;
}

/** Перетаскивание по вертикали за `ms` миллисекунд, `steps` шагов. */
async function drag(cdp: Cdp, from: Pt, dy: number, ms: number, steps = 8): Promise<void> {
  await mouse(cdp, 'mouseMoved', from);
  await mouse(cdp, 'mousePressed', from);
  await sleep(80);
  for (let i = 1; i <= steps; i++) {
    // После последнего шага не ждём: палец отпускают на ходу, иначе это «остановился и отпустил».
    if (i > 1) await sleep(ms / steps);
    await mouse(cdp, 'mouseMoved', { x: from.x, y: from.y + (dy * i) / steps });
  }
  await mouse(cdp, 'mouseReleased', { x: from.x, y: from.y + dy });
}

/**
 * Быстрый рывок пальцем: 6 движений через 16 мс, как на телефоне при 60 кадрах.
 * Через DevTools такой не выйдет: в Computer кадр ~300 мс, и каждое событие доходит с той же
 * задержкой — скорость броска получается нулевой. Поэтому события создаются прямо на странице,
 * синхронно, с настоящими промежутками по 16 мс (время берётся из самих событий).
 */
async function swipe(cdp: Cdp, from: Pt, dy: number): Promise<void> {
  await evaluate(
    cdp,
    `(() => {
      const c = window.drevoGame.canvas;
      const wait = (ms) => { const t = performance.now(); while (performance.now() - t < ms) {} };
      const fire = (type, y, buttons) => c.dispatchEvent(new MouseEvent(type, { clientX: ${from.x}, clientY: y, button: 0, buttons, bubbles: true, cancelable: true, view: window }));
      fire('mousedown', ${from.y}, 1);
      for (let i = 1; i <= 6; i++) { wait(16); fire('mousemove', ${from.y} + ${dy} * i / 6, 1); }
      wait(16);
      fire('mouseup', ${from.y + dy}, 0);
    })()`,
  );
}

async function key(cdp: Cdp, k: string, code: string, keyCode: number): Promise<void> {
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: keyCode });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: keyCode });
  await frames();
}

/** Последняя видимая строка списка. */
async function lastVisibleBuy(cdp: Cdp): Promise<number> {
  return evaluate<number>(cdp, `(() => { let last = -1; for (let i = 0; i < 64; i++) if (window.drevoKit.at('buy:' + i)) last = i; return last; })()`);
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

  const js = readdirSync(join(PROD, 'assets'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(PROD, 'assets', f), 'utf8'))
    .join('\n');
  const found = TRACES.filter((w) => js.includes(w));
  check('релиз: в собранном коде нет витрины', js.length > 0 && found.length === 0, found.join(', '));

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
  const openKit = async (query: string, w: number, h: number) => {
    const tab = await open(DEV, query, w, h);
    const up = await until(tab.cdp, `window.drevoKit && window.drevoKit.ready && window.drevoKit.at('buy:0')`, 30_000);
    await frames(4);
    return { tab, up };
  };

  try {
    // 1. Телефон в портрете: все взаимодействия.
    {
      const { tab, up } = await openKit('?kit=1', 390, 844);
      const cdp = tab.cdp;
      const names = up ? await evaluate<string[]>(cdp, `window.drevoKit.names()`) : [];
      check('?kit=1: витрина открыта, элементы находятся', up && names.includes('tab:upgrades') && names.includes('dialog:more'), `${names.length} имён`);
      await shot(cdp, 'kit-portrait.png');

      // Покупка
      const p0 = await probe(cdp);
      await tap(cdp, await at(cdp, 'buy:0'));
      const p1 = await probe(cdp);
      check('касание по цене покупает и списывает Живу', p1.bought === p0.bought + 1 && p1.zhiva === p0.zhiva - 100, `${p0.zhiva} → ${p1.zhiva}`);

      // Перетаскивание, начатое на кнопке, двигает список и ничего не покупает.
      const b1 = (await at(cdp, 'buy:1'))!;
      await drag(cdp, b1, -260, 900);
      await frames(4);
      const p2 = await probe(cdp);
      check('перетаскивание с кнопки двигает список и не покупает', p2.list.pos > 150 && p2.bought === p1.bought, `pos ${p2.list.pos.toFixed(0)}, куплено ${p2.bought}`);

      // Инерция: быстрый рывок — список едет дальше после отпускания.
      const lst = (await at(cdp, 'list'))!;
      await swipe(cdp, { x: lst.x, y: lst.y + 60 }, -240);
      const right = await probe(cdp);
      await frames(4);
      const later = await probe(cdp);
      check(
        'рывок: инерция докручивает список после отпускания',
        right.list.phase === 'fling' && later.list.pos > right.list.pos + 20,
        `${p2.list.pos.toFixed(0)} → ${right.list.pos.toFixed(0)} (${right.list.phase}) → ${later.list.pos.toFixed(0)}`,
      );

      // До конца списка: дорогая строка — «не хватает».
      for (let i = 0; i < 4; i++) {
        const l = (await at(cdp, 'list'))!;
        await drag(cdp, { x: l.x, y: l.y + 60 }, -300, 300, 4);
        await frames(2);
      }
      await until(cdp, `window.drevoKit.list.phase === 'idle'`, 8_000);
      const end = await probe(cdp);
      const last = await lastVisibleBuy(cdp);
      await tap(cdp, await at(cdp, `buy:${last}`));
      const p3 = await probe(cdp);
      check('конец списка достижим, без отскока за край', end.list.pos <= end.list.max + 0.5 && end.list.pos >= end.list.max - 1 && last === end.list.rows - 1, `${end.list.pos.toFixed(0)} / ${end.list.max}`);
      check('не хватает Живы: покупки нет, сообщение есть', p3.denied === p2.denied + 1 && p3.zhiva === p2.zhiva && p3.toasts >= 1, `отказов ${p3.denied}, сообщений ${p3.toasts}`);

      // Долгое нажатие — карточка, отпустил — исчезла, покупки нет.
      const lp = await at(cdp, `buy:${last}`);
      if (lp) {
        await mouse(cdp, 'mouseMoved', lp);
        await mouse(cdp, 'mousePressed', lp);
        await until(cdp, `window.drevoKit.card`, 3_000);
        const shown = (await probe(cdp)).card;
        await shot(cdp, 'kit-hold-card.png');
        await mouse(cdp, 'mouseReleased', lp);
        await frames();
        const p4 = await probe(cdp);
        check('долгое нажатие: карточка появляется и исчезает, покупки нет', shown && !p4.card && p4.denied === p3.denied && p4.bought === p3.bought, '');
      } else check('долгое нажатие: карточка появляется и исчезает, покупки нет', false, 'кнопка не найдена');

      // Вкладки
      await tap(cdp, await at(cdp, 'tab:tasks'));
      const t1 = await probe(cdp);
      await tap(cdp, await at(cdp, 'tab:upgrades'));
      await tap(cdp, await at(cdp, 'tab:upgrades'));
      await until(cdp, `window.drevoKit.list.pos < 1`, 5_000);
      const t2 = await probe(cdp);
      check('вкладки переключаются; повторное касание возвращает список к началу', t1.tab === 'tasks' && t2.tab === 'upgrades' && t2.list.pos < 1, `${t1.tab} → ${t2.tab}, pos ${t2.list.pos.toFixed(0)}`);

      // Окно, окно поверх окна, Esc, крестик.
      await tap(cdp, await at(cdp, 'ctl:Окно'));
      await frames(3);
      const d1 = await probe(cdp);
      await shot(cdp, 'kit-dialog.png');
      // Касание по затемнению над кнопкой «+» верхней плашки: Живы не прибавилось, окно закрылось.
      await tap(cdp, await at(cdp, 'plus'));
      const blocked = await probe(cdp);
      check(
        'окно открыто; касание по затемнению не доходит до кнопки под ним и закрывает окно',
        d1.dialogs[0] && d1.stackSize === 1 && blocked.zhiva === d1.zhiva && !blocked.dialogs[0] && blocked.stackSize === 0,
        `стек ${d1.stackSize} → ${blocked.stackSize}, Жива ${d1.zhiva} → ${blocked.zhiva}`,
      );
      await tap(cdp, await at(cdp, 'ctl:Окно'));
      await frames(3);
      await tap(cdp, await at(cdp, 'dialog:more'));
      await frames(3);
      const d2 = await probe(cdp);
      await shot(cdp, 'kit-dialog-over-dialog.png');
      await key(cdp, 'Escape', 'Escape', 27);
      await frames(2);
      const d3 = await probe(cdp);
      check('окно поверх окна; Esc закрывает только верхнее', d2.dialogs[0] && d2.dialogs[1] && d2.stackSize === 2 && d3.dialogs[0] && !d3.dialogs[1] && d3.stackSize === 1, `${d2.stackSize} → ${d3.stackSize}`);
      await tap(cdp, await at(cdp, 'dialog:close'));
      await frames(2);
      const d4 = await probe(cdp);
      check('крестик закрывает окно', !d4.dialogs[0] && d4.stackSize === 0, '');
      await tap(cdp, await at(cdp, 'ctl:Окно'));
      await frames(3);
      const z0 = (await probe(cdp)).zhiva;
      await tap(cdp, await at(cdp, 'dialog:take2'));
      await frames(2);
      const d5 = await probe(cdp);
      check('кнопка в окне срабатывает и закрывает его', !d5.dialogs[0] && d5.zhiva === z0 + 24_800, `${z0} → ${d5.zhiva}`);

      // Сообщение
      await until(cdp, `window.drevoKit.toasts === 0`, 8_000);
      const before = (await probe(cdp)).toasts;
      await tap(cdp, await at(cdp, 'ctl:Сообщение'));
      const m = await probe(cdp);
      check('всплывающее сообщение показывается', m.toasts > before, `${before} → ${m.toasts}`);

      // Выход
      await tap(cdp, await at(cdp, 'ctl:Выйти'));
      const gone = await until(cdp, `!window.drevoKit && window.drevoGame.scene.isActive('UI')`, 5_000);
      check('«Выйти» закрывает витрину и возвращает интерфейс игры', gone, '');

      // Поворот после выхода и посреди докрутки полос прогресса в игре. Ошибки S3.1, найдены
      // на S3.2: подписка витрины на раскладку переживала scene.remove и трогала уничтоженную
      // камеру; твин заливки жил дольше полосы и падал с «Cannot read property 'resize'».
      const bars = await evaluate<number>(
        cdp,
        `(() => { const ui = window.drevoGame.scene.getScene('UI'); let n = 0;
          for (const r of ui.rows ?? []) if (r.bar) { r.bar.setValue(0, false); r.bar.setValue(1); n++; } return n; })()`,
      );
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: false });
      await sleep(2000);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
      await sleep(1000);
      check('поворот после выхода и посреди докрутки полос — без ошибок', bars > 0 && cdp.logs.length === 0, `полос ${bars}`);
      check('портрет: в консоли нет ошибок', cdp.logs.length === 0, cdp.logs.join(' | '));
      await tab.close();
    }

    // 2. Другие размеры и английский: только снимки и отсутствие ошибок.
    for (const [query, w, h, name] of [
      ['?kit=1', 1280, 720, 'kit-landscape.png'],
      ['?kit=1', 360, 640, 'kit-small.png'],
      ['?kit=1&lang=en', 390, 844, 'kit-en-portrait.png'],
    ] as const) {
      const { tab, up } = await openKit(query, w, h);
      await shot(tab.cdp, name);
      const ok = up && (await at(tab.cdp, 'tab:settings')) !== null && (await at(tab.cdp, 'buy:0')) !== null;
      check(`${w}×${h}${query.includes('en') ? ' en' : ''}: витрина строится, ошибок нет`, ok && tab.cdp.logs.length === 0, tab.cdp.logs.join(' | '));
      await tab.close();
    }

    // 3. Релиз с ?kit=1: витрины нет, игра запущена.
    {
      const tab = await open(PROD, '?kit=1', 390, 844, { '/sdk.js': FAKE });
      const up = await until(tab.cdp, `window.__ya && window.__ya.calls.some((c) => c.name === 'ready')`, 20_000);
      const leak = await evaluate<boolean>(tab.cdp, `'drevoKit' in window`);
      check('релиз с ?kit=1: игра запущена, витрины нет', up && !leak, '');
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
