/**
 * Текстуры интерфейса, нарисованные кодом (S3.1). Настоящие ассеты рамок и кнопок нарисуют на S4;
 * до тех пор компоненты берут эти, а ключи и размеры нарезки (SLICE) останутся теми же —
 * замена ассета не потребует менять компоненты.
 *
 * Текстуры в 2× (TEX_SCALE пикселей на логическую единицу), как ассеты по арт-библии.
 * Рисуются один раз на игру, в CanvasTexture: работает и в WebGL, и в Canvas.
 */
import type { Scene } from 'phaser';
import { BUTTON, type ButtonVariant } from '../theme.ts';
import { css, type PaletteToken } from '../palette.ts';
import { ART } from '../../art/manifest.ts';

/** Пикселей текстуры на логическую единицу. */
export const TEX_SCALE = 2;

export const TEX = {
  panel: 'ui-panel',
  card: 'ui-card',
  cardHi: 'ui-card-hi',
  barTrack: 'ui-bar-track',
  barFill: 'ui-bar-fill',
  ribbon: 'ui-ribbon',
  badge: 'ui-badge',
  medal: 'ui-medal',
  medalActive: 'ui-medal-active',
  pill: 'ui-pill',
  focus: 'ui-focus',
} as const;

export function buttonTex(v: ButtonVariant): string {
  return `ui-btn-${v}`;
}

export const ICONS = ['tree', 'tasks', 'upgrades', 'roots', 'settings', 'close', 'plus', 'zhiva', 'skazy', 'dary', 'gems', 'lock'] as const;
export type IconName = (typeof ICONS)[number];
export function iconTex(name: IconName): string {
  return `ui-ico-${name}`;
}
/** Сторона иконки в логических единицах. */
export const ICON_SIZE = 64;

type Slice = readonly [number, number, number, number];
type SliceKey = 'panel' | 'card' | 'button' | 'bar' | 'ribbon' | 'pill' | 'focus';

/**
 * Нарезка nine-slice в пикселях текстуры: [left, right, top, bottom].
 * Значения по умолчанию — для текстур, нарисованных кодом. Если рисованный ассет загрузился
 * (PreloadScene → markArt), ensureUiTextures подставляет нарезку из src/art/manifest.ts:
 * компоненты читают SLICE при создании, а создаются они после ensureUiTextures.
 */
export const SLICE: Record<SliceKey, Slice> = {
  panel: [56, 56, 56, 56],
  card: [36, 36, 36, 36],
  button: [52, 52, 52, 52],
  bar: [24, 24, 0, 0],
  ribbon: [8, 8, 0, 0],
  pill: [40, 40, 40, 40],
  focus: [40, 40, 40, 40],
};

/** Ключи текстур, загруженных из рисованных ассетов (а не нарисованных кодом). */
const ART_KEYS = new Set<string>();

/** Отметить, что текстура key — рисованный ассет (зовёт PreloadScene после загрузки). */
export function markArt(key: string): void {
  ART_KEYS.add(key);
}

/** Текстура key — рисованный ассет. */
export function isArt(key: string): boolean {
  return ART_KEYS.has(key);
}

/** Рёбра кромки повторяются (а не тянутся) только у панели, нарисованной кодом: у рисованной кромка ровная. */
export function tilesEdges(key: string): boolean {
  return key === TEX.panel && !isArt(key);
}

/** Доля медальона активной вкладки, которую занимает круг (у рисованного — из манифеста). */
export function activeRingShare(): number {
  return isArt(TEX.medalActive) ? ART.geom.activeRing : 0.78;
}

type Ctx = CanvasRenderingContext2D;

function canvas(scene: Scene, key: string, w: number, h: number, draw: (c: Ctx, w: number, h: number) => void): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, w, h);
  if (!tex) return;
  const c = tex.getContext();
  c.clearRect(0, 0, w, h);
  draw(c, w, h);
  tex.refresh();
}

/**
 * Скруглённый прямоугольник своим контуром: `CanvasRenderingContext2D.roundRect` появился
 * только в Chrome 99 и Safari 16, на старых телефонах (и в Chromium 92 Computer) его нет.
 */
function roundPath(c: Ctx, x: number, y: number, w: number, h: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  roundPath(c, x, y, w, h, r);
}

function fill(c: Ctx, t: PaletteToken): void {
  c.fillStyle = css(t);
  c.fill();
}

