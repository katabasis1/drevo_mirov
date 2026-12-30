import { GameObjects, Scene } from 'phaser';
import { t } from '../i18n/index.ts';
import { FONT_UI } from '../ui/fonts.ts';
import type { Layout, Rect } from '../ui/layout.ts';
import { color, css, type PaletteToken } from '../ui/palette.ts';
import { onLayout, sharpenTexts } from '../ui/screen.ts';
import { EVT, SCENE } from './keys.ts';

/** Ресурсы на верхней плашке (как в макете главного экрана). */
const TOP_RES: readonly PaletteToken[] = ['zhiva-500', 'parch-100', 'bark-300', 'verm-300'];
const TABS = ['tree', 'tasks', 'upgrades', 'roots', 'settings'] as const;
const ACTIVE_TAB = 2;

/**
 * Интерфейс поверх мира. В S2.2 — каркас областей по раскладке: верхняя плашка, панели, вкладки.
 * Настоящие компоненты (nine-slice, списки, кнопки) — S3.1.
 *
 * В разработке `?layout=1` показывает безопасную зону, область мира и размеры окна,
 * а касание рисует кольцо — проверка, что координаты ввода совпадают с картинкой.
 */
export class UIScene extends Scene {
  private g!: GameObjects.Graphics;
  private debug: GameObjects.Graphics | null = null;
  private texts: GameObjects.Text[] = [];
  private info: GameObjects.Text | null = null;

  constructor() {
    super(SCENE.ui);
  }

  create(): void {
    this.g = this.add.graphics();
    if (__DEV__ && new URLSearchParams(window.location.search).has('layout')) {
      this.debug = this.add.graphics();
      this.info = this.add.text(0, 0, '', { fontFamily: 'monospace', fontSize: '18px', color: css('parch-100'), backgroundColor: css('ink-900') });
      this.input.on('pointerdown', (p: { worldX: number; worldY: number }) => {
        this.debug?.lineStyle(4, color('zhiva-500')).strokeCircle(p.worldX, p.worldY, 24);
      });
    }
    onLayout(this, (l) => this.relayout(l));
    // UI запускается после World (PreloadScene.create), так что к этому моменту готовы обе сцены.
    this.game.events.emit(EVT.scenesReady);
  }

  private relayout(l: Layout): void {
    for (const txt of this.texts) txt.destroy();
    this.texts = [];
    const g = this.g.clear();

    this.drawTopBar(g, l.topBar);
    this.drawPanel(g, l.panel, t('ui.panel.upgrades'));
    if (l.sidePanel) this.drawPanel(g, l.sidePanel, t('ui.panel.helpers'));
    this.drawTabs(g, l.tabs);
    this.drawDebug(l);
    sharpenTexts(this.info ? [...this.texts, this.info] : this.texts, l);
  }

  private text(x: number, y: number, s: string, size: number, fill: PaletteToken, originX = 0.5): GameObjects.Text {
    const txt = this.add
      .text(x, y, s, { fontFamily: FONT_UI, fontSize: `${size}px`, fontStyle: '900', color: css(fill) })
      .setOrigin(originX, 0.5);
    this.texts.push(txt);
    return txt;
  }

