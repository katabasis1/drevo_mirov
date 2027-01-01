/**
 * Простые компоненты (S3.1): панель с орнаментом, полоса прогресса, плавный счётчик,
 * значок «!», карточка-подсказка по долгому нажатию.
 */
import { GameObjects, type Scene, type Tweens } from 'phaser';
import { CounterModel } from '../model/counter.ts';
import { clampScale } from '../model/label-fit.ts';
import { formatNum } from '../../core/format.ts';
import type { NumLike } from '../../core/num.ts';
import { getLocale } from '../../i18n/index.ts';
import type { Rect } from '../layout.ts';
import { MOTION, TYPE } from '../theme.ts';
import type { PaletteToken } from '../palette.ts';
import { DEPTH, UiContext } from './context.ts';
import { ICON_SIZE, SLICE, TEX, TEX_SCALE, iconTex, tilesEdges, type IconName } from './textures.ts';

function nine(scene: Scene, key: string, slice: readonly number[], w: number, h: number): GameObjects.NineSlice {
  const [l, r, t, b] = slice;
  // Кромка с орнаментом повторяется (tileX/tileY), а не растягивается.
  const tile = tilesEdges(key);
  const ns = scene.add.nineslice(0, 0, key, undefined, w * TEX_SCALE, h * TEX_SCALE, l, r, t, b, tile, tile);
  return ns.setScale(1 / TEX_SCALE);
}

/** Панель с рамкой-орнаментом и необязательным заголовком. Позиция — левый верхний угол. */
export class Panel extends GameObjects.Container {
  readonly ui: UiContext;
  private frame: GameObjects.NineSlice;
  private title: GameObjects.Text | null = null;
  private pw: number;
  private ph: number;

  constructor(scene: Scene, x: number, y: number, w: number, h: number, title?: string) {
    super(scene, x, y);
    this.ui = UiContext.of(scene);
    this.pw = w;
    this.ph = h;
    this.frame = nine(scene, TEX.panel, SLICE.panel, w, h).setOrigin(0, 0);
    this.add(this.frame);
    if (title !== undefined) {
      this.title = this.ui.text(w / 2, 46, title, { size: TYPE.title * 0.75, font: 'title', color: 'ink-700' });
      this.add(this.title);
    }
    scene.add.existing(this);
  }

  /** Отступ содержимого от края панели (рамка + воздух). */
  static readonly PAD = 36;

  /** Где начинается содержимое под заголовком, в координатах панели. */
  get contentTop(): number {
    return this.title ? 84 : Panel.PAD;
  }

  get panelWidth(): number {
    return this.pw;
  }
  get panelHeight(): number {
    return this.ph;
  }

  setTitle(s: string): this {
    this.title?.setText(s);
    return this;
  }

  resize(w: number, h: number): this {
    this.pw = w;
    this.ph = h;
    this.frame.setSize(w * TEX_SCALE, h * TEX_SCALE);
    this.title?.setX(w / 2);
    return this;
  }
}

/** Полоса прогресса: дорожка, заливка и подпись поверх. Позиция — левый верхний угол. */
export class ProgressBar extends GameObjects.Container {
  private track: GameObjects.NineSlice;
  private fill: GameObjects.NineSlice;
  private label: GameObjects.Text | null;
  private bw: number;
  private bh: number;
  private shown = 0;
  private target = 0;
  /**
   * Докрутка заливки. Это твин-счётчик, а не твин самой полосы: `killTweensOf(this)` его не
   * останавливает. Поэтому держим ссылку и гасим сами — иначе после перестройки экрана
   * (поворот посреди докрутки) твин зовёт apply() на уничтоженной полосе и игра падает.
   */
  private tw: Tweens.Tween | null = null;

  constructor(scene: Scene, x: number, y: number, w: number, h = 28, withLabel = false) {
    super(scene, x, y);
    this.bw = w;
    this.bh = h;
    this.track = nine(scene, TEX.barTrack, SLICE.bar, w, h).setOrigin(0, 0);
    this.fill = nine(scene, TEX.barFill, SLICE.bar, w, h).setOrigin(0, 0);
    this.add([this.track, this.fill]);
    const ui = UiContext.of(scene);
    // Чуть выше середины: у текста снизу запас под тень, и «3/10» иначе съезжает к краю полосы.
    this.label = withLabel ? ui.text(w / 2, h / 2 - 1.5, '', { size: TYPE.caption, color: 'parch-100', stroke: 'ink-900', weight: '700' }) : null;
    if (this.label) this.add(this.label);
    this.apply(0);
    this.once('destroy', () => this.stopFill());
    scene.add.existing(this);
  }

