/**
 * Кнопка (S3.1): плашка nine-slice по варианту темы, надпись, необязательные цена и иконка.
 *
 * Поведение по арт-библии и навыку game-ui-ux:
 * - нажатие сжимает до 92 %, отпускание возвращает с лёгким пружинением;
 * - срабатывает при отпускании и только если палец не уехал (кнопка в списке не жмётся,
 *   когда список прокручивают) — через GestureTracker;
 * - «не хватает» (affordable = false): плашка приглушена, цена киноварью, касание даёт
 *   встряску и onDenied — игрок понимает, почему не купилось;
 * - долгое нажатие — onHold (карточка с подробностями);
 * - с клавиатуры: фокус и Enter.
 */
import { GameObjects, type Input, type Scene } from 'phaser';
import { css } from '../palette.ts';
import { GestureTracker, pickEventTime } from '../model/gesture.ts';
import { BUTTON, MOTION, TYPE, type ButtonVariant } from '../theme.ts';
import { UiContext } from './context.ts';
import { ICON_SIZE, SLICE, TEX_SCALE, buttonTex, iconTex, type IconName } from './textures.ts';
import { LABEL_MIN_SCALE, fitLabel, splitInTwo } from '../model/label-fit.ts';

export interface ButtonOptions {
  w: number;
  h: number;
  label: string;
  variant?: ButtonVariant;
  /** Цена второй строкой (уже отформатированная). */
  price?: string;
  /** Иконка ресурса у цены или иконка вместо надписи (если label пустой). */
  icon?: IconName;
  layer?: string | null;
  /** Дополнительная проверка, можно ли начать нажатие (список: палец в окне списка). */
  gate?: (worldX: number, worldY: number) => boolean;
  onTap?: () => void;
  onDenied?: () => void;
  /** true — долгое нажатие началось, false — палец отпущен. */
  onHold?: (on: boolean) => void;
}

export class Button extends GameObjects.Container {
  readonly ui: UiContext;
  readonly id: string;
  private bg: GameObjects.NineSlice;
  private label: GameObjects.Text;
  /** Надпись целиком, без переноса: label.text может быть разбит на две строки. */
  private labelText: string;
  private priceText: GameObjects.Text | null = null;
  private icon: GameObjects.Image | null = null;
  private variant: ButtonVariant;
  private baseVariant: ButtonVariant;
  private affordable = true;
  private enabledFlag = true;
  private gesture = new GestureTracker();
  private pointerId = -1;
  private o: ButtonOptions;
  private unregister: () => void;
  /** Список, в котором лежит кнопка: показывает её при фокусе с клавиатуры. */
  revealer: (() => void) | null = null;

  constructor(scene: Scene, x: number, y: number, o: ButtonOptions) {
    super(scene, x, y);
    this.o = o;
    this.ui = UiContext.of(scene);
    this.id = this.ui.uid('btn');
    this.variant = this.baseVariant = o.variant ?? 'buy';
    const [l, r, t, b] = SLICE.button;
    this.bg = scene.add.nineslice(0, 0, buttonTex(this.variant), undefined, o.w * TEX_SCALE, o.h * TEX_SCALE, l, r, t, b);
    this.bg.setScale(1 / TEX_SCALE);
    this.add(this.bg);

    const spec = BUTTON[this.variant];
    // С надписью и ценой — две строки; без надписи цена с иконкой в одну строку, как на макете.
    const twoLines = o.price !== undefined && o.label !== '';
    this.label = this.ui.text(0, twoLines ? -o.h * 0.19 : 0, o.label, {
      size: twoLines ? TYPE.body : TYPE.button,
      color: spec.text.fill,
      stroke: spec.text.stroke,
      weight: '900',
    });
    this.label.setAlign('center').setLineSpacing(-6);
    this.labelText = o.label;
    this.add(this.label);
    if (o.price !== undefined) {
      this.priceText = this.ui.text(0, twoLines ? o.h * 0.17 : 0, o.price, {
        size: twoLines ? TYPE.number * 0.9 : TYPE.number,
        color: spec.price.fill,
        stroke: spec.price.stroke,
        weight: '900',
      });
      this.add(this.priceText);
    }
    if (o.icon) {
      this.icon = scene.add.image(0, 0, iconTex(o.icon)).setScale(1 / TEX_SCALE);
      this.add(this.icon);
    }
    this.layoutContent();

    this.setSize(o.w, o.h);
    this.setInteractive({ useHandCursor: true });
    this.on('pointerdown', this.onDown, this);
    this.on('pointerover', () => this.hover(true));
    this.on('pointerout', () => this.hover(false));
    scene.input.on('pointermove', this.onMove, this);
    scene.input.on('pointerup', this.onUp, this);
    scene.input.on('pointerupoutside', this.onUp, this);
    scene.events.on('update', this.tick, this);
    this.unregister = this.ui.register({
      id: this.id,
      layer: o.layer ?? null,
      rect: () => {
        const bnd = this.getBounds();
        return { x: bnd.x, y: bnd.y, w: bnd.width, h: bnd.height };
      },
      enabled: () => this.enabledFlag && this.visible,
      activate: () => this.pulseAndFire(),
      reveal: () => this.revealer?.(),
    });
    this.once('destroy', () => {
      scene.input.off('pointermove', this.onMove, this);
      scene.input.off('pointerup', this.onUp, this);
      scene.input.off('pointerupoutside', this.onUp, this);
      scene.events.off('update', this.tick, this);
      this.unregister();
    });
    scene.add.existing(this);
  }

