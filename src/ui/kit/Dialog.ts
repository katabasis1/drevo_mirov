/**
 * Окно поверх игры (S3.1): затемнение, панель с орнаментом, лента-заголовок, кнопка закрытия.
 *
 * - Открытие — слой в стеке UiContext (модальный): ввод ниже не проходит, Esc и касание
 *   затемнения закрывают верхнее окно (если окно разрешает), фокус после закрытия
 *   возвращается туда, где был (навык game-ui-ux: «меню — стек», «фокус при открытии»).
 * - При открытии фокус встаёт на focusFirst (главную кнопку) или на первую кнопку окна.
 * - Окно держится в безопасной области и перестраивается при смене раскладки.
 * - Содержимое кладётся в `content`: (0, 0) — левый верхний угол области под заголовком,
 *   ширина `bodyWidth`, высота `bodyHeight`.
 */
import { GameObjects, type Scene } from 'phaser';
import type { Layout } from '../layout.ts';
import { color } from '../palette.ts';
import { LAYOUT_EVENT } from '../screen.ts';
import { MOTION, TOUCH_MIN, TYPE } from '../theme.ts';
import { Button } from './Button.ts';
import { DEPTH, UiContext } from './context.ts';
import { SLICE, TEX, TEX_SCALE } from './textures.ts';
import { Panel } from './widgets.ts';

export interface DialogOptions {
  title: string;
  /** Желаемый размер; окно ужимается, если экран меньше. */
  w: number;
  h: number;
  /** Можно ли закрыть крестиком, Esc и касанием затемнения. */
  closable?: boolean;
  /** Окно закрылось (любым способом). */
  onClose?: () => void;
}

const RIBBON_H = 64;
const DIM_ALPHA = 0.62;

export class Dialog extends GameObjects.Container {
  readonly ui: UiContext;
  /** Id слоя: его передают кнопкам окна (`layer`). */
  readonly layer: string;
  /** Содержимое окна. */
  readonly content: GameObjects.Container;
  private dim: GameObjects.Rectangle;
  private box: GameObjects.Container;
  private panel: Panel;
  private ribbon: GameObjects.NineSlice;
  private titleText: GameObjects.Text;
  private closeBtn: Button | null = null;
  private o: DialogOptions;
  private dw = 0;
  private dh = 0;
  private opened = false;
  private closing = false;
  /** Кнопка, на которую встаёт фокус при открытии. */
  focusFirst: Button | null = null;

  constructor(scene: Scene, o: DialogOptions) {
    super(scene, 0, 0);
    this.o = o;
    this.ui = UiContext.of(scene);
    this.layer = this.ui.uid('dlg');
    this.dim = new GameObjects.Rectangle(scene, 0, 0, 10, 10, color('ink-900'), DIM_ALPHA).setOrigin(0, 0);
    this.dim.setInteractive();
    // Закрывает касание, которое и началось, и кончилось на затемнении: отпускание пальца
    // после касания, открывшего окно, или конец перетаскивания окно не закрывают.
    let downOnDim = false;
    this.dim.on('pointerdown', () => {
      downOnDim = this.ui.stack.top === this.layer;
    });
    this.dim.on('pointerout', () => {
      downOnDim = false;
    });
    this.dim.on('pointerup', () => {
      if (downOnDim && this.ui.stack.top === this.layer) this.ui.stack.back();
      downOnDim = false;
    });
    this.box = new GameObjects.Container(scene, 0, 0);
    this.panel = new Panel(scene, 0, 0, 100, 100);
    const [l, r, t, b] = SLICE.ribbon;
    this.ribbon = new GameObjects.NineSlice(scene, 0, 0, TEX.ribbon, undefined, 100, RIBBON_H * TEX_SCALE, l, r, t, b, true, false);
    this.ribbon.setScale(1 / TEX_SCALE);
    this.titleText = this.ui.text(0, 0, o.title, { size: TYPE.title * 0.8, font: 'title', color: 'parch-100', stroke: 'ink-900' });
    this.content = new GameObjects.Container(scene, 0, 0);
    this.box.add([this.panel, this.ribbon, this.titleText, this.content]);
    if (o.closable !== false) {
      this.closeBtn = new Button(scene, 0, 0, { w: TOUCH_MIN, h: TOUCH_MIN, label: '', icon: 'close', variant: 'secondary', layer: this.layer, onTap: () => this.close() });
      this.box.add(this.closeBtn);
    }
    this.add([this.dim, this.box]);
    this.setVisible(false);

    const onLayout = (lay: Layout): void => this.relayout(lay);
    scene.game.events.on(LAYOUT_EVENT, onLayout);
    this.once('destroy', () => {
      scene.game.events.off(LAYOUT_EVENT, onLayout);
      if (this.ui.stack.has(this.layer)) this.ui.stack.pop(this.layer);
    });
    this.relayout(this.ui.layout);
    scene.add.existing(this);
  }