  private drawTopBar(g: GameObjects.Graphics, r: Rect): void {
    g.fillStyle(color('ink-900')).fillRoundedRect(r.x, r.y, r.w, r.h, 14);
    g.fillStyle(color('parch-300')).fillRoundedRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6, 12);
    const slot = r.w / TOP_RES.length;
    TOP_RES.forEach((c, i) => {
      const cx = r.x + slot * i;
      const cy = r.y + r.h / 2;
      if (i > 0) this.diamond(g, cx, cy, 10, 'verm-500');
      g.fillStyle(color('ink-900')).fillCircle(cx + 34, cy, 22);
      g.fillStyle(color(c)).fillCircle(cx + 34, cy, 18);
      this.text(cx + 64, cy, '0', 26, 'ink-900', 0);
    });
  }

  private drawPanel(g: GameObjects.Graphics, r: Rect, title: string): void {
    if (r.w <= 0 || r.h <= 0) return;
    g.fillStyle(color('ink-900')).fillRoundedRect(r.x, r.y, r.w, r.h, 18);
    g.fillStyle(color('verm-500')).fillRoundedRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 16);
    g.fillStyle(color('parch-300')).fillRoundedRect(r.x + 10, r.y + 10, r.w - 20, r.h - 20, 10);
    for (const [x, y] of [
      [r.x + 10, r.y + 10],
      [r.x + r.w - 10, r.y + 10],
      [r.x + 10, r.y + r.h - 10],
      [r.x + r.w - 10, r.y + r.h - 10],
    ] as const) {
      g.fillStyle(color('ink-900')).fillCircle(x, y, 11);
      g.fillStyle(color('gold-500')).fillCircle(x, y, 8);
    }
    this.text(r.x + r.w / 2, r.y + 40, title, 26, 'ink-700');

    // Заглушки карточек: медальон, полоса уровня, кнопка «Купить».
    const rowH = 84;
    const gap = 10;
    const top = r.y + 70;
    const rows = Math.max(0, Math.floor((r.h - 80 + gap) / (rowH + gap)));
    for (let i = 0; i < rows; i++) {
      const y = top + i * (rowH + gap);
      const x = r.x + 22;
      const w = r.w - 44;
      g.fillStyle(color('parch-400')).fillRoundedRect(x, y, w, rowH, 12);
      g.fillStyle(color('gold-500')).fillCircle(x + 42, y + rowH / 2, 32);
      g.fillStyle(color('green-600')).fillCircle(x + 42, y + rowH / 2, 27);
      const btnW = Math.min(120, w * 0.3);
      const barX = x + 86;
      const barW = Math.max(0, w - 86 - btnW - 22);
      g.fillStyle(color('ink-900')).fillRoundedRect(barX - 2, y + rowH / 2 - 9, barW + 4, 18, 9);
      g.fillStyle(color('teal-900')).fillRoundedRect(barX, y + rowH / 2 - 7, barW, 14, 7);
      g.fillStyle(color('green-400')).fillRoundedRect(barX, y + rowH / 2 - 7, barW * (0.3 + 0.2 * i) % barW || 14, 14, 7);
      const bx = x + w - btnW - 10;
      g.fillStyle(color('gold-500')).fillRoundedRect(bx - 3, y + 14, btnW + 6, rowH - 28, 14);
      g.fillStyle(color('green-600')).fillRoundedRect(bx, y + 17, btnW, rowH - 34, 12);
    }
  }

  private drawTabs(g: GameObjects.Graphics, r: Rect): void {
    const ribbonH = 64;
    const ry = r.y + (r.h - ribbonH) / 2;
    g.fillStyle(color('ink-900')).fillRect(r.x, ry - 2, r.w, ribbonH + 4);
    g.fillStyle(color('verm-500')).fillRect(r.x, ry, r.w, ribbonH);
    g.fillStyle(color('gold-500'));
    g.fillRect(r.x, ry + 6, r.w, 2).fillRect(r.x, ry + ribbonH - 8, r.w, 2);

    const step = r.w / TABS.length;
    TABS.forEach((_, i) => {
      const cx = r.x + step * (i + 0.5);
      const cy = r.y + r.h / 2;
      const active = i === ACTIVE_TAB;
      const rad = Math.min(active ? 44 : 34, step / 2 - 4);
      if (active) this.diamond(g, cx, cy, rad + 12, 'gold-500');
      g.fillStyle(color('ink-900')).fillCircle(cx, cy, rad + 3);
      g.fillStyle(color(active ? 'gold-300' : 'gold-500')).fillCircle(cx, cy, rad);
      g.fillStyle(color('teal-900')).fillCircle(cx, cy, rad - 5);
    });
  }

  private diamond(g: GameObjects.Graphics, x: number, y: number, r: number, c: PaletteToken): void {
    g.fillStyle(color('ink-900')).fillTriangle(x - r - 2, y, x, y - r - 2, x + r + 2, y).fillTriangle(x - r - 2, y, x, y + r + 2, x + r + 2, y);
    g.fillStyle(color(c)).fillTriangle(x - r, y, x, y - r, x + r, y).fillTriangle(x - r, y, x, y + r, x + r, y);
  }

  private drawDebug(l: Layout): void {
    if (!this.debug || !this.info) return;
    const d = this.debug.clear();
    d.lineStyle(4, color('verm-300')).strokeRect(l.safeRect.x + 2, l.safeRect.y + 2, l.safeRect.w - 4, l.safeRect.h - 4);
    d.lineStyle(3, color('zhiva-500')).strokeRect(l.world.x, l.world.y, l.world.w, l.world.h);
    // Уголки экрана: если хоть один обрезан — раскладка неверна.
    d.fillStyle(color('verm-500'));
    for (const [x, y] of [
      [0, 0],
      [l.width - 24, 0],
      [0, l.height - 24],
      [l.width - 24, l.height - 24],
    ] as const) {
      d.fillRect(x, y, 24, 24);
    }
    this.info
      .setText(
        `${l.cssWidth}×${l.cssHeight} css @${l.dpr} → ${l.pxWidth}×${l.pxHeight} px\n` +
          `${l.orientation} ${Math.round(l.width)}×${Math.round(l.height)} u · unit ${l.unit.toFixed(3)}`,
      )
      .setPosition(l.world.x + 8, l.world.y + 8)
      .setDepth(10);
  }
}
