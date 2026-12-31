/**
 * Отладочная панель (S2.8) — только в разработке (__DEV__), появляется по `?debug=1`
 * или из консоли `drevoDebug.panel()`. В релизной сборке её нет: main.ts подключает модуль
 * под `if (__DEV__)`, и Vite выбрасывает его целиком (проверяет tools/shots/debug-check.ts).
 *
 * Панель — обычный DOM поверх холста: не зависит от раскладки Phaser, всегда резкая.
 * Тексты здесь не для игрока, поэтому без i18n (исключение из правила, как и консоли drevoSave).
 *
 * Что умеет: FPS и длина кадра; ускорение ×1/×10/×100 и пропуск времени (core/timewarp.ts);
 * начисление валют; ярус +1; запись, экспорт, импорт и сброс сохранения (drevoSave);
 * статус платформы и пауза заглушки (drevoPlatform); звук: состояние, эффекты и музыка
 * вкл/выкл, смена темы, проба (drevoSound).
 *
 * В консоли: drevoDebug.speed(n), drevoDebug.grant('zhiva', 1e6), drevoDebug.tier(),
 * drevoDebug.panel(true/false), drevoDebug.kit(), drevoDebug.juice(), drevoDebug.info().
 */
import { Core, type Game } from 'phaser';
import { CONTENT, textKey } from '../content/index.ts';
import { syncPlots } from '../core/actions.ts';
import { formatClock, formatNum } from '../core/format.ts';
import { Num } from '../core/num.ts';
import { gain, getRes } from '../core/state.ts';
import { TimeWarp, WARP_SPEEDS } from '../core/timewarp.ts';
import { t } from '../i18n/index.ts';
import type { Platform } from '../platform/types.ts';
import type { SaveSession } from '../save/session.ts';
import { css } from '../ui/palette.ts';
import { FrameMeter } from './frame-meter.ts';
import type { PlatformConsole } from './platform-console.ts';
import type { SaveConsole } from './save-console.ts';
import type { SoundConsole } from './sound-console.ts';

export interface DebugDeps {
  game: Game;
  session: SaveSession;
  platform: Platform;
  warp: TimeWarp;
  saveConsole: SaveConsole;
  platformConsole: PlatformConsole;
  /** Звук (S3.3); без него раздела «Звук» нет. */
  soundConsole?: SoundConsole;
  now: () => number;
  /** Открыть/закрыть витрину интерфейса (S3.1). */
  kit?: (want?: boolean) => boolean;
  /** Открыть/закрыть демо «сочности» (S3.2). */
  juice?: (want?: boolean) => boolean;
}

export interface DebugConsole {
  speed(n: number): number;
  grant(res: string, amount: number | string): string;
  tier(): number;
  panel(show?: boolean): boolean;
  /** Витрина набора интерфейса: открыть, закрыть или переключить. */
  kit(show?: boolean): boolean;
  /** Демо «сочности»: открыть, закрыть или переключить. */
  juice(show?: boolean): boolean;
  info(): Record<string, unknown>;
}

/** Панель открыта адресом `?debug=1` (Яндексовский `?debug-mode=16` её не включает). */
export function debugRequested(search: string = location.search): boolean {
  return new URLSearchParams(search).get('debug') === '1';
}

const GRANTS = [1e3, 1e6, 1e9] as const;
const SKIPS: readonly [string, number][] = [
  ['+10 мин', 10],
  ['+1 ч', 60],
  ['+8 ч', 480],
];
const ROOT_ID = 'drevo-debug';
const REFRESH_MS = 250;
const NOOP = (): void => {};


