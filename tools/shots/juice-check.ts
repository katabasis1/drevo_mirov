/**
 * Проверка «сочности» в настоящем браузере (S3.2).
 *
 *   node tools/shots/juice-check.ts <chromium> [папка для снимков]
 *
 * Сама собирает разработку и релиз в out/. В разработке открывает демо `?juice=1` и нажимает
 * настоящими событиями мыши (DevTools Protocol) по координатам из `drevoJuice.at()`:
 * касание Сердца (пружина возвращается ровно в 1, число из пула, искры, вибрация), награда
 * (монеты долетают, Жива растёт ровно на сумму награды), удар (тряска, стоп-кадр, вспышка;
 * камера возвращается в 0), рост яруса (замедление и возврат времени), «не хватает»;
 * пределы: не больше трёх вспышек в секунду, не больше восьми вибраций касания в секунду,
 * пул чисел и монет не растёт; переключатели качества, тряски, вспышек и вибрации;
 * prefers-reduced-motion; смена размера окна; выход (слой эффектов не остаётся жить);
 * кнопка «Сочность» в отладочной панели. Релиз: демо нет ни по адресу, ни в тексте сборки.
 *
 * Время. В Computer кадр 300–500 мс, а Phaser со сглаживанием (`fps.smoothStep`) такие кадры
 * считает за ~16 мс — анимации там идут в 20 раз медленнее. Проверка выключает сглаживание
 * (`game.loop.smoothStep = false`): эффекты живут по настоящим часам, как на телефоне.
 * Стоп-кадр короче кадра Computer, поэтому его проверяем ручным шагом игры (`game.step`)
 * сразу после запроса.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate, launchChromium, serve, sleep, type Cdp } from './cdp.ts';

const FAKE = resolve('tools/shots/fake-yandex-sdk.js');
const PROD = resolve('out/juice-yandex');
const DEV = resolve('out/juice-dev');
const TRACES = ['drevoJuice', 'JuiceDemo', 'Коснитесь Сердца', 'Очередь ×30'];
/** Совпадает с REWARD в src/debug/juice-scene.ts. */
const REWARD = 1000;

type Pt = { x: number; y: number };
interface Probe {
  zhiva: string;
  taps: number;
  stats: { floats: number; coinsLaunched: number; coinsArrived: number; bursts: number; flashes: number; hitstops: number; vibrations: number; shakes: number };
  active: { floats: number; flights: number; springs: number; shaking: boolean; stopped: boolean };
  settings: { shake: boolean; vibration: boolean; flash: boolean; quality: string };
  cam: { x: number; y: number };
  tweenScale: number;
  heart: { scale: number; y: number; baseY: number };
  objects: { texts: number; images: number };
  flightsDone: number;
}

/** Вибрации страницы: navigator.vibrate подменён до загрузки игры и записывает узоры. */
const VIBRATE_STUB = `
  window.__vib = [];
  Object.defineProperty(Navigator.prototype, 'vibrate', { configurable: true, value: function (p) { window.__vib.push(Array.isArray(p) ? p : [p]); return true; } });
`;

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
    `(() => { const j = window.drevoJuice; return { zhiva: j.zhiva, taps: j.taps, stats: j.stats, active: j.active, settings: j.settings, cam: j.cam,
      tweenScale: j.tweenScale, heart: j.heart, objects: j.objects, flightsDone: j.flightsDone }; })()`,
  );

const at = (cdp: Cdp, name: string): Promise<Pt | null> => evaluate<Pt | null>(cdp, `window.drevoJuice.at(${JSON.stringify(name)})`);
const vib = (cdp: Cdp): Promise<number[][]> => evaluate<number[][]>(cdp, `window.__vib`);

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
 * Касание 120 мс по часам браузера. CDP отвечает на нажатие, только когда страница его
 * обработала, а кадр в Computer 400–600 мс: «дождаться ответа и ещё 120 мс» давало нажатие
 * на 600 мс по `event.timeStamp`, то есть долгое, и кнопка не срабатывала. Поэтому отпускание
 * шлём через 120 мс после нажатия, не дожидаясь ответа на него, — как палец на телефоне.
 */
async function tap(cdp: Cdp, p: Pt | null, settle = 2): Promise<boolean> {
  if (!p) return false;
  await mouse(cdp, 'mouseMoved', p);
  const down = mouse(cdp, 'mousePressed', p);
  await sleep(120);
  await Promise.all([down, mouse(cdp, 'mouseReleased', p)]);
  await frames(settle);
  return true;
}

