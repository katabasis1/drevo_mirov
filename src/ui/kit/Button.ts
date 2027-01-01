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
import { GameObjects, Geom, type Input, type Scene } from 'phaser';
import { css } from '../palette.ts';
import { GestureTracker } from '../model/gesture.ts';
import { BUTTON, MOTION, TYPE, type ButtonVariant } from '../theme.ts';
import { UiContext } from './context.ts';
import { ICON_SIZE, SLICE, TEX_SCALE, buttonTex, iconTex, type IconName } from './textures.ts';
import { LABEL_MIN_SCALE, clampScale, fitLabel, plateScale, plateTextRoom, splitInTwo } from '../model/label-fit.ts';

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
  /** Без плашки: только иконка или надпись (круглая «+» на верхней плашке, сегменты ×1/×10/МАКС). */
  bare?: boolean;
  /**
   * Наименьший размер области касания, логические единицы. Кнопка может быть ниже
   * (цена в узкой карточке), но палец попадает в полосу не меньше этой (TOUCH_MIN).
   */
  touchMin?: number;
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
  /** Масштаб рисунка плашки (plateScale): 1 — как нарисовано. */
  private plateK = 1;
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
    this.sizePlate();
    if (o.bare) this.bg.setVisible(false);
    this.add(this.bg);

    const spec = BUTTON[this.variant];
    // С надписью и ценой — две строки; без надписи цена с иконкой в одну строку, как на макете.
    const twoLines = o.price !== undefined && o.label !== '';
    this.label = this.ui.text(0, twoLines ? -o.h * 0.19 : 0, o.label, {
      size: twoLines ? TYPE.body : TYPE.button,
      color: spec.text.fill,
      stroke: spec.text.stroke,
      weight: '700',
    });
    this.label.setAlign('center').setLineSpacing(-6);
    this.labelText = o.label;
    this.add(this.label);
    if (o.price !== undefined) {
      this.priceText = this.ui.text(0, twoLines ? o.h * 0.17 : 0, o.price, {
        size: twoLines ? TYPE.number * 0.9 : TYPE.number,
        color: spec.price.fill,
        stroke: spec.price.stroke,
        weight: '700',
      });
      this.add(this.priceText);
    }
    if (o.icon) {
      this.icon = scene.add.image(0, 0, iconTex(o.icon)).setScale(1 / TEX_SCALE);
      this.add(this.icon);
    }
    this.layoutContent();

    this.setSize(o.w, o.h);
    const hit = this.touchRect();
    this.setInteractive({ hitArea: new Geom.Rectangle(hit.x, hit.y, hit.w, hit.h), hitAreaCallback: Geom.Rectangle.Contains, useHandCursor: true });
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

  /** Масштаб надписи после подгонки (1 — как есть). */
  get labelScale(): number {
    return this.label.scaleX;
  }

  /**
   * Не крупнее k: ряд кнопок (×1 / ×10 / МАКС) выравнивает надписи по самой длинной,
   * иначе «×1» крупный, а «МАКС» мелкий. Держится до следующей подгонки (setLabel и т. п.).
   */
  capLabelScale(k: number): this {
    if (this.label.scaleX > k) this.label.setScale(clampScale(k));
    return this;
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
    this.sizePlate();
    this.setSize(w, h);
    const hit = this.touchRect();
    (this.input?.hitArea as Geom.Rectangle | undefined)?.setTo(hit.x, hit.y, hit.w, hit.h);
    this.layoutContent();
    return this;
  }

  /** Плашка: низкая или узкая кнопка — уменьшенная копия рисунка, концы не сминаются. */
  private sizePlate(): void {
    const { w, h } = this.o;
    const k = plateScale(w, h, SLICE.button, TEX_SCALE);
    this.plateK = k;
    this.bg.setSize((w * TEX_SCALE) / k, (h * TEX_SCALE) / k);
    this.bg.setScale(k / TEX_SCALE);
  }

  /** Область касания в координатах кнопки (0, 0 — левый верхний угол), не меньше touchMin. */
  private touchRect(): { x: number; y: number; w: number; h: number } {
    const { w, h } = this.o;
    const m = this.o.touchMin ?? 0;
    const tw = Math.max(w, m);
    const th = Math.max(h, m);
    return { x: (w - tw) / 2, y: (h - th) / 2, w: tw, h: th };
  }

  /** Точка (в координатах мира) внутри области касания. */
  private hitTest(x: number, y: number): boolean {
    const b = this.getBounds();
    const m = this.o.touchMin ?? 0;
    const padX = Math.max(0, m - b.width) / 2;
    const padY = Math.max(0, m - b.height) / 2;
    return x >= b.x - padX && x <= b.right + padX && y >= b.y - padY && y <= b.bottom + padY;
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
    // Рамка текста в Phaser выше букв (межстрочный отступ и обводка), поэтому по высоте
    // даём почти всю кнопку: при h − 20 надпись на низкой плашке ×1/×10/МАКС мельчала вдвое.
    const room = { w: maxW, h: this.priceText ? h * 0.42 : Math.max(h - 8, h * 0.85) };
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
    // Надпись не заходит на резные концы плашки, но место под неё не бывает меньше половины
    // кнопки: раньше на узких кнопках оно уходило ниже нуля и текст переворачивался.
    const maxW = this.o.bare ? w - 8 : plateTextRoom(w, this.plateK, SLICE.button, TEX_SCALE);
    const iconRoom = this.icon && this.priceText ? ICON_SIZE * 0.55 + 6 : 0;
    this.fitMainLabel(maxW, h);
    if (this.priceText) {
      const room = maxW - iconRoom;
      this.priceText.setScale(1);
      const ph = h * 0.8;
      const ps = Math.min(room / this.priceText.width, ph / this.priceText.height);
      if (ps < 1) this.priceText.setScale(clampScale(ps));
    }
    if (this.icon) {
      if (!this.o.label && !this.priceText) {
        this.icon.setPosition(0, 0);
        // Без плашки иконка и есть кнопка: во всю высоту.
        const k = this.o.bare ? Math.min(w, h) / ICON_SIZE : Math.min(1, (h - 24) / ICON_SIZE);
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
    this.gesture.down(w.x, w.y, this.scene.time.now);
    this.press();
  }

  private onMove(p: Input.Pointer): void {
    if (p.id !== this.pointerId || this.gesture.phase === 'idle') return;
    const w = this.worldOf(p);
    const ev = this.gesture.move(w.x, w.y, this.scene.time.now);
    if (ev === 'drag-start') this.release(false);
    else if (ev === 'long-press') this.o.onHold?.(true);
  }

  private onUp(p: Input.Pointer): void {
    if (p.id !== this.pointerId) return;
    this.pointerId = -1;
    const w = this.worldOf(p);
    const ev = this.gesture.up(w.x, w.y, this.scene.time.now);
    if (ev === 'hold-end') {
      this.o.onHold?.(false);
      this.release(false);
      return;
    }
    const inside = this.hitTest(w.x, w.y);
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

/** Точка касания в логических координатах сцены (pointer.worldX может прийти от камеры другой сцены). */
export function worldPoint(scene: Scene, p: Input.Pointer): { x: number; y: number } {
  const cam = scene.cameras.main;
  return { x: cam.scrollX + (p.x - cam.x) / cam.zoom, y: cam.scrollY + (p.y - cam.y) / cam.zoom };
}