function diamond(c: Ctx, x: number, y: number, r: number, f: PaletteToken, line: PaletteToken | null = 'ink-900'): void {
  c.beginPath();
  c.moveTo(x, y - r);
  c.lineTo(x + r, y);
  c.lineTo(x, y + r);
  c.lineTo(x - r, y);
  c.closePath();
  fill(c, f);
  if (line) {
    c.strokeStyle = css(line);
    c.lineWidth = 2;
    c.stroke();
  }
}

/**
 * Рамка панели как на макетах: тёмный контур, полоса киновари с золотыми линиями и ромбами,
 * золотые розетки в углах, пергамент внутри. Кромка (32 px между углами) — ровно один период
 * орнамента: NineSlice повторяет её (tileX/tileY), а не растягивает.
 */
function drawPanel(c: Ctx, w: number, h: number): void {
  const b = 22; // ширина полосы рамки
  rr(c, 1, 1, w - 2, h - 2, 26);
  fill(c, 'ink-900');
  rr(c, 4, 4, w - 8, h - 8, 23);
  fill(c, 'verm-500');
  // Золотые линии вдоль полосы.
  c.strokeStyle = css('gold-500');
  c.lineWidth = 2;
  rr(c, 8, 8, w - 16, h - 16, 19);
  c.stroke();
  rr(c, b + 2, b + 2, w - 2 * b - 4, h - 2 * b - 4, 10);
  c.stroke();
  // Пергамент с лёгкой тенью у края.
  rr(c, b + 4, b + 4, w - 2 * b - 8, h - 2 * b - 8, 8);
  fill(c, 'parch-400');
  rr(c, b + 8, b + 8, w - 2 * b - 16, h - 2 * b - 16, 6);
  fill(c, 'parch-300');
  // Ромбы орнамента — по центру каждого периода кромки (32 px, середина = 72 для ширины 144).
  const mid = (b + 8) / 2 + 1;
  for (const x of [w / 2]) {
    diamond(c, x, mid, 6, 'gold-300', null);
    diamond(c, x, h - mid, 6, 'gold-300', null);
  }
  for (const y of [h / 2]) {
    diamond(c, mid, y, 6, 'gold-300', null);
    diamond(c, w - mid, y, 6, 'gold-300', null);
  }
  // Розетки в углах.
  for (const [x, y] of [
    [mid + 2, mid + 2],
    [w - mid - 2, mid + 2],
    [mid + 2, h - mid - 2],
    [w - mid - 2, h - mid - 2],
  ] as const) {
    c.beginPath();
    c.arc(x, y, 14, 0, Math.PI * 2);
    fill(c, 'ink-900');
    c.beginPath();
    c.arc(x, y, 11, 0, Math.PI * 2);
    fill(c, 'gold-500');
    c.beginPath();
    c.arc(x, y, 5, 0, Math.PI * 2);
    fill(c, 'verm-500');
  }
}

function drawCard(c: Ctx, w: number, h: number, hi: boolean): void {
  rr(c, 1, 1, w - 2, h - 2, 18);
  fill(c, hi ? 'gold-500' : 'bark-300');
  rr(c, 4, 4, w - 8, h - 8, 15);
  fill(c, 'parch-500');
  rr(c, 4, 4, w - 8, h - 10, 15);
  fill(c, hi ? 'parch-300' : 'parch-400');
}

function drawButton(c: Ctx, w: number, h: number, v: ButtonVariant): void {
  const s = BUTTON[v];
  rr(c, 1, 1, w - 2, h - 2, 26);
  fill(c, 'ink-900');
  rr(c, 4, 4, w - 8, h - 8, 23);
  fill(c, s.rim);
  rr(c, 9, 9, w - 18, h - 18, 18);
  fill(c, s.fill);
  // Блик сверху и тень снизу — плашка выпуклая (арт-библия: «лёгкий блик»).
  c.save();
  rr(c, 9, 9, w - 18, h - 18, 18);
  c.clip();
  c.globalAlpha = 0.55;
  rr(c, 16, 13, w - 32, 14, 7);
  fill(c, s.light);
  c.globalAlpha = 0.25;
  c.fillStyle = css('ink-900');
  c.fillRect(0, h - 22, w, 14);
  c.restore();
}

function drawBar(c: Ctx, w: number, h: number, track: boolean): void {
  rr(c, 0, 0, w, h, h / 2);
  fill(c, 'ink-900');
  rr(c, 3, 3, w - 6, h - 6, (h - 6) / 2);
  fill(c, track ? 'teal-900' : 'green-400');
  if (!track) {
    c.globalAlpha = 0.6;
    rr(c, 10, 7, w - 20, 6, 3);
    fill(c, 'zhiva-300');
    c.globalAlpha = 1;
  }
}

