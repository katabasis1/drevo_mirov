/**
 * Адаптивная раскладка экрана (S2.2). Чистая функция без Phaser и DOM: проверяется тестами в Node.
 *
 * Логические единицы: короткая сторона окна = 720 (арт-библия, раздел 10). Всё, что рисуют сцены,
 * задаётся в логических единицах; в пиксели холста их переводит `unit`.
 *
 * Плотность пикселей — не выше MAX_DPR и не выше, чем позволяет предел пикселей холста.
 */
import { LOGICAL_SHORT_SIDE, MAX_CANVAS_PIXELS, MAX_CANVAS_SIDE, MAX_DPR } from '../config.ts';

export interface Insets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface ViewportInput {
  /** Размер области игры в CSS-пикселях. */
  readonly cssWidth: number;
  readonly cssHeight: number;
  /** window.devicePixelRatio. */
  readonly devicePixelRatio: number;
  /** Безопасные отступы (вырез камеры, полоска «домой») в CSS-пикселях. */
  readonly safe?: Insets;
  /**
   * Есть что показать во второй панели (помощники, S4). Пока её нет, место под неё
   * не держим: иначе Древо и плашка сжимаются в узкую колонку, а справа пусто.
   */
  readonly sidePanel?: boolean;
}

export const ORIENTATION = { portrait: 'portrait', landscape: 'landscape' } as const;
export type Orientation = (typeof ORIENTATION)[keyof typeof ORIENTATION];

export interface Layout {
  readonly orientation: Orientation;
  /** Размер области игры в CSS-пикселях (целые, не меньше 1). */
  readonly cssWidth: number;
  readonly cssHeight: number;
  /** Итоговая плотность: пикселей холста на CSS-пиксель. */
  readonly dpr: number;
  /** Размер холста в пикселях. */
  readonly pxWidth: number;
  readonly pxHeight: number;
  /** Пикселей холста на логическую единицу. */
  readonly unit: number;
  /** Размер экрана в логических единицах: короткая сторона = 720. */
  readonly width: number;
  readonly height: number;
  /** Безопасные отступы в логических единицах. */
  readonly safe: Insets;
  /** Безопасная область в логических единицах. */
  readonly safeRect: Rect;
  /** Области экрана в логических единицах. */
  readonly topBar: Rect;
  readonly tabs: Rect;
  /** Главная панель (улучшения). В портрете — над вкладками, в ландшафте — слева. */
  readonly panel: Rect;
  /** Вторая панель (помощники) — только в широком ландшафте, иначе null. */
  readonly sidePanel: Rect | null;
  /** Где виден мир. Фон мира рисуется на весь экран, а Древо вписывается в эту область. */
  readonly world: Rect;
}

/** Размеры областей интерфейса в логических единицах. */
export const UI_SIZE = {
  margin: 16,
  topBarH: 72,
  tabsH: 104,
  tabsMaxW: 600,
  topBarMaxW: 640,
  /** Высота панели в портрете: доля высоты экрана с пределами. */
  panelShare: 0.3,
  panelMinH: 260,
  panelMaxH: 480,
  /** Ширина боковой панели в ландшафте: доля ширины с пределами. */
  sideShare: 0.25,
  /** Без второй панели левая чуть шире: ×1/×10/МАКС и цены не ужимаются. */
  sideShareSolo: 0.3,
  sideMinW: 300,
  sideMaxW: 420,
  /** Наименьшая ширина мира между панелями, при которой показываем вторую панель. */
  worldMinW: 560,
  /** Высота рисованной ленты вкладок: панель в ландшафте кончается над ней, а не уходит под неё. */
  ribbonH: 84,
} as const;

/** Ярус 640×440 вместе с корой вокруг: по нему подбирается раскладка. */
export const TIER_BOX = { w: 720, h: 520 } as const;

