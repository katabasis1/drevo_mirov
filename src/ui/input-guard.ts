/**
 * Страница ведёт себя как приложение (S2.2): нет прокрутки и «резинки», выделения текста,
 * контекстного меню, масштаба щипком, двойным касанием и Ctrl+колесо / Ctrl+«+».
 * Часть запретов уже есть в CSS index.html (touch-action, user-select, overscroll-behavior);
 * здесь — то, что CSS не покрывает (прежде всего iOS Safari).
 *
 * Требование модерации Яндекс Игр: игра не должна прокручивать страницу и показывать меню браузера.
 */
const PASSIVE_FALSE: AddEventListenerOptions = { passive: false };

function prevent(e: Event): void {
  if (e.cancelable) e.preventDefault();
}

/** Если браузер всё же сдвинул страницу (клавиатура на iOS), возвращаем её на место. */
function onScroll(): void {
  if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
}

/** Поля ввода (появятся в окне импорта сохранения) не трогаем. */
function isEditable(t: EventTarget | null): boolean {
  return t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA');
}

export function installInputGuard(target: Document = document): () => void {
  const offs: (() => void)[] = [];
  const on = <K extends keyof DocumentEventMap>(
    type: K,
    fn: (e: DocumentEventMap[K]) => void,
    opts: AddEventListenerOptions = PASSIVE_FALSE,
  ): void => {
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  };

  on('contextmenu', (e) => {
    if (!isEditable(e.target)) prevent(e);
  });
  on('selectstart', (e) => {
    if (!isEditable(e.target)) prevent(e);
  });
  on('dragstart', prevent);

  // Масштаб щипком и прокрутка пальцем (iOS игнорирует user-scalable=no).
  on('touchmove', (e) => {
    if (e.touches.length > 1 || !isEditable(e.target)) prevent(e);
  });
  for (const g of ['gesturestart', 'gesturechange', 'gestureend'] as const) {
    const fn = (e: Event): void => prevent(e);
    target.addEventListener(g, fn, PASSIVE_FALSE);
    offs.push(() => target.removeEventListener(g, fn, PASSIVE_FALSE));
  }

  // Двойное касание = масштаб в старых браузерах.
  let lastTouchEnd = 0;
  on('touchend', (e) => {
    const now = e.timeStamp;
    if (now - lastTouchEnd < 300 && !isEditable(e.target)) prevent(e);
    lastTouchEnd = now;
  });
  on('dblclick', prevent);

  // Ctrl/⌘ + колесо и тачпад-щипок на ПК.
  on('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) prevent(e);
  });
  // Ctrl/⌘ + «+», «−», «0», пробел и стрелки (прокрутка страницы).
  on('keydown', (e) => {
    if (isEditable(e.target)) return;
    if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) prevent(e);
    else if ([' ', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) prevent(e);
  });

  window.addEventListener('scroll', onScroll, { passive: true });
  offs.push(() => window.removeEventListener('scroll', onScroll));

  return () => {
    for (const off of offs) off();
  };
}