// Функция, а не константа: на уровне модуля не должно быть вызовов — тогда релизная сборка
// выбрасывает модуль целиком.
const style = (): string => `
#${ROOT_ID}{position:fixed;z-index:10;top:calc(env(safe-area-inset-top,0px) + 4px);right:calc(env(safe-area-inset-right,0px) + 4px);
  width:300px;max-width:calc(100vw - 8px);max-height:calc(100vh - 8px);overflow:auto;box-sizing:border-box;
  font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;color:${css('parch-100')};
  background:${css('ink-900')}e6;border:1px solid ${css('gold-700')};border-radius:6px;touch-action:manipulation}
#${ROOT_ID} .hd{display:flex;gap:6px;align-items:center;padding:4px 6px;cursor:pointer;background:${css('ink-700')};border-radius:5px}
#${ROOT_ID} .hd b{color:${css('gold-300')}}
#${ROOT_ID} .bd{padding:4px 6px 6px}
#${ROOT_ID}.min .bd{display:none}
#${ROOT_ID} .sec{margin-top:6px;color:${css('parch-400')}}
#${ROOT_ID} .row{display:flex;flex-wrap:wrap;gap:3px;align-items:center;margin-top:3px}
#${ROOT_ID} .row .n{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#${ROOT_ID} button{font:inherit;color:${css('parch-100')};background:${css('bark-600')};border:1px solid ${css('bark-300')};
  border-radius:4px;padding:3px 6px;cursor:pointer;touch-action:manipulation}
#${ROOT_ID} button.on{background:${css('verm-500')};border-color:${css('gold-500')}}
#${ROOT_ID} button.warn{background:${css('verm-700')}}
#${ROOT_ID} textarea{width:100%;box-sizing:border-box;height:52px;font:inherit;user-select:text;-webkit-user-select:text}
#${ROOT_ID} .i{flex:1 1 100%;white-space:normal;word-break:break-word}
#${ROOT_ID} .msg{margin-top:6px;color:${css('zhiva-300')};word-break:break-all}
`;

type Child = Node | string;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  for (const k of kids) e.append(k);
  return e;
}

function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', { type: 'button', class: cls }, label);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

/** Числа для панели: коротко и одинаково на любом языке. */
const fmt = (x: Num | number): string => formatNum(x, { notation: 'short', locale: 'ru' });