/** Дождаться, пока все эффекты отыграют: числа, полёты, пружины, тряска, стоп-кадр. */
const QUIET = `(() => { const a = window.drevoJuice.active; return a.floats === 0 && a.flights === 0 && a.springs === 0 && !a.shaking && !a.stopped; })()`;

const fmt = (p: Pt): string => `(${p.x}, ${p.y})`;

/**
 * Num хранит число мантиссой и порядком: 6704 приходит строкой «6.70399999999999e3».
 * Суммы сравниваем с относительным допуском 1e-9 — это не прячет потерю даже одной монеты
 * из десяти (10 % награды), но не спотыкается о последний знак мантиссы.
 */
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

async function main(): Promise<void> {
  const chromium = resolve(process.argv[2] ?? 'chromium');
  const shotsDir = resolve(process.argv[3] ?? 'out/shots');
  mkdirSync(shotsDir, { recursive: true });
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
  const found = TRACES.filter((w) => js.includes(w));
  check('релиз: в собранном коде нет демо', js.length > 0 && found.length === 0, found.join(', '));

  const browser = await launchChromium(chromium);
  const servers: (() => void)[] = [];
  const open = async (root: string, query: string, w: number, h: number, o: { extra?: Record<string, string>; reduced?: boolean } = {}) => {
    const srv = await serve(root, { extra: o.extra ?? {} });
    servers.push(srv.close);
    const tab = await browser.newTab();
    await tab.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false });
    if (o.reduced) await tab.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await tab.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: VIBRATE_STUB });
    await tab.cdp.send('Page.navigate', { url: `http://127.0.0.1:${srv.port}/${query}` });
    return tab;
  };
  const shot = async (cdp: Cdp, name: string) => {
    const s = (await cdp.send('Page.captureScreenshot', { format: 'png' })) as { data?: string };
    if (s.data) writeFileSync(join(shotsDir, name), Buffer.from(s.data, 'base64'));
  };
  const openJuice = async (query: string, w: number, h: number, reduced = false) => {
    const tab = await open(DEV, query, w, h, { reduced });
    const up = await until(tab.cdp, `window.drevoJuice && window.drevoJuice.ready && window.drevoJuice.at('heart')`, 30_000);
    if (up) await evaluate(tab.cdp, `window.drevoGame.loop.smoothStep = false`);
    await frames(3);
    return { tab, up };
  };

  try {
    // 1. Телефон в портрете: все приёмы.
    {
      const { tab, up } = await openJuice('?juice=1', 390, 844);
      const cdp = tab.cdp;
      const names = up ? await evaluate<string[]>(cdp, `window.drevoJuice.names()`) : [];
      check(
        '?juice=1: демо открыто, элементы находятся',
        up && ['heart', 'counter', 'ctl:reward', 'ctl:exit', 'ctl:quality'].every((n) => names.includes(n)),
        `${names.length} имён`,
      );
      await shot(cdp, 'juice-portrait.png');

      // Касание Сердца: число, искры, лёгкая вибрация; пружина возвращает размер ровно в 1.
      const p0 = await probe(cdp);
      await tap(cdp, await at(cdp, 'heart'), 1);
      const p1 = await probe(cdp);
      const v1 = await vib(cdp);
      check(
        'касание Сердца: +Жива, число, искры, вибрация 8 мс',
        p1.taps === p0.taps + 1 && near(Number(p1.zhiva), Number(p0.zhiva) + 7) && p1.stats.floats === p0.stats.floats + 1 && p1.stats.bursts === p0.stats.bursts + 1 && JSON.stringify(v1) === '[[8]]',
        `Жива ${p0.zhiva} → ${p1.zhiva}, вибрации ${JSON.stringify(v1)}`,
      );
      const quiet1 = await until(cdp, QUIET, 15_000);
      const p2 = await probe(cdp);
      check('пружина успокаивается ровно в исходный размер, числа гаснут', quiet1 && p2.heart.scale === 1 && p2.active.floats === 0, `scale ${p2.heart.scale}`);

      // Награда: 10 монет летят к счётчику, Жива растёт ровно на сумму награды.
      const z0 = Number(p2.zhiva);
      await tap(cdp, await at(cdp, 'ctl:reward'), 0);
      await sleep(200);
      await shot(cdp, 'juice-reward.png');
      const r1 = await probe(cdp);
      const landed = await until(cdp, `window.drevoJuice.flightsDone >= 1`, 20_000);
      const r2 = await probe(cdp);
      check(
        'награда: 10 монет долетают, Жива растёт ровно на награду',
        landed && r1.stats.coinsLaunched === p2.stats.coinsLaunched + 10 && r2.stats.coinsArrived === r2.stats.coinsLaunched && near(Number(r2.zhiva), z0 + REWARD),
        `монет ${r2.stats.coinsArrived}/${r2.stats.coinsLaunched}, Жива ${z0} → ${r2.zhiva}`,
      );
      await until(cdp, QUIET, 15_000);

      // Удар: стоп-кадр (замер ручным шагом сразу после запроса), тряска, вспышка; потом всё на месте.
      const h0 = await probe(cdp);
      await tap(cdp, await at(cdp, 'ctl:hit'), 0);
      await shot(cdp, 'juice-hit.png');
      const h1 = await probe(cdp);
      const quiet2 = await until(cdp, QUIET, 15_000);
      const h2 = await probe(cdp);
      check(
        'удар: тряска, стоп-кадр, вспышка, вибрация 22 мс',
        h1.stats.shakes === h0.stats.shakes + 1 && h1.stats.hitstops === h0.stats.hitstops + 1 && h1.stats.flashes === h0.stats.flashes + 1 && JSON.stringify((await vib(cdp)).at(-1)) === '[22]',
        '',
      );
      check(
        'после тряски камера ровно в 0 (не 1e-15), время мира идёт как обычно',
        quiet2 && h2.cam.x === 0 && h2.cam.y === 0 && h2.tweenScale === 1,
        `камера ${fmt(h2.cam)}, время ×${h2.tweenScale}`,
      );
      const freeze = await evaluate<{ hit: number; slow: number; after: number }>(
        cdp,
        `(() => {
          const g = window.drevoGame, j = window.drevoJuice;
          const step = () => { g.step(g.loop.time, 16); return j.scene.tweens.timeScale; };
          j.juice.hitstop(45);
          const hit = step();
          return { hit, slow: -1, after: -1 };
        })()`,
      );
      await sleep(600);
      const slow = await evaluate<number>(
        cdp,
        `(() => { const g = window.drevoGame, j = window.drevoJuice; j.act('tier'); g.step(g.loop.time, 16); return j.scene.tweens.timeScale; })()`,
      );
      await shot(cdp, 'juice-tier.png');
      const quiet3 = await until(cdp, QUIET, 15_000);
      const t2 = await probe(cdp);
      check(
        'стоп-кадр замораживает твины (×0), рост яруса замедляет (×0,25), потом время ×1',
        freeze.hit === 0 && slow === 0.25 && quiet3 && t2.tweenScale === 1 && t2.cam.x === 0 && t2.cam.y === 0,
        `удар ×${freeze.hit}, ярус ×${slow}, после ×${t2.tweenScale}`,
      );

      // «Не хватает»: двойная вибрация, без вспышки и тряски.
      const d0 = await probe(cdp);
      await tap(cdp, await at(cdp, 'ctl:deny'));
      const d1 = await probe(cdp);
      check(
        '«не хватает»: подпись и двойная вибрация, без вспышки и тряски',
        d1.stats.floats === d0.stats.floats + 1 && d1.stats.flashes === d0.stats.flashes && d1.stats.shakes === d0.stats.shakes && JSON.stringify((await vib(cdp)).at(-1)) === '[10,40,10]',
        '',
      );
      await until(cdp, QUIET, 15_000);

      // Пределы: вспышки не чаще трёх в секунду, вибрация касаний — не чаще восьми.
      const limits = await evaluate<{ flashes: number; vibs: number; tier: boolean }>(
        cdp,
        `(() => {
          const j = window.drevoJuice.juice;
          let flashes = 0; for (let i = 0; i < 6; i++) if (j.flash('parch-100', 80, 0.1)) flashes++;
          const n0 = window.__vib.length;
          for (let i = 0; i < 20; i++) j.vibrate('tap');
          const vibs = window.__vib.length - n0;
          const tier = j.vibrate('tier');
          return { flashes, vibs, tier };
        })()`,
      );
      check('вспышек не больше 3 в секунду, вибраций касания не больше 8, важная проходит', limits.flashes === 3 && limits.vibs <= 8 && limits.tier, `вспышек ${limits.flashes}/6, вибраций ${limits.vibs}/20`);
      await until(cdp, QUIET, 15_000);

      // Пул: 90 касаний за три кадра — чисел и картинок не больше размера пула.
      const o0 = await probe(cdp);
      for (let i = 0; i < 3; i++) {
        await evaluate(cdp, `window.drevoJuice.act('burst30')`);
        await frames(1);
      }
      const o1 = await probe(cdp);
      await shot(cdp, 'juice-burst30.png');
      const heartOk = o1.heart.scale >= 0.74 && o1.heart.scale <= 1.26;
      check(
        'очередь 90 касаний: живых чисел ≤ 24, текстов в сцене +≤ 24, Сердце не раздувается',
        o1.active.floats <= 24 && o1.objects.texts - o0.objects.texts <= 24 && heartOk,
        `чисел ${o1.active.floats}, текстов ${o0.objects.texts} → ${o1.objects.texts}, размер ${o1.heart.scale.toFixed(2)}`,
      );
      await until(cdp, QUIET, 20_000);

      // Качество: «среднее» — 6 монет, «выкл.» — 1 монета и без искр; сумма награды та же.
      const q: string[] = [];
      for (const [want, coins] of [
        ['medium', 6],
        ['off', 1],
      ] as const) {
        await tap(cdp, await at(cdp, 'ctl:quality'));
        const s0 = await probe(cdp);
        const sparks = await evaluate<number>(cdp, `window.drevoJuice.juice.burst(100, 100, 'tap')`);
        await tap(cdp, await at(cdp, 'ctl:reward'), 0);
        const ok = await until(cdp, `window.drevoJuice.flightsDone >= ${s0.flightsDone + 1}`, 20_000);
        const s1 = await probe(cdp);
        const pass = ok && s0.settings.quality === want && s1.stats.coinsLaunched - s0.stats.coinsLaunched === coins && near(Number(s1.zhiva), Number(s0.zhiva) + REWARD) && (want === 'off' ? sparks === 0 : sparks > 0);
        q.push(`${want}: ${s1.stats.coinsLaunched - s0.stats.coinsLaunched} мон., ${sparks} иск.${pass ? '' : ' ✖'}`);
        await until(cdp, QUIET, 15_000);
      }
      await tap(cdp, await at(cdp, 'ctl:quality'));
      const qBack = (await probe(cdp)).settings.quality;
      check('качество: «среднее» — 6 монет, «выкл.» — 1 и без искр, награда та же', q.every((x) => !x.endsWith('✖')) && qBack === 'high', `${q.join('; ')}; снова ${qBack}`);

      // Выключатели: тряска, вспышки, вибрация.
      await tap(cdp, await at(cdp, 'ctl:shake'));
      await tap(cdp, await at(cdp, 'ctl:flash'));
      await tap(cdp, await at(cdp, 'ctl:vibration'));
      const f0 = await probe(cdp);
      const vb0 = (await vib(cdp)).length;
      await sleep(400);
      await tap(cdp, await at(cdp, 'ctl:hit'));
      const f1 = await probe(cdp);
      const vb1 = (await vib(cdp)).length;
      check(
        'тряска, вспышки и вибрация выключаются: удар без них, камера на месте',
        !f0.settings.shake && !f0.settings.flash && !f0.settings.vibration && f1.stats.shakes === f0.stats.shakes && f1.stats.flashes === f0.stats.flashes && f1.stats.hitstops === f0.stats.hitstops && vb1 === vb0 && f1.cam.x === 0 && f1.cam.y === 0,
        `выключено: тряска ${!f0.settings.shake}, вспышки ${!f0.settings.flash}, вибрация ${!f0.settings.vibration}; встрясок +${f1.stats.shakes - f0.stats.shakes}, ` +
          `вспышек +${f1.stats.flashes - f0.stats.flashes}, стоп-кадров +${f1.stats.hitstops - f0.stats.hitstops}, вибраций +${vb1 - vb0}, камера (${f1.cam.x}, ${f1.cam.y})`,
      );
      await shot(cdp, 'juice-settings-off.png');
      await tap(cdp, await at(cdp, 'ctl:shake'));
      await tap(cdp, await at(cdp, 'ctl:flash'));
      await tap(cdp, await at(cdp, 'ctl:vibration'));
      await until(cdp, QUIET, 15_000);

      // Смена размера посреди полёта монет: сцена перестраивается, награда доходит целиком.
      const w0 = await probe(cdp);
      await tap(cdp, await at(cdp, 'ctl:reward'), 0);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: false });
      const wOk = await until(cdp, `window.drevoJuice.flightsDone >= ${w0.flightsDone + 1}`, 20_000);
      await until(cdp, QUIET, 15_000);
      const w1 = await probe(cdp);
      await shot(cdp, 'juice-rotated.png');
      check(
        'поворот экрана посреди полёта: награда доходит целиком, камера на месте',
        wOk && near(Number(w1.zhiva), Number(w0.zhiva) + REWARD) && (await at(cdp, 'ctl:exit')) !== null && w1.cam.x === 0 && w1.cam.y === 0,
        `Жива ${w0.zhiva} → ${w1.zhiva}`,
      );

      // Выход: демо закрыто, интерфейс игры вернулся, слой эффектов не живёт; смена размера — без ошибок.
      // Ссылку на функцию берём заранее: после выхода window.drevoJuice уже нет.
      await evaluate(cdp, `window.__juiceLive = window.drevoJuice.liveCount`);
      await tap(cdp, await at(cdp, 'ctl:exit'));
      const gone = await until(cdp, `!window.drevoJuice && window.drevoGame.scene.isActive('UI')`, 5_000);
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
      await frames(3);
      const live = await evaluate<number>(cdp, `window.__juiceLive()`);
      check('«Выйти» закрывает демо; слоёв эффектов не осталось; поворот после выхода без ошибок', gone && live === 0, `живых слоёв ${live}`);
      check('портрет: в консоли нет ошибок', cdp.logs.length === 0, cdp.logs.join(' | '));
      await tab.close();
    }

    // 2. Другие размеры: снимки, касание и награда работают.
    for (const [w, h, name] of [
      [1280, 720, 'juice-landscape.png'],
      [360, 640, 'juice-small.png'],
    ] as const) {
      const { tab, up } = await openJuice('?juice=1', w, h);
      const cdp = tab.cdp;
      const before = up ? await probe(cdp) : null;
      await tap(cdp, await at(cdp, 'heart'));
      await tap(cdp, await at(cdp, 'ctl:reward'), 1);
      await shot(cdp, name);
      const ok = up && (await until(cdp, `window.drevoJuice.flightsDone >= 1`, 20_000));
      const after = await probe(cdp);
      check(
        `${w}×${h}: касание и награда работают, ошибок нет`,
        ok && before !== null && near(Number(after.zhiva), Number(before.zhiva) + 7 + REWARD) && cdp.logs.length === 0,
        `запуск ${up}, полёт ${ok}, Жива ${before?.zhiva} → ${after.zhiva}, монет ${after.stats.coinsArrived}/${after.stats.coinsLaunched}` +
          (cdp.logs.length ? `; ${cdp.logs.join(' | ')}` : ''),
      );
      await tab.close();
    }

    // 3. Система просит меньше движения: тряска и вспышки выключены с самого начала.
    {
      const { tab, up } = await openJuice('?juice=1', 390, 844, true);
      const s = up ? (await probe(tab.cdp)).settings : null;
      check('prefers-reduced-motion: тряска и вспышки выключены, вибрация и частицы есть', s !== null && !s.shake && !s.flash && s.vibration && s.quality === 'high', JSON.stringify(s));
      await tab.close();
    }

    // 4. Кнопка «Сочность» в отладочной панели.
    {
      const tab = await open(DEV, '?debug=1', 390, 844);
      const cdp = tab.cdp;
      const panel = await until(cdp, `[...document.querySelectorAll('button')].some((b) => b.textContent === 'Сочность') && window.drevoGame && window.drevoGame.scene.isActive('UI')`, 30_000);
      await evaluate(cdp, `[...document.querySelectorAll('button')].find((b) => b.textContent === 'Сочность').click()`);
      const opened = await until(cdp, `window.drevoJuice && window.drevoJuice.ready`, 10_000);
      await evaluate(cdp, `window.drevoDebug.juice(false)`).catch(() => undefined);
      const closed = await until(cdp, `!window.drevoJuice && window.drevoGame.scene.isActive('UI')`, 5_000);
      check('отладочная панель: «Сочность» открывает демо, drevoDebug.juice(false) закрывает', panel && opened && closed && cdp.logs.length === 0, cdp.logs.join(' | '));
      await tab.close();
    }

    // 5. Релиз с ?juice=1: демо нет, игра запущена.
    {
      const tab = await open(PROD, '?juice=1', 390, 844, { extra: { '/sdk.js': FAKE } });
      const up = await until(tab.cdp, `window.__ya && window.__ya.calls.some((c) => c.name === 'ready')`, 20_000);
      const leak = await evaluate<boolean>(tab.cdp, `'drevoJuice' in window`);
      check('релиз с ?juice=1: игра запущена, демо нет', up && !leak, '');
      await tab.close();
    }
  } finally {
    browser.kill();
    for (const c of servers) c();
  }
  const failed = results.filter(([, ok]) => !ok).length;
  console.info(`\n${results.length - failed}/${results.length} проверок прошло`);
  if (failed) process.exit(1);
}

await main();