const ZERO: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function finite(v: number, fallback: number): number {
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** Плотность пикселей: не выше MAX_DPR, не ниже 1 и с учётом пределов холста. */
export function pickDpr(cssWidth: number, cssHeight: number, devicePixelRatio: number): number {
  let dpr = clamp(finite(devicePixelRatio, 1), 1, MAX_DPR);
  const area = cssWidth * cssHeight;
  if (area * dpr * dpr > MAX_CANVAS_PIXELS) dpr = Math.sqrt(MAX_CANVAS_PIXELS / area);
  const side = Math.max(cssWidth, cssHeight);
  if (side * dpr > MAX_CANVAS_SIDE) dpr = MAX_CANVAS_SIDE / side;
  // Огромные окна (больше предела даже при плотности 1) рисуем с плотностью меньше 1:
  // браузер растянет холст, зато видеопамять не кончится.
  return Math.round(dpr * 1000) / 1000;
}

interface Regions {
  readonly orientation: Orientation;
  readonly topBar: Rect;
  readonly tabs: Rect;
  readonly panel: Rect;
  readonly sidePanel: Rect | null;
  readonly world: Rect;
}

function buildRegions(orientation: Orientation, width: number, height: number, safeRect: Rect, wantSide: boolean): Regions {
  const m = UI_SIZE.margin;
  let topBar: Rect;
  let tabs: Rect;
  let panel: Rect;
  let sidePanel: Rect | null = null;
  let world: Rect;

  if (orientation === ORIENTATION.portrait) {
    const innerX = safeRect.x + m;
    const innerW = safeRect.w - 2 * m;
    topBar = { x: innerX, y: safeRect.y + m / 2, w: innerW, h: UI_SIZE.topBarH };
    tabs = { x: safeRect.x, y: safeRect.y + safeRect.h - UI_SIZE.tabsH, w: safeRect.w, h: UI_SIZE.tabsH };
    const panelH = clamp(Math.round(height * UI_SIZE.panelShare), UI_SIZE.panelMinH, UI_SIZE.panelMaxH);
    panel = { x: innerX, y: tabs.y - panelH, w: innerW, h: panelH };
    const worldY = topBar.y + topBar.h;
    world = { x: safeRect.x, y: worldY, w: safeRect.w, h: Math.max(0, panel.y - worldY) };
  } else {
    const sideW = clamp(Math.round(width * (wantSide ? UI_SIZE.sideShare : UI_SIZE.sideShareSolo)), UI_SIZE.sideMinW, UI_SIZE.sideMaxW);
    const top = safeRect.y + m;
    const bottom = safeRect.y + safeRect.h - m;
    // Лента вкладок идёт от края до края: панель кончается над ней.
    const tabsY = safeRect.y + safeRect.h - UI_SIZE.tabsH;
    const panelBottom = Math.min(bottom, tabsY + (UI_SIZE.tabsH - UI_SIZE.ribbonH) / 2 - 2);
    panel = { x: safeRect.x + m, y: top, w: sideW, h: panelBottom - top };
    const twoPanels = wantSide && safeRect.w - 2 * (sideW + 2 * m) >= UI_SIZE.worldMinW;
    let worldX = panel.x + panel.w + m;
    let worldR = safeRect.x + safeRect.w - m;
    if (twoPanels) {
      sidePanel = { x: safeRect.x + safeRect.w - m - sideW, y: top, w: sideW, h: panelBottom - top };
      worldR = sidePanel.x - m;
    }
    worldX = Math.min(worldX, worldR);
    const worldW = worldR - worldX;
    const barW = Math.min(worldW, UI_SIZE.topBarMaxW);
    topBar = { x: worldX + (worldW - barW) / 2, y: safeRect.y + m / 2, w: barW, h: UI_SIZE.topBarH };
    const tabsW = Math.min(worldW, UI_SIZE.tabsMaxW);
    tabs = { x: worldX + (worldW - tabsW) / 2, y: safeRect.y + safeRect.h - UI_SIZE.tabsH, w: tabsW, h: UI_SIZE.tabsH };
    const worldY = topBar.y + topBar.h;
    world = { x: worldX, y: worldY, w: worldW, h: Math.max(0, tabs.y - worldY) };
  }

  return { orientation, topBar, tabs, panel, sidePanel, world };
}

export function computeLayout(input: ViewportInput): Layout {
  const cssWidth = Math.max(1, Math.round(finite(input.cssWidth, 1)));
  const cssHeight = Math.max(1, Math.round(finite(input.cssHeight, 1)));
  const dpr = pickDpr(cssWidth, cssHeight, input.devicePixelRatio);
  const pxWidth = Math.max(1, Math.round(cssWidth * dpr));
  const pxHeight = Math.max(1, Math.round(cssHeight * dpr));

  const shortCss = Math.min(cssWidth, cssHeight);
  const cssPerUnit = shortCss / LOGICAL_SHORT_SIDE;
  const unit = (Math.min(pxWidth, pxHeight)) / LOGICAL_SHORT_SIDE;
  const width = cssWidth / cssPerUnit;
  const height = cssHeight / cssPerUnit;

  const s = input.safe ?? ZERO;
  const toUnits = (v: number): number => Math.max(0, finite(v, 0)) / cssPerUnit;
  // Отступ не может съесть больше трети экрана: защита от странных значений env().
  const safe: Insets = {
    top: Math.min(toUnits(s.top), height / 3),
    right: Math.min(toUnits(s.right), width / 3),
    bottom: Math.min(toUnits(s.bottom), height / 3),
    left: Math.min(toUnits(s.left), width / 3),
  };
  const safeRect: Rect = {
    x: safe.left,
    y: safe.top,
    w: width - safe.left - safe.right,
    h: height - safe.top - safe.bottom,
  };

  // Портрет — когда окно выше, чем шире. Для почти квадратных окон выбираем ту раскладку,
  // где ярус Древа получается крупнее.
  const wantSide = input.sidePanel ?? false;
  let regions = buildRegions(ORIENTATION.landscape, width, height, safeRect, wantSide);
  if (cssHeight > cssWidth) {
    regions = buildRegions(ORIENTATION.portrait, width, height, safeRect, wantSide);
  } else {
    const alt = buildRegions(ORIENTATION.portrait, width, height, safeRect, wantSide);
    if (fitScale(alt.world, TIER_BOX.w, TIER_BOX.h) > fitScale(regions.world, TIER_BOX.w, TIER_BOX.h)) regions = alt;
  }
  const { orientation, topBar, tabs, panel, sidePanel, world } = regions;

  return {
    orientation,
    cssWidth,
    cssHeight,
    dpr,
    pxWidth,
    pxHeight,
    unit,
    width,
    height,
    safe,
    safeRect,
    topBar,
    tabs,
    panel,
    sidePanel,
    world,
  };
}

/** Масштаб, с которым содержимое размером contentW×contentH целиком помещается в rect (не больше maxScale). */
export function fitScale(rect: Rect, contentW: number, contentH: number, maxScale = 1): number {
  if (contentW <= 0 || contentH <= 0 || rect.w <= 0 || rect.h <= 0) return 0;
  return Math.min(maxScale, rect.w / contentW, rect.h / contentH);
}

/** Прямоугольник a целиком внутри b (с допуском на погрешность). */
export function rectInside(a: Rect, b: Rect, eps = 1e-6): boolean {
  return a.x >= b.x - eps && a.y >= b.y - eps && a.x + a.w <= b.x + b.w + eps && a.y + a.h <= b.y + b.h + eps;
}

/** Прямоугольники пересекаются (касание краями не считается). */
export function rectsOverlap(a: Rect, b: Rect, eps = 1e-6): boolean {
  return a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps;
}