  private stopFill(): void {
    this.tw?.remove();
    this.tw = null;
  }

  /** Доля 0..1. animate — заливка доезжает за MOTION.barFill. */
  setValue(p: number, animate = true): this {
    const v = Math.max(0, Math.min(1, Number.isFinite(p) ? p : 0));
    this.target = v;
    this.stopFill();
    if (!animate || v < this.shown) {
      // Сброс (новый уровень) — сразу, без «отката» назад.
      this.apply(v);
      return this;
    }
    this.tw = this.scene.tweens.addCounter({
      from: this.shown,
      to: v,
      duration: MOTION.barFill,
      ease: 'Cubic.easeOut',
      onUpdate: (tw) => this.apply(tw.getValue() ?? v),
      onComplete: () => {
        this.tw = null;
      },
    });
    return this;
  }

  get value(): number {
    return this.target;
  }

  /** Подпись на полосе («3/10»): ужимается, чтобы не вылезать за полосу ни по высоте, ни по ширине. */
  setLabel(s: string): this {
    const tx = this.label;
    if (!tx || tx.text === s) return this;
    tx.setText(s).setScale(1);
    const k = Math.min(1, (this.bh + 2) / Math.max(1, tx.height), (this.bw - 16) / Math.max(1, tx.width));
    tx.setScale(clampScale(k));
    return this;
  }

  private apply(v: number): void {
    // Полоса уже уничтожена (на всякий случай: твин гасится в stopFill).
    if (!this.scene) return;
    this.shown = v;
    // Меньше двух скруглений заливку не рисуем — иначе выходит уродливая «точка».
    const min = (SLICE.bar[0] + SLICE.bar[1]) / TEX_SCALE;
    const w = this.bw * v;
    this.fill.setVisible(w >= min * 0.5);
    this.fill.setSize(Math.max(min, w) * TEX_SCALE, this.bh * TEX_SCALE);
  }
}

/**
 * Число с плавной докруткой (CounterModel) и иконкой ресурса слева.
 * Позиция — левый край по центру строки.
 */
export class Counter extends GameObjects.Container {
  private model: CounterModel;
  private text: GameObjects.Text;
  private icon: GameObjects.Image | null;
  private lastShown = '';
  private suffix = '';
  /** Предел ширины всего счётчика (значок + число); 0 — без предела. */
  private maxW = 0;
  /** Масштаб, при котором число влезает в maxW. */
  private fit = 1;

  constructor(scene: Scene, x: number, y: number, o: { icon?: IconName; size?: number; color?: PaletteToken; initial?: NumLike } = {}) {
    super(scene, x, y);
    const ui = UiContext.of(scene);
    this.model = new CounterModel(o.initial ?? 0);
    const size = o.size ?? TYPE.number;
    this.icon = o.icon ? scene.add.image(0, 0, iconTex(o.icon)) : null;
    let tx = 0;
    if (this.icon) {
      const k = (size * 1.15) / ICON_SIZE;
      this.icon.setScale(k / TEX_SCALE).setOrigin(0, 0.5);
      tx = ICON_SIZE * k + 8;
      this.add(this.icon);
    }
    this.text = ui.text(tx, 0, '', { size, color: o.color ?? 'ink-900', weight: '700', originX: 0 });
    this.add(this.text);
    this.render(scene.time.now);
    scene.events.on('update', this.tick, this);
    this.once('destroy', () => scene.events.off('update', this.tick, this));
    scene.add.existing(this);
  }

  /** Новое значение. Заметный рост — докрутка и «вспышка». */
  set(v: NumLike): this {
    if (this.model.set(v, this.scene.time.now) && this.model.target.gt(this.model.value(this.scene.time.now))) this.pop();
    return this;
  }

  jump(v: NumLike): this {
    this.model.jump(v);
    this.render(this.scene.time.now);
    return this;
  }

  /** Подпись после числа, например «/с». */
  setSuffix(s: string): this {
    this.suffix = s;
    this.lastShown = '';
    return this;
  }

  /** Ограничить ширину: длинное число ужимается, а не наезжает на соседа. */
  setMaxWidth(w: number): this {
    this.maxW = Math.max(0, w);
    this.lastShown = '';
    this.render(this.scene.time.now);
    return this;
  }

  get textWidth(): number {
    return this.text.x + this.text.displayWidth;
  }

  private tick(): void {
    this.render(this.scene.time.now);
  }

