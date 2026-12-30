/**
 * Проверка сохранений в настоящем браузере (S2.5): автосохранение по периоду, запись при уходе
 * со страницы, восстановление из запасной копии, экспорт, импорт, сброс.
 * И дохода в отсутствие (S2.6): экономика идёт в цикле, «отсутствие» начисляется с пределом,
 * в том числе после перезагрузки страницы.
 *
 *   npx vite build --mode development && node tools/shots/save-check.ts <chromium>
 *
 * Нужна сборка для разработки: проверка ходит через window.drevoSave и window.drevoGame.
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { evaluate, launchChromium, serve, sleep, type Cdp } from './cdp.ts';

const MAIN = 'drevo-mirov.save';
const BROKEN = 'drevo-mirov.save.broken';

interface Info {
  source: string;
  errors: { slot: string; code: string }[];
  persistent: boolean;
  lastSavedAt: number | null;
}

const SESSION = `window.drevoGame.registry.get('session')`;

async function waitReady(cdp: Cdp): Promise<void> {
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    const ok = await evaluate<boolean>(
      cdp,
      `Boolean(window.drevoSave && window.drevoGame && window.drevoGame.scene.getScenes(true).some((s) => s.sys.settings.key === 'UI'))`,
    ).catch(() => false);
    if (ok) return;
  }
  throw new Error('игра не запустилась за 20 с');
}

async function reload(cdp: Cdp, url: string): Promise<void> {
  await cdp.send('Page.navigate', { url });
  await waitReady(cdp);
}

const taps = (cdp: Cdp) => evaluate<number | undefined>(cdp, `window.drevoSave.raw().stats.taps`);
const stored = (cdp: Cdp) => evaluate<string | null>(cdp, `localStorage.getItem('${MAIN}')`);
const info = (cdp: Cdp) => evaluate<Info>(cdp, `window.drevoSave.info()`);

async function main(): Promise<void> {
  const chromium = resolve(process.argv[2] ?? 'chromium');
  const dist = resolve('dist');
  if (!existsSync(join(dist, 'index.html'))) throw new Error('Нет dist/index.html: сначала vite build --mode development');
  const { port, close } = await serve(dist);
  const browser = await launchChromium(chromium);
  const url = `http://127.0.0.1:${port}/`;
  const results: [string, boolean, string][] = [];
  const check = (name: string, ok: boolean, detail = ''): void => {
    results.push([name, ok, detail]);
  };
  try {
    const tab = await browser.newTab();
    const cdp = tab.cdp;
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: false });
    await reload(cdp, url);

    let i = await info(cdp);
    check('первый запуск — новая игра, localStorage доступен', i.source === 'new' && i.errors.length === 0 && i.persistent, JSON.stringify(i));

    // 1. Автосохранение по периоду.
    await evaluate(cdp, `${SESSION}.state.stats.taps = 777`);
    const t0 = Date.now();
    let saved = false;
    while (Date.now() - t0 < 13_000) {
      await sleep(250);
      if ((await stored(cdp))?.includes('"taps":777')) {
        saved = true;
        break;
      }
    }
    const waited = (Date.now() - t0) / 1000;
    check('автосохранение срабатывает в пределах 10 с', saved && waited <= 11, `${waited.toFixed(1)} с`);

    // 2. Запись при заморозке страницы (freeze) и при уходе со страницы (pagehide).
    await evaluate(cdp, `${SESSION}.state.stats.taps = 778; document.dispatchEvent(new Event('freeze'))`);
    check('freeze пишет сразу', (await stored(cdp))?.includes('"taps":778') === true);
    await sleep(1_100);
    await evaluate(cdp, `${SESSION}.state.stats.taps = 779`);
    await reload(cdp, url);
    i = await info(cdp);
    check('уход со страницы (pagehide) сохраняет последние изменения', i.source === 'main' && (await taps(cdp)) === 779, `taps=${await taps(cdp)}`);

    // 3. Испорченная основная запись → запасная копия.
    const code = await evaluate<string>(cdp, `window.drevoSave.export()`);
    check('строка экспорта', /^DREVO1\.[\w-]+$/.test(code), `${code.length} знаков`);
    await evaluate(cdp, `${SESSION}.autosaver.disable(); localStorage.setItem('${MAIN}', localStorage.getItem('${MAIN}').slice(0, 80))`);
    await reload(cdp, url);
    i = await info(cdp);
    const broken = await evaluate<string | null>(cdp, `localStorage.getItem('${BROKEN}')`);
    check(
      'обрезанная запись: загрузка из запасной копии, порченая — в карантине',
      i.source === 'backup' && i.errors[0]?.code === 'format' && broken?.length === 80,
      `${i.source}, taps=${await taps(cdp)}`,
    );

    // 4. Импорт и сброс.
    await evaluate(cdp, `window.drevoSave.import(${JSON.stringify(code)})`);
    await reload(cdp, url);
    check('импорт записан и переживает перезагрузку', (await info(cdp)).source === 'main' && (await taps(cdp)) === 779);
    await evaluate(cdp, `window.drevoSave.reset()`);
    await reload(cdp, url);
    check('сброс — чистое состояние', (await taps(cdp)) === undefined && (await info(cdp)).source === 'main');

    // 5. Экономика и доход в отсутствие (S2.6).
    await evaluate(cdp, `${SESSION}.state.levels.svetlyachok = 10`);
    const z0 = await evaluate<number>(cdp, `Number(window.drevoSave.raw().resources.zhiva ?? 0)`);
    await sleep(2_000);
    const z1 = await evaluate<number>(cdp, `Number(window.drevoSave.raw().resources.zhiva ?? 0)`);
    check('экономика идёт в игровом цикле', z1 > z0, `+${(z1 - z0).toFixed(2)} за 2 с`);
    await evaluate(cdp, `window.drevoSave.away(30)`);
    await sleep(500);
    const rep = await evaluate<{ creditedSeconds: number; worthShowing: boolean; gains: Record<string, unknown> } | null>(
      cdp,
      `window.drevoSave.offline()`,
    );
    check(
      'отсутствие 30 мин начислено и попало в окно',
      rep !== null && Math.abs(rep.creditedSeconds - 1800) < 1 && rep.worthShowing && 'zhiva' in rep.gains,
      rep ? `${rep.creditedSeconds.toFixed(1)} с` : 'нет отчёта',
    );
    // Останавливаем цикл, чтобы «отсутствие» не начислилось в этой же странице, и записываем.
    await evaluate(cdp, `window.drevoGame.loop.sleep(); window.drevoSave.away(5 * 60); window.drevoSave.save()`);
    await reload(cdp, url);
    const rep2 = await evaluate<{ creditedSeconds: number; capped: boolean; capHours: number } | null>(cdp, `window.drevoSave.offline()`);
    check(
      'после перезагрузки: 5 ч отсутствия урезаны до предела',
      rep2 !== null && rep2.capped && Math.abs(rep2.creditedSeconds - rep2.capHours * 3600) < 1,
      rep2 ? `предел ${rep2.capHours} ч` : 'нет отчёта',
    );

    const errors = cdp.logs.filter((l) => !l.startsWith('warning: Сохранение прочитано с замечаниями'));
    check('в консоли нет ошибок (кроме ожидаемого предупреждения о порче)', errors.length === 0, errors.join(' | '));
    await tab.close();
  } finally {
    browser.kill();
    close();
  }
  for (const [name, ok, detail] of results) console.info(`${ok ? '✔' : '✖'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (results.some(([, ok]) => !ok)) process.exit(1);
}

await main();