  /** Кнопка закрытия (крестик), если она есть. */
  get closeButton(): Button | null {
    return this.closeBtn;
  }

  get isOpen(): boolean {
    return this.opened;
  }
  get bodyWidth(): number {
    return this.dw - 2 * Panel.PAD;
  }
  get bodyHeight(): number {
    return this.dh - RIBBON_H / 2 - Panel.PAD - 24;
  }

  setTitle(s: string): this {
    this.titleText.setText(s);
    this.fitTitle();
    return this;
  }

  open(): this {
    if (this.opened) return this;
    this.opened = true;
    this.closing = false;
    const below = this.ui.focused;
    this.setDepth(DEPTH.window + this.ui.stack.size * 10).setVisible(true);
    this.ui.stack.push(
      {
        id: this.layer,
        modal: true,
        onBack: () => {
          if (this.o.closable === false) return false;
          this.close();
          return true;
        },
      },
      below,
    );
    if (this.focusFirst) this.ui.focus(this.focusFirst.id);
    this.scene.tweens.killTweensOf([this.dim, this.box]);
    this.dim.setAlpha(0);
    this.box.setScale(0.86).setAlpha(0);
    this.scene.tweens.add({ targets: this.dim, alpha: 1, duration: MOTION.windowIn * 0.6 });
    this.scene.tweens.add({ targets: this.box, scale: 1, alpha: 1, duration: MOTION.windowIn, ease: 'Back.easeOut' });
    return this;
  }

  close(): void {
    if (!this.opened || this.closing) return;
    this.closing = true;
    const restore = this.ui.stack.pop(this.layer);
    this.ui.restoreFocus(restore);
    this.scene.tweens.killTweensOf([this.dim, this.box]);
    this.scene.tweens.add({ targets: this.dim, alpha: 0, duration: MOTION.windowOut });
    this.scene.tweens.add({
      targets: this.box,
      scale: 0.92,
      alpha: 0,
      duration: MOTION.windowOut,
      ease: 'Quad.easeIn',
      onComplete: () => {
        this.opened = false;
        this.closing = false;
        this.setVisible(false);
        this.o.onClose?.();
      },
    });
  }

  private relayout(l: Layout): void {
    const s = l.safeRect;
    this.dim.setPosition(0, 0).setSize(l.width, l.height);
    this.dim.input?.hitArea.setSize(l.width, l.height);
    this.dw = Math.min(this.o.w, s.w - 24);
    this.dh = Math.min(this.o.h, s.h - 24 - RIBBON_H / 2);
    const cx = s.x + s.w / 2;
    const cy = s.y + s.h / 2 + RIBBON_H / 4;
    // Контейнер окна — в центре: масштаб при открытии идёт от центра.
    this.box.setPosition(cx, cy);
    const x0 = -this.dw / 2;
    const y0 = -this.dh / 2;
    this.panel.setPosition(x0, y0).resize(this.dw, this.dh);
    const rw = Math.min(this.dw - 40, Math.max(360, this.dw * 0.8));
    this.ribbon.setPosition(0, y0).setSize(rw * TEX_SCALE, RIBBON_H * TEX_SCALE);
    this.titleText.setPosition(0, y0 - 2);
    this.fitTitle();
    this.closeBtn?.setPosition(this.dw / 2 - TOUCH_MIN / 2 + 14, y0 - 6);
    this.content.setPosition(x0 + Panel.PAD, y0 + RIBBON_H / 2 + 24);
    // Содержимое расставляет тот, кто его положил: подписка на событие 'relayout'.
    this.emit('relayout', this.bodyWidth, this.bodyHeight);
  }

  private fitTitle(): void {
    const maxW = this.ribbon.displayWidth - 48 - (this.closeBtn ? TOUCH_MIN : 0);
    this.titleText.setScale(1);
    if (this.titleText.width > maxW) this.titleText.setScale(maxW / this.titleText.width);
  }
}