  get buttonWidth(): number {
    return this.o.w;
  }
  get buttonHeight(): number {
    return this.o.h;
  }

  setLabel(s: string): this {
    if (this.labelText === s) return this;
    this.labelText = s;
    this.layoutContent();
    return this;
  }

  setPrice(s: string): this {
    if (this.priceText && this.priceText.text !== s) {
      this.priceText.setText(s);
      this.layoutContent();
    }
    return this;
  }

  /** Хватает ли ресурсов: false — приглушённая плашка и цена киноварью. */
  setAffordable(on: boolean): this {
    if (this.affordable === on) return this;
    this.affordable = on;
    this.applyVariant(on ? this.baseVariant : 'disabled');
    return this;
  }

  setVariant(v: ButtonVariant): this {
    this.baseVariant = v;
    this.applyVariant(this.affordable ? v : 'disabled');
    return this;
  }

  /** Совсем недоступна (заблокирована): не реагирует на ввод и полупрозрачна. */
  setEnabled(on: boolean): this {
    this.enabledFlag = on;
    this.setAlpha(on ? 1 : 0.55);
    if (!on) this.release(false);
    return this;
  }

  setButtonSize(w: number, h: number): this {
    this.o = { ...this.o, w, h };
    this.bg.setSize(w * TEX_SCALE, h * TEX_SCALE);
    this.setSize(w, h);
    this.input?.hitArea.setSize(w, h);
    this.layoutContent();
    return this;
  }

  private applyVariant(v: ButtonVariant): void {
    if (this.variant === v) return;
    this.variant = v;
    const spec = BUTTON[v];
    this.bg.setTexture(buttonTex(v));
    this.label.setColor(css(spec.text.fill));
    this.label.setStroke(spec.text.stroke ? css(spec.text.stroke) : '#000000', spec.text.stroke ? this.label.style.strokeThickness || 6 : 0);
    if (this.priceText) {
      this.priceText.setColor(css(spec.price.fill));
      this.priceText.setStroke(spec.price.stroke ? css(spec.price.stroke) : '#000000', spec.price.stroke ? 6 : 0);
    }
  }

  /**
   * Длинная надпись (английский и немецкий длиннее русского) ужимается, а если стала бы совсем
   * мелкой — переносится на две строки. Под ценой места на две строки нет.
   */
  private fitMainLabel(maxW: number, h: number): void {
    const tx = this.label;
    const full = this.labelText;
    tx.setScale(1);
    if (tx.text !== full) tx.setText(full);
    if (!full) return;
    const room = { w: maxW, h: this.priceText ? h * 0.42 : h - 20 };
    const one = { w: tx.width, h: tx.height };
    const split = this.priceText ? null : splitInTwo(full);
    let two: { w: number; h: number } | null = null;
    if (split && Math.min(room.w / one.w, room.h / one.h) < LABEL_MIN_SCALE) {
      tx.setText(split);
      two = { w: tx.width, h: tx.height };
    }
    const fit = fitLabel(one, two, room);
    if (fit.lines === 1 && tx.text !== full) tx.setText(full);
    tx.setScale(fit.scale);
  }

  private layoutContent(): void {
    const { w, h } = this.o;
    // Надпись не заходит на резные концы плашки: они шириной в срез nine-slice.
    const cap = SLICE.button[0] / TEX_SCALE + 4;
    const maxW = w - 2 * cap;
    const iconRoom = this.icon && this.priceText ? ICON_SIZE * 0.55 + 6 : 0;
    this.fitMainLabel(maxW, h);
    if (this.priceText) {
      const room = maxW - iconRoom;
      this.priceText.setScale(1);
      if (this.priceText.width > room) this.priceText.setScale(room / this.priceText.width);
    }
    if (this.icon) {
      if (!this.o.label && !this.priceText) {
        this.icon.setPosition(0, 0);
        const k = Math.min(1, (h - 24) / ICON_SIZE);
        this.icon.setScale(k / TEX_SCALE);
      } else if (this.priceText) {
        const s = 0.55;
        this.icon.setScale(s / TEX_SCALE);
        const iw = ICON_SIZE * s;
        const pw = this.priceText.displayWidth;
        const total = iw + 6 + pw;
        this.icon.setPosition(-total / 2 + iw / 2, this.priceText.y);
        this.priceText.setX(-total / 2 + iw + 6 + pw / 2);
      }
    }
  }