/** Лента вкладок: киноварь с двумя золотыми линиями; повторяется по ширине. */
function drawRibbon(c: Ctx, w: number, h: number): void {
  c.fillStyle = css('ink-900');
  c.fillRect(0, 0, w, h);
  c.fillStyle = css('verm-500');
  c.fillRect(0, 4, w, h - 8);
  c.fillStyle = css('gold-500');
  c.fillRect(0, 14, w, 4);
  c.fillRect(0, h - 18, w, 4);
  diamond(c, w / 2, h / 2, 8, 'gold-300', null);
}

function drawMedal(c: Ctx, w: number, active: boolean): void {
  const r = w / 2;
  if (active) diamond(c, r, r, r - 2, 'gold-500');
  const rad = active ? r * 0.78 : r - 3;
  c.beginPath();
  c.arc(r, r, rad, 0, Math.PI * 2);
  fill(c, 'ink-900');
  c.beginPath();
  c.arc(r, r, rad - 4, 0, Math.PI * 2);
  fill(c, active ? 'gold-300' : 'gold-500');
  c.beginPath();
  c.arc(r, r, rad - 12, 0, Math.PI * 2);
  fill(c, 'teal-900');
}

function drawBadge(c: Ctx, w: number): void {
  const r = w / 2;
  diamond(c, r, r, r - 2, 'gold-500');
  diamond(c, r, r, r - 9, 'verm-500', null);
}

function drawPill(c: Ctx, w: number, h: number): void {
  rr(c, 1, 1, w - 2, h - 2, 38);
  c.fillStyle = '#ffffff';
  c.fill();
}

/** Рамка фокуса с клавиатуры: двойной контур, виден на любом фоне. */
function drawFocus(c: Ctx, w: number, h: number): void {
  c.lineWidth = 8;
  rr(c, 4, 4, w - 8, h - 8, 30);
  c.strokeStyle = css('ink-900');
  c.stroke();
  c.lineWidth = 4;
  c.strokeStyle = css('gold-300');
  c.stroke();
}

