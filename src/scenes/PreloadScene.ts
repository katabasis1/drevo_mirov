import { GameObjects, Scene } from 'phaser';
import { t } from '../i18n/index.ts';
import { FONT_TITLE, FONT_UI, TITLE_WEIGHT } from '../ui/fonts.ts';
import { color, css } from '../ui/palette.ts';
import { onLayout, sharpenTexts } from '../ui/screen.ts';
import { ART } from '../art/manifest.ts';
import { markArt } from '../ui/kit/textures.ts';
import { SCENE } from './keys.ts';

const BAR_W = 420;
const BAR_H = 22;

/**
 * Экран загрузки: название и полоса прогресса по арт-библии (раздел 8).
 * Грузит рисованные ассеты из src/art/manifest.ts (их режет tools/assets/build_art.py).
 * Ключи интерфейса совпадают с ключами текстур, нарисованных кодом (src/ui/kit/textures.ts):
 * загрузилась картинка — компоненты берут её, не загрузилась — код рисует замену.
 */
export class PreloadScene extends Scene {
  private bar!: GameObjects.Graphics;
  private title!: GameObjects.Text;
  private hint!: GameObjects.Text;
  private progress = 0;
  private cx = 0;
  private cy = 0;

  constructor() {
    super(SCENE.preload);
  }

  preload(): void {
    this.cameras.main.setBackgroundColor(css('teal-900'));
    this.title = this.add
      .text(0, 0, t('ui.game.title'), {
        fontFamily: FONT_TITLE,
        fontStyle: TITLE_WEIGHT,
        fontSize: '56px',
        color: css('parch-100'),
        stroke: css('ink-900'),
        strokeThickness: 8,
      })
      .setOrigin(0.5);
    this.hint = this.add
      .text(0, 0, t('ui.loading'), { fontFamily: FONT_UI, fontStyle: '600', fontSize: '22px', color: css('gold-300') })
      .setOrigin(0.5);
    this.bar = this.add.graphics();

    onLayout(this, (l) => {
      this.cx = l.safeRect.x + l.safeRect.w / 2;
      this.cy = l.safeRect.y + l.safeRect.h / 2;
      this.title.setPosition(this.cx, this.cy - 70);
      this.hint.setPosition(this.cx, this.cy + 56);
      sharpenTexts([this.title, this.hint], l);
      this.drawBar();
    });
    for (const [key, url] of [...Object.entries(ART.ui), ...Object.entries(ART.world)]) this.load.image(key, url);
    this.load.on('filecomplete', (key: string) => markArt(key));
    this.load.on('loaderror', (file: { key: string }) => console.warn(`Ассет не загрузился: ${file.key}`));
    this.load.on('progress', (p: number) => {
      this.progress = p;
      this.drawBar();
    });
  }

  create(): void {
    this.progress = 1;
    this.drawBar();
    this.scene.start(SCENE.world);
    this.scene.launch(SCENE.ui);
  }

  private drawBar(): void {
    const g = this.bar.clear();
    const x = this.cx - BAR_W / 2;
    const y = this.cy - BAR_H / 2;
    g.fillStyle(color('ink-900')).fillRoundedRect(x - 3, y - 3, BAR_W + 6, BAR_H + 6, (BAR_H + 6) / 2);
    g.fillStyle(color('teal-600')).fillRoundedRect(x, y, BAR_W, BAR_H, BAR_H / 2);
    const w = Math.max(BAR_H, BAR_W * this.progress);
    g.fillStyle(color('green-400')).fillRoundedRect(x, y, w, BAR_H, BAR_H / 2);
    g.fillStyle(color('zhiva-300'), 0.35).fillRoundedRect(x + 6, y + 3, w - 12, BAR_H / 3, BAR_H / 6);
  }
}