  private render(now: number): void {
    const s = formatNum(this.model.value(now), { locale: getLocale() }) + this.suffix;
    if (s !== this.lastShown) {
      this.lastShown = s;
      this.text.setText(s);
      const room = this.maxW - this.text.x;
      this.fit = this.maxW > 0 && this.text.width > room ? Math.max(0.5, room / this.text.width) : 1;
      if (!this.scene.tweens.isTweening(this.text)) this.text.setScale(this.fit);
    }
  }

  private pop(): void {
    this.scene.tweens.killTweensOf(this.text);
    this.text.setScale(this.fit);
    this.scene.tweens.add({ targets: this.text, scale: this.fit * 1.12, duration: 90, yoyo: true, ease: 'Quad.easeOut', onComplete: () => this.text.setScale(this.fit) });
  }
}

/** Значок «есть новое»: ромб киновари с «!» или числом, мягко пульсирует. */
export class Badge extends GameObjects.Container {
  private label: GameObjects.Text;
  private pulse: Tweens.Tween | null = null;

  constructor(scene: Scene, x: number, y: number, size = 40) {
    super(scene, x, y);
    const img = scene.add.image(0, 0, TEX.badge).setDisplaySize(size, size);
    this.label = UiContext.of(scene).text(0, 1, '!', { size: Math.round(size * 0.62), color: 'parch-100', stroke: 'ink-900', weight: '700' });
    this.add([img, this.label]);
    this.setVisible(false);
    scene.add.existing(this);
  }

  /** null или 0 — спрятать; true — «!»; число — счётчик. */
  show(v: boolean | number | null): this {
    const on = v !== null && v !== false && v !== 0;
    if (on) this.label.setText(v === true ? '!' : String(Math.min(99, Number(v))));
    if (on && !this.visible) {
      this.setVisible(true).setScale(0);
      this.scene.tweens.add({ targets: this, scale: 1, duration: 260, ease: 'Back.easeOut' });
      this.pulse?.stop();
      this.pulse = this.scene.tweens.add({ targets: this, scale: 1.12, duration: MOTION.badgePulse / 2, yoyo: true, repeat: -1, delay: 300, ease: 'Sine.easeInOut' });
    } else if (!on && this.visible) {
      this.pulse?.stop();
      this.pulse = null;
      this.setVisible(false);
    }
    return this;
  }
}

/**
 * Карточка-подсказка по долгому нажатию: заголовок и текст на пергаменте, над целью
 * (или под ней, если сверху не помещается), всегда внутри безопасной области.
 */
export class InfoCard extends GameObjects.Container {
  private bg: GameObjects.NineSlice;
  private title: GameObjects.Text;
  private bodyText: GameObjects.Text;
  private ui: UiContext;

  constructor(scene: Scene) {
    super(scene, 0, 0);
    this.ui = UiContext.of(scene);
    this.bg = nine(scene, TEX.cardHi, SLICE.card, 200, 100).setOrigin(0, 0);
    this.title = this.ui.text(24, 20, '', { size: TYPE.body, color: 'ink-900', weight: '700', originX: 0, originY: 0 });
    this.bodyText = this.ui.text(24, 64, '', { size: TYPE.body, color: 'ink-900', weight: '700', originX: 0, originY: 0, wrap: 400 });
    this.add([this.bg, this.title, this.bodyText]);
    this.setDepth(DEPTH.tooltip).setVisible(false);
    scene.add.existing(this);
  }

  showFor(anchor: Rect, title: string, text: string): void {
    const safe = this.ui.layout.safeRect;
    const w = Math.min(480, safe.w - 32);
    this.bodyText.setWordWrapWidth(w - 48, true);
    this.title.setText(title);
    this.bodyText.setText(text);
    this.bodyText.setY(this.title.y + this.title.height + 8);
    const h = this.bodyText.y + this.bodyText.height + 22;
    this.bg.setSize(w * TEX_SCALE, h * TEX_SCALE);
    let x = anchor.x + anchor.w / 2 - w / 2;
    x = Math.max(safe.x + 16, Math.min(safe.x + safe.w - w - 16, x));
    let y = anchor.y - h - 12;
    if (y < safe.y + 16) y = anchor.y + anchor.h + 12;
    y = Math.min(y, safe.y + safe.h - h - 16);
    this.setPosition(x, y).setVisible(true).setAlpha(0);
    this.scene.tweens.killTweensOf(this);
    this.scene.tweens.add({ targets: this, alpha: 1, duration: 120 });
  }

  hide(): void {
    if (!this.visible) return;
    this.scene.tweens.killTweensOf(this);
    this.scene.tweens.add({ targets: this, alpha: 0, duration: 100, onComplete: () => this.setVisible(false) });
  }
}
