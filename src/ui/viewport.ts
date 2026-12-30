/**
 * Чтение окна браузера для раскладки (S2.2): размер области игры, плотность пикселей
 * и безопасные отступы из CSS `env(safe-area-inset-*)`.
 *
 * В разработке отступы можно подделать параметром `?safe=верх,право,низ,лево` (CSS-пиксели),
 * например `?safe=47,0,34,0` — так снимаются скриншоты «телефона с вырезом» в Computer.
 */
import type { Insets, ViewportInput } from './layout.ts';

let probe: HTMLDivElement | null = null;

/** Невидимый элемент, у которого отступы равны env(safe-area-inset-*). Браузер сам пересчитывает их при повороте. */
function safeProbe(): HTMLDivElement {
  if (probe) return probe;
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
    'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
  document.body.appendChild(el);
  probe = el;
  return el;
}

function px(v: string): number {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function debugSafe(): Insets | null {
  if (!__DEV__) return null;
  const raw = new URLSearchParams(window.location.search).get('safe');
  if (!raw) return null;
  const [top = 0, right = 0, bottom = 0, left = 0] = raw.split(',').map((v) => px(v));
  return { top, right, bottom, left };
}

export function readSafeInsets(): Insets {
  const fake = debugSafe();
  if (fake) return fake;
  const cs = getComputedStyle(safeProbe());
  return { top: px(cs.paddingTop), right: px(cs.paddingRight), bottom: px(cs.paddingBottom), left: px(cs.paddingLeft) };
}

/** Текущие размеры области игры. `parent` — элемент #game (position: fixed; inset: 0). */
export function readViewport(parent: HTMLElement): ViewportInput {
  const r = parent.getBoundingClientRect();
  return {
    cssWidth: r.width || window.innerWidth,
    cssHeight: r.height || window.innerHeight,
    devicePixelRatio: window.devicePixelRatio || 1,
    safe: readSafeInsets(),
  };
}

/**
 * Следит за изменением окна: поворот, клавиатура, панель браузера, перенос на другой монитор
 * (меняется devicePixelRatio). Вызывает onChange не чаще раза за кадр. Возвращает функцию отписки.
 */
export function watchViewport(onChange: () => void): () => void {
  let frame = 0;
  const schedule = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      onChange();
    });
  };
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  window.visualViewport?.addEventListener('resize', schedule);

  // devicePixelRatio меняется без resize при переносе окна на другой экран и при масштабе страницы.
  let mq: MediaQueryList | null = null;
  const onDpr = (): void => {
    schedule();
    listenDpr();
  };
  const listenDpr = (): void => {
    mq?.removeEventListener('change', onDpr);
    mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mq.addEventListener('change', onDpr);
  };
  listenDpr();

  return () => {
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', schedule);
    window.visualViewport?.removeEventListener('resize', schedule);
    mq?.removeEventListener('change', onDpr);
    if (frame) cancelAnimationFrame(frame);
  };
}