export function installDebug(d: DebugDeps, show: boolean): DebugConsole {
  const { game, session, platform, warp } = d;
  const { resources: RESOURCES, tiers: TIERS } = CONTENT;
  const state = session.state;
  let root: HTMLDivElement | null = null;
  let timer: number | undefined;
  let refresh: () => void = NOOP;
  const meter = new FrameMeter();
  game.events.on(Core.Events.POST_RENDER, () => meter.frame(performance.now()));

  const maxTiers = TIERS.filter((x) => x.available).length;

  const api: DebugConsole = {
    speed: (n) => {
      warp.setSpeed(n);
      refresh();
      return warp.speed;
    },
    grant: (res, amount) => {
      if (!RESOURCES.some((r) => r.id === res)) throw new Error(`grant: нет ресурса ${res}`);
      gain(state, res, Num.from(amount));
      refresh();
      return getRes(state, res).toString();
    },
    tier: () => {
      if (state.tiers < maxTiers) {
        state.tiers += 1;
        syncPlots(state, d.now());
      }
      refresh();
      return state.tiers;
    },
    panel: (want = root === null) => {
      if (want && !root) mount();
      else if (!want && root) unmount();
      return root !== null;
    },
    kit: (want) => d.kit?.(want) ?? false,
    juice: (want) => d.juice?.(want) ?? false,
    info: () => ({
      fps: Math.round(meter.read()?.fps ?? 0),
      frameMs: Number((meter.read()?.avgMs ?? 0).toFixed(1)),
      worstFrameMs: Math.round(meter.read()?.maxMs ?? 0),
      speed: warp.speed,
      warpedSeconds: Math.round(warp.totalMs / 1000),
      playSeconds: Math.round(state.playSeconds),
      tiers: state.tiers,
      resources: Object.fromEntries(RESOURCES.map((r) => [r.id, getRes(state, r.id).toString()])),
      panel: root !== null,
    }),
  };

  function say(msg: string): void {
    const m = root?.querySelector('.msg');
    if (m) m.textContent = msg;
  }

  function mount(): void {
    if (!document.getElementById(`${ROOT_ID}-style`)) document.head.append(el('style', { id: `${ROOT_ID}-style` }, style()));
    const r = el('div', { id: ROOT_ID });
    root = r;

    const fps = el('span', { class: 'fps' });
    const head = el('div', { class: 'hd' }, el('b', {}, 'Отладка'), fps);
    head.addEventListener('click', () => r.classList.toggle('min'));

    // Время
    const speedBtns = WARP_SPEEDS.map((n) => {
      const b = button(`×${n}`, () => api.speed(n));
      b.dataset['speed'] = String(n);
      return b;
    });
    const skipBtns = SKIPS.map(([label, min]) =>
      button(label, () => {
        d.saveConsole.away(min);
        say(`Пропущено ${label.slice(1)}: доход в отсутствие начислится в следующем кадре`);
      }),
    );
    const timeInfo = el('span', { class: 'i' });

    // Ресурсы
    const resRows = RESOURCES.map((res) => {
      const amount = el('span', { class: 'n' });
      const row = el(
        'div',
        { class: 'row', 'data-res': res.id },
        amount,
        ...GRANTS.map((g) => button(`+${fmt(g)}`, () => api.grant(res.id, g))),
      );
      return { res, amount, row };
    });
    const tierInfo = el('span', { class: 'n' });

    // Сохранение
    const area = el('textarea', { placeholder: 'DREVO1.…', spellcheck: 'false' });
    area.style.display = 'none';
    let resetArmed = 0;
    const resetBtn = button(
      'Сброс',
      () => {
        if (Date.now() - resetArmed > 3000) {
          resetArmed = Date.now();
          resetBtn.textContent = 'Точно?';
          say('Нажмите «Точно?» ещё раз в течение 3 с, чтобы стереть прогресс');
          return;
        }
        resetArmed = 0;
        resetBtn.textContent = 'Сброс';
        warp.setSpeed(1);
        d.saveConsole.reset();
        say('Прогресс сброшен');
        refresh();
      },
      'warn',
    );
    const saveInfo = el('span', { class: 'i' });

    // Звук
    const snd = d.soundConsole;
    const soundInfo = el('span', { class: 'i' });
    const sfxBtn = snd ? button('Эффекты', () => snd.set({ sound: !snd.status().settings.sound })) : null;
    const musicBtn = snd ? button('Музыка', () => snd.set({ music: !snd.status().settings.music })) : null;

    // Платформа
    const platInfo = el('span', { class: 'i' });
    const mockOnly = platform.kind === 'mock';

    const body = el(
      'div',
      { class: 'bd' },
      el('div', { class: 'sec' }, 'Время'),
      el('div', { class: 'row' }, ...speedBtns, ...skipBtns),
      el('div', { class: 'row' }, timeInfo),
      el('div', { class: 'sec' }, 'Ресурсы'),
      ...resRows.map((x) => x.row),
      el('div', { class: 'row' }, tierInfo, button('Ярус +1', () => api.tier())),
      el('div', { class: 'sec' }, 'Интерфейс'),
      el(
        'div',
        { class: 'row' },
        button('Витрина', () => say(api.kit() ? 'Витрина открыта: «Выйти» — назад к игре' : 'Витрина закрыта')),
        button('Сочность', () => say(api.juice() ? 'Демо «сочности» открыто: «Выйти» — назад к игре' : 'Демо «сочности» закрыто')),
      ),
      el('div', { class: 'sec' }, 'Сохранение'),
      el(
        'div',
        { class: 'row' },
        button('Записать', () => say(d.saveConsole.save() ? 'Записано' : 'Не записано — см. консоль')),
        button('Экспорт', () => {
          area.style.display = '';
          area.value = d.saveConsole.export();
          say('Строка в поле ниже (и в буфере обмена, если браузер разрешил)');
        }),
        button('Импорт', () => {
          if (area.style.display === 'none' || area.value.trim() === '') {
            area.style.display = '';
            area.value = '';
            area.focus();
            say('Вставьте строку DREVO1.… и нажмите «Импорт» ещё раз');
            return;
          }
          try {
            const issues = d.saveConsole.import(area.value.trim());
            say(issues.length ? `Загружено с замечаниями: ${issues.length}` : 'Загружено');
          } catch (e) {
            say(`Не загружено: ${e instanceof Error ? e.message : String(e)}`);
          }
          refresh();
        }),
        resetBtn,
      ),
      area,
      el('div', { class: 'row' }, saveInfo),
      snd && sfxBtn && musicBtn
        ? el(
            'div',
            {},
            el('div', { class: 'sec' }, 'Звук'),
            el('div', { class: 'row' }, soundInfo),
            el(
              'div',
              { class: 'row' },
              sfxBtn,
              musicBtn,
              button('Тема', () => {
                const next = snd.status().music.wanted === 'heart' ? 'dusk' : 'heart';
                snd.music(next);
                say(`Тема: ${next}`);
              }),
              button('Проба', () => say(snd.play('reward') === null ? 'Тишина: ' + (snd.status().reasons.join(', ') || 'эффекты выключены') : 'Играет «награда»')),
            ),
          )
        : '',
      el('div', { class: 'sec' }, 'Платформа'),
      el('div', { class: 'row' }, platInfo),
      mockOnly
        ? el(
            'div',
            { class: 'row' },
            button('Пауза', () => d.platformConsole.pause()),
            button('Продолжить', () => d.platformConsole.resume()),
          )
        : '',
      el('div', { class: 'msg' }),
    );
    r.append(head, body);
    document.body.append(r);

    refresh = () => {
      const m = meter.read();
      fps.textContent = m
        ? `FPS ${Math.round(m.fps)} · ${Math.round(m.avgMs)}/${Math.round(m.maxMs)} мс · ×${warp.speed}`
        : `FPS — · ×${warp.speed}`;
      for (const b of speedBtns) b.classList.toggle('on', Number(b.dataset['speed']) === warp.speed);
      timeInfo.textContent = `В игре ${formatClock(state.playSeconds)} · ускорением +${formatClock(warp.totalMs / 1000)}`;
      for (const x of resRows) x.amount.textContent = `${t(textKey('res', x.res.id))}: ${fmt(getRes(state, x.res.id))}`;
      tierInfo.textContent = `Ярусов: ${state.tiers} из ${maxTiers}`;
      const last = session.autosaver.lastSavedAt;
      const res = session.lastResult;
      saveInfo.textContent =
        (last === null ? 'Ещё не записано' : `Записано ${Math.max(0, Math.round((d.now() - last) / 1000))} с назад`) +
        (res && !res.ok ? ` · ошибка: ${res.reason}` : '') +
        (session.store.blocked ? ' · заблокировано (новая версия)' : '');
      if (snd && sfxBtn && musicBtn) {
        const a = snd.status();
        sfxBtn.classList.toggle('on', a.settings.sound);
        musicBtn.classList.toggle('on', a.settings.music);
        const tracks = a.music.tracks.map((x) => `${x.id} ${Math.round(x.gain * 100)}%${x.rising ? '↑' : '↓'}`).join(', ');
        soundInfo.textContent =
          `${a.context} · ${a.silent ? `тишина (${a.reasons.join(', ')})` : 'звучит'} · голосов ${a.voices} · сыграно ${a.played}` +
          ` · музыка: ${tracks || '—'}` +
          (a.music.loading.length ? ` · рендер ${a.music.loading.join(', ')}` : '') +
          (a.errors ? ` · ошибок ${a.errors}` : '');
      }
      const s = platform.status();
      const g = s.gameplay;
      platInfo.textContent =
        `${s.kind} · ${s.lang} · часы: ${s.clock} · ${g.ready ? 'ready' : 'загрузка'} · ` +
        `${g.platformPaused ? 'пауза' : g.active ? 'идёт' : 'стоп'}` +
        (g.reasons.length ? ` (${g.reasons.join(', ')})` : '') +
        ` · start ${g.starts}/stop ${g.stops}` +
        (s.fallback ? ` · заглушка: ${s.fallback}` : '');
    };
    refresh();
    timer = window.setInterval(() => refresh(), REFRESH_MS);
  }

  function unmount(): void {
    window.clearInterval(timer);
    root?.remove();
    root = null;
    refresh = NOOP;
  }

  (window as unknown as { drevoDebug: DebugConsole }).drevoDebug = api;
  if (show) mount();
  return api;
}
