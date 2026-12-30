import { GameObjects, Scene } from 'phaser';
import { t } from '../i18n/index.ts';
import { FONT_TITLE } from '../ui/fonts.ts';
import { TIER_BOX, fitScale, type Layout } from '../ui/layout.ts';
import { color, css, type PaletteToken } from '../ui/palette.ts';
import { onLayout, sharpenTexts } from '../ui/screen.ts';
import { SCENE } from './keys.ts';

/** Ярус: дупло 640×440 внутри коры (арт-библия, раздел 5). */
const ARCH_W = 640;
const ARCH_H = 440;
/** Поля вокруг яруса: по бокам видно небо и даль, как в опорном макете. */
const VIEW_PAD_X = 90;
const VIEW_PAD_Y = 24;

interface TierLook {
  readonly id: string;
  readonly fill: PaletteToken;
  readonly glow: PaletteToken;
}

/** Временные заглушки ярусов главы 1 (снизу вверх) до настоящих ассетов в S4. */
const TIERS: readonly TierLook[] = [
  { id: 'serdce', fill: 'teal-900', glow: 'zhiva-500' },
  { id: 'svetlica', fill: 'bark-300', glow: 'parch-100' },
  { id: 'polyana', fill: 'green-600', glow: 'zhiva-300' },
];

/**
 * Мир: небо на весь экран и Древо, вписанное в область мира из раскладки.
 * Сейчас это тестовая сцена S2.2 — заглушки из фигур; камера и прокрутка яруса — S4.1.
 */
export class WorldScene extends Scene {
  private sky!: GameObjects.Graphics;
  private tree!: GameObjects.Container;
  private labels: GameObjects.Text[] = [];

  constructor() {
    super(SCENE.world);
  }

  create(): void {
    this.sky = this.add.graphics();
    this.tree = this.add.container(0, 0);
    this.buildTree();
    onLayout(this, (l) => this.relayout(l));
  }

  private relayout(l: Layout): void {
    const g = this.sky.clear();
    // Небо FX-01 позже станет шейдером; пока — градиент sky-700 → sky-200.
    g.fillGradientStyle(color('sky-700'), color('sky-700'), color('sky-200'), color('sky-200'), 1);
    g.fillRect(0, 0, l.width, l.height);
    // Дальний лес и холмы у земли.
    const ground = l.height * 0.82;
    g.fillStyle(color('green-500')).fillEllipse(l.width * 0.2, ground, l.width * 0.9, l.height * 0.22);
    g.fillStyle(color('green-600')).fillEllipse(l.width * 0.85, ground + 10, l.width * 0.9, l.height * 0.2);
    g.fillStyle(color('green-800')).fillRect(0, ground + 20, l.width, l.height - ground - 20);

    const k = fitScale(l.world, TIER_BOX.w + 2 * VIEW_PAD_X, TIER_BOX.h + VIEW_PAD_Y);
    this.tree.setScale(k);
    this.tree.setPosition(l.world.x + l.world.w / 2, l.world.y + l.world.h - VIEW_PAD_Y * k);
    sharpenTexts(this.labels, l);
  }

  /** Древо в координатах контейнера: (0, 0) — середина низа яруса 1, ярусы идут вверх. */
  private buildTree(): void {
    const bw = TIER_BOX.w;
    const bh = TIER_BOX.h;
    const g = this.add.graphics();
    this.tree.add(g);

    // Корни и ствол ниже яруса 1.
    g.fillStyle(color('bark-600')).fillTriangle(-bw * 0.7, 140, bw * 0.7, 140, 0, -40);
    g.fillStyle(color('bark-500')).fillRect(-bw / 2 - 20, -40, bw + 40, 180);

    // Крона над верхним ярусом.
    const crownY = -TIERS.length * bh;
    for (const [dx, dy, r, c] of [
      [-300, -40, 220, 'green-600'],
      [300, -40, 220, 'green-600'],
      [0, -160, 280, 'green-500'],
      [-160, -260, 200, 'green-400'],
      [180, -250, 190, 'green-400'],
    ] as const) {
      g.fillStyle(color(c)).fillCircle(dx, crownY + dy, r);
    }

    TIERS.forEach((tier, i) => {
      const top = -(i + 1) * bh;
      // Кора.
      g.fillStyle(color('ink-900')).fillRoundedRect(-bw / 2 - 4, top - 4, bw + 8, bh + 8, 44);
      g.fillStyle(color('bark-500')).fillRoundedRect(-bw / 2, top, bw, bh, 40);
      // Дупло-арка.
      const ax = -ARCH_W / 2;
      const ay = top + (bh - ARCH_H) / 2;
      g.fillStyle(color('ink-900')).fillRoundedRect(ax - 4, ay - 4, ARCH_W + 8, ARCH_H + 8, { tl: 200, tr: 200, bl: 24, br: 24 });
      g.fillStyle(color(tier.fill)).fillRoundedRect(ax, ay, ARCH_W, ARCH_H, { tl: 196, tr: 196, bl: 20, br: 20 });
      g.fillStyle(color(tier.glow), 0.85).fillCircle(0, ay + ARCH_H * 0.62, 70);
      g.fillStyle(color(tier.glow), 0.25).fillCircle(0, ay + ARCH_H * 0.62, 130);
      // Пол между ярусами с полосой орнамента.
      g.fillStyle(color('bark-600')).fillRect(-bw / 2, top + bh - 22, bw, 22);
      g.fillStyle(color('verm-500'));
      for (let x = -bw / 2 + 24; x < bw / 2 - 12; x += 40) {
        g.fillTriangle(x, top + bh - 11, x + 12, top + bh - 20, x + 24, top + bh - 11);
        g.fillTriangle(x, top + bh - 11, x + 12, top + bh - 2, x + 24, top + bh - 11);
      }

      const label = this.add
        .text(0, ay + 64, t(`tier.${tier.id}.name`), {
          fontFamily: FONT_TITLE,
          fontSize: '34px',
          color: css('parch-100'),
          stroke: css('ink-900'),
          strokeThickness: 6,
        })
        .setOrigin(0.5);
      this.labels.push(label);
      this.tree.add(label);
    });
  }
}