/** Иконки-заглушки: простые силуэты светлым по прозрачному. Настоящие — ассеты UI-xx на S4. */
function drawIcon(c: Ctx, s: number, name: IconName): void {
  const k = s / 128;
  c.save();
  c.scale(k, k);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const light = css('parch-100');
  const ink = css('ink-900');
  const strokeFill = (f: string): void => {
    c.lineWidth = 10;
    c.strokeStyle = ink;
    c.stroke();
    c.fillStyle = f;
    c.fill();
  };
  switch (name) {
    case 'tree':
      c.beginPath();
      c.arc(64, 50, 34, 0, Math.PI * 2);
      strokeFill(css('green-400'));
      c.beginPath();
      c.rect(56, 72, 16, 40);
      strokeFill(css('bark-300'));
      break;
    case 'tasks':
      c.beginPath();
      roundPath(c, 30, 22, 68, 86, 10);
      strokeFill(light);
      c.lineWidth = 7;
      c.strokeStyle = ink;
      for (const y of [48, 66, 84]) {
        c.beginPath();
        c.moveTo(44, y);
        c.lineTo(84, y);
        c.stroke();
      }
      break;
    case 'upgrades':
      c.beginPath();
      c.moveTo(64, 18);
      c.lineTo(104, 62);
      c.lineTo(80, 62);
      c.lineTo(80, 108);
      c.lineTo(48, 108);
      c.lineTo(48, 62);
      c.lineTo(24, 62);
      c.closePath();
      strokeFill(css('zhiva-500'));
      break;
    case 'roots':
      c.lineWidth = 22;
      c.strokeStyle = ink;
      for (const pass of [0, 1]) {
        if (pass) {
          c.lineWidth = 12;
          c.strokeStyle = css('bark-300');
        }
        c.beginPath();
        c.moveTo(64, 16);
        c.lineTo(64, 60);
        c.quadraticCurveTo(64, 80, 30, 108);
        c.moveTo(64, 60);
        c.quadraticCurveTo(64, 80, 98, 108);
        c.moveTo(64, 70);
        c.lineTo(64, 112);
        c.stroke();
      }
      break;
    case 'settings':
      c.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const r = i % 2 ? 36 : 48;
        c.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
      }
      c.closePath();
      strokeFill(css('sky-200'));
      c.beginPath();
      c.arc(64, 64, 14, 0, Math.PI * 2);
      c.fillStyle = ink;
      c.fill();
      break;
    case 'close':
    case 'plus':
      c.save();
      c.translate(64, 64);
      if (name === 'close') c.rotate(Math.PI / 4);
      for (const [w, col] of [
        [30, ink],
        [16, light],
      ] as const) {
        c.lineWidth = w;
        c.strokeStyle = col;
        c.beginPath();
        c.moveTo(-36, 0);
        c.lineTo(36, 0);
        c.moveTo(0, -36);
        c.lineTo(0, 36);
        c.stroke();
      }
      c.restore();
      break;
    case 'zhiva':
      c.beginPath();
      c.moveTo(64, 14);
      c.bezierCurveTo(100, 60, 100, 112, 64, 112);
      c.bezierCurveTo(28, 112, 28, 60, 64, 14);
      strokeFill(css('zhiva-500'));
      break;
    case 'skazy':
      c.beginPath();
      roundPath(c, 22, 30, 84, 70, 12);
      strokeFill(css('parch-100'));
      c.beginPath();
      c.moveTo(64, 34);
      c.lineTo(64, 96);
      c.lineWidth = 6;
      c.strokeStyle = ink;
      c.stroke();
      break;
    case 'dary':
      c.beginPath();
      c.arc(64, 70, 38, 0, Math.PI * 2);
      strokeFill(css('bark-300'));
      c.beginPath();
      c.ellipse(64, 38, 30, 14, 0, 0, Math.PI * 2);
      strokeFill(css('bark-500'));
      break;
    case 'gems':
      c.beginPath();
      c.moveTo(30, 48);
      c.lineTo(50, 24);
      c.lineTo(78, 24);
      c.lineTo(98, 48);
      c.lineTo(64, 106);
      c.closePath();
      strokeFill(css('verm-300'));
      break;
    case 'lock':
      c.beginPath();
      c.arc(64, 56, 24, Math.PI, 0);
      c.lineWidth = 22;
      c.strokeStyle = ink;
      c.stroke();
      c.lineWidth = 10;
      c.strokeStyle = css('gold-500');
      c.stroke();
      c.beginPath();
      roundPath(c, 32, 56, 64, 52, 10);
      strokeFill(css('gold-500'));
      break;
  }
  c.restore();
}

/** Создать все текстуры интерфейса (один раз на игру; повторный вызов ничего не делает). */
export function ensureUiTextures(scene: Scene): void {
  const art = (key: string, k: SliceKey, slice: readonly number[]): void => {
    if (isArt(key) && scene.textures.exists(key)) SLICE[k] = [slice[0]!, slice[1]!, slice[2]!, slice[3]!];
  };
  art(TEX.panel, 'panel', ART.slice.panel);
  art(TEX.card, 'card', ART.slice.card);
  art(buttonTex('buy'), 'button', ART.slice.button);
  art(TEX.barTrack, 'bar', ART.slice.bar);
  art(TEX.ribbon, 'ribbon', ART.slice.ribbon);
  canvas(scene, TEX.panel, 144, 144, drawPanel);
  canvas(scene, TEX.card, 96, 96, (c, w, h) => drawCard(c, w, h, false));
  canvas(scene, TEX.cardHi, 96, 96, (c, w, h) => drawCard(c, w, h, true));
  for (const v of Object.keys(BUTTON) as ButtonVariant[]) canvas(scene, buttonTex(v), 128, 128, (c, w, h) => drawButton(c, w, h, v));
  canvas(scene, TEX.barTrack, 64, 48, (c, w, h) => drawBar(c, w, h, true));
  canvas(scene, TEX.barFill, 64, 48, (c, w, h) => drawBar(c, w, h, false));
  canvas(scene, TEX.ribbon, 32, 128, drawRibbon);
  canvas(scene, TEX.medal, 176, 176, (c, w) => drawMedal(c, w, false));
  canvas(scene, TEX.medalActive, 176, 176, (c, w) => drawMedal(c, w, true));
  canvas(scene, TEX.badge, 64, 64, (c, w) => drawBadge(c, w));
  canvas(scene, TEX.pill, 96, 96, drawPill);
  canvas(scene, TEX.focus, 96, 96, drawFocus);
  for (const n of ICONS) canvas(scene, iconTex(n), ICON_SIZE * TEX_SCALE, ICON_SIZE * TEX_SCALE, (c, w) => drawIcon(c, w, n));
}