  private worldOf(p: Input.Pointer): { x: number; y: number } {
    return worldPoint(this.scene, p);
  }

  private onDown(p: Input.Pointer): void {
    if (!this.enabledFlag || !this.ui.active(this.o.layer ?? null)) return;
    const w = this.worldOf(p);
    if (this.o.gate && !this.o.gate(w.x, w.y)) return;
    this.pointerId = p.id;
    this.gesture.down(w.x, w.y, eventTime(p));
    this.press();
  }

  private onMove(p: Input.Pointer): void {
    if (p.id !== this.pointerId || this.gesture.phase === 'idle') return;
    const w = this.worldOf(p);
    const ev = this.gesture.move(w.x, w.y, eventTime(p));
    if (ev === 'drag-start') this.release(false);
    else if (ev === 'long-press') this.o.onHold?.(true);
  }

  private onUp(p: Input.Pointer): void {
    if (p.id !== this.pointerId) return;
    this.pointerId = -1;
    const w = this.worldOf(p);
    const ev = this.gesture.up(w.x, w.y, eventTime(p));
    if (ev === 'hold-end') {
      this.o.onHold?.(false);
      this.release(false);
      return;
    }
    const inside = this.getBounds().contains(w.x, w.y);
    this.release(ev === 'tap' && inside);
  }

  private tick(): void {
    if (this.gesture.phase === 'pressed' && this.gesture.update(this.scene.time.now) === 'long-press') this.o.onHold?.(true);
    // Окно открылось поверх, пока палец на кнопке — отменяем нажатие.
    if (this.gesture.phase !== 'idle' && !this.ui.active(this.o.layer ?? null)) {
      if (this.gesture.phase === 'held') this.o.onHold?.(false);
      this.gesture.cancel();
      this.pointerId = -1;
      this.release(false);
    }
  }

  private hover(on: boolean): void {
    if (this.gesture.phase !== 'idle' || !this.enabledFlag) return;
    if (on && !this.ui.active(this.o.layer ?? null)) return;
    this.scene.tweens.killTweensOf(this);
    this.scene.tweens.add({ targets: this, scale: on ? 1.03 : 1, duration: MOTION.press, ease: 'Quad.easeOut' });
  }

  private press(): void {
    this.scene.tweens.killTweensOf(this);
    this.scene.tweens.add({ targets: this, scale: MOTION.pressScale, duration: MOTION.press, ease: 'Quad.easeOut' });
  }

  private release(fire: boolean): void {
    this.scene.tweens.killTweensOf(this);
    this.scene.tweens.add({ targets: this, scale: 1, duration: MOTION.release, ease: 'Back.easeOut' });
    if (fire) this.fire();
  }

  private pulseAndFire(): void {
    this.press();
    this.scene.time.delayedCall(MOTION.press, () => this.release(true));
  }

  private fire(): void {
    if (!this.enabledFlag) return;
    if (!this.affordable) {
      this.shake();
      this.o.onDenied?.();
      return;
    }
    this.o.onTap?.();
  }

  private shake(): void {
    const x0 = this.x;
    this.scene.tweens.add({
      targets: this,
      x: { from: x0 - 8, to: x0 },
      duration: 260,
      ease: 'Elastic.easeOut',
      easeParams: [1.2, 0.3],
      onStop: () => this.setX(x0),
    });
  }
}

/**
 * Время самого события касания, а не кадра (см. pickEventTime). Кнопки и вкладки: долгое
 * нажатие меряется от настоящего нажатия. Список: скорость броска не нулевая, когда все
 * движения пальца пришли за один долгий кадр.
 */
export function eventTime(p: Input.Pointer): number {
  return pickEventTime((p.event as Event | undefined)?.timeStamp, performance.now());
}

/** Точка касания в логических координатах сцены (pointer.worldX может прийти от камеры другой сцены). */
export function worldPoint(scene: Scene, p: Input.Pointer): { x: number; y: number } {
  const cam = scene.cameras.main;
  return { x: cam.scrollX + (p.x - cam.x) / cam.zoom, y: cam.scrollY + (p.y - cam.y) / cam.zoom };
}
