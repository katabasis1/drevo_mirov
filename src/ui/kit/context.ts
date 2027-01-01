/**
 * Общее для всех компонентов одной сцены (S3.1): стек окон, фокус с клавиатуры, тексты.
 *
 * - Стек: окно открывается через stack.push, «назад» (Esc) — stack.back(). Компоненты
 *   получают ввод, только если их слой активен (UiContext.active).
 * - Фокус: компоненты регистрируют FocusTarget. Стрелки и Tab двигают фокус среди целей
 *   активного слоя, Enter/пробел — нажатие. Рамка фокуса видна только после клавиатуры:
 *   касание или мышь её прячут (навык game-ui-ux: фокус виден отдельно от наведения).
 * - Тексты: создаются с плотностью под пиксели холста и подстраиваются при смене раскладки.
 */
import type { GameObjects, Scene } from 'phaser';
import { ScreenStack } from '../model/stack.ts';
import { keyToDir, nextFocus, type Focusable } from '../model/focus.ts';
import type { Layout, Rect } from '../layout.ts';
import { LAYOUT_EVENT, getLayout, onSceneEnd, textResolution } from '../screen.ts';
import { css, type PaletteToken } from '../palette.ts';
import { FONT_TITLE, FONT_UI, TITLE_WEIGHT } from '../fonts.ts';
import { TEXT_STROKE } from '../theme.ts';
import { SLICE, TEX, TEX_SCALE, ensureUiTextures } from './textures.ts';

export interface FocusTarget {
  readonly id: string;
  /** Слой стека (id окна) или null — основной экран. */
  readonly layer: string | null;
  /** Где элемент на экране, логические единицы. */
  rect(): Rect;
  enabled(): boolean;
  activate(): void;
  /** Показать элемент целиком (прокрутить список к нему). */
  reveal?(): void;
}

export interface TextOptions {
  size: number;
  font?: 'ui' | 'title';
  color?: PaletteToken;
  stroke?: PaletteToken | null;
  weight?: '400' | '500' | '600' | '700';
  align?: 'left' | 'center' | 'right';
  /** Перенос по ширине, логические единицы. */
  wrap?: number;
  originX?: number;
  originY?: number;
}

/** Слои отрисовки внутри сцены интерфейса. */
export const DEPTH = { base: 0, window: 1000, toast: 3000, tooltip: 3500, focus: 4000 } as const;

const CONTEXTS = new WeakMap<Scene, UiContext>();

export class UiContext {
  readonly scene: Scene;
  readonly stack = new ScreenStack();
  private targets = new Map<string, FocusTarget>();
  private focusedId: string | null = null;
  private keyboard = false;
  private ring: GameObjects.NineSlice;
  private texts = new Set<GameObjects.Text>();
  private seq = 0;

  static of(scene: Scene): UiContext {
    let c = CONTEXTS.get(scene);
    if (!c) {
      c = new UiContext(scene);
      CONTEXTS.set(scene, c);
    }
    return c;
  }

  private constructor(scene: Scene) {
    this.scene = scene;
    ensureUiTextures(scene);
    const [l, r, t, b] = SLICE.focus;
    this.ring = scene.add.nineslice(0, 0, TEX.focus, undefined, 96, 96, l, r, t, b).setOrigin(0.5).setDepth(DEPTH.focus).setVisible(false);
    this.ring.setScale(1 / TEX_SCALE);

    const onLayout = (lay: Layout): void => {
      const res = textResolution(lay);
      for (const tx of this.texts) if (tx.style.resolution !== res) tx.setResolution(res);
    };
    scene.game.events.on(LAYOUT_EVENT, onLayout);
    const kb = scene.input.keyboard;
    const onKey = (e: KeyboardEvent): void => this.onKey(e);
    kb?.on('keydown', onKey);
    const onPointer = (): void => this.setKeyboardMode(false);
    scene.input.on('pointerdown', onPointer);
    const onUpdate = (): void => this.updateRing();
    scene.events.on('postupdate', onUpdate);
    this.stack.onChange(() => this.afterStackChange());
    onSceneEnd(scene, () => {
      scene.game.events.off(LAYOUT_EVENT, onLayout);
      kb?.off('keydown', onKey);
      scene.input.off('pointerdown', onPointer);
      scene.events.off('postupdate', onUpdate);
      this.stack.clear();
      CONTEXTS.delete(scene);
    });
  }

  get layout(): Layout {
    return getLayout(this.scene);
  }

  /** Уникальный id для компонента. */
  uid(prefix: string): string {
    return `${prefix}-${++this.seq}`;
  }

  /** Получает ли ввод слой (null — основной экран). */
  active(layer: string | null): boolean {
    return this.stack.isActive(layer);
  }

  text(x: number, y: number, s: string, o: TextOptions): GameObjects.Text {
    const stroke = o.stroke === undefined ? null : o.stroke;
    const tx = this.scene.add.text(x, y, s, {
      fontFamily: o.font === 'title' ? FONT_TITLE : FONT_UI,
      fontSize: `${o.size}px`,
      fontStyle: o.font === 'title' ? TITLE_WEIGHT : (o.weight ?? '600'),
      color: css(o.color ?? 'ink-900'),
      align: o.align ?? 'left',
      resolution: textResolution(this.layout),
      ...(stroke ? { stroke: css(stroke), strokeThickness: TEXT_STROKE } : {}),
      ...(o.wrap ? { wordWrap: { width: o.wrap, useAdvancedWrap: true } } : {}),
    });
    tx.setOrigin(o.originX ?? 0.5, o.originY ?? 0.5);
    this.texts.add(tx);
    tx.once('destroy', () => this.texts.delete(tx));
    return tx;
  }

  // --- Фокус ---

  register(t: FocusTarget): () => void {
    this.targets.set(t.id, t);
    return () => {
      this.targets.delete(t.id);
      if (this.focusedId === t.id) this.focusedId = null;
    };
  }

  get focused(): string | null {
    return this.focusedId;
  }

  get keyboardMode(): boolean {
    return this.keyboard;
  }

  focus(id: string | null): void {
    this.focusedId = id;
    if (id) this.targets.get(id)?.reveal?.();
  }

  private setKeyboardMode(on: boolean): void {
    this.keyboard = on;
  }

  private liveTargets(): Focusable[] {
    const out: Focusable[] = [];
    for (const t of this.targets.values()) {
      if (!this.active(t.layer)) continue;
      // Окно поверх: фокус только внутри верхнего слоя.
      if (this.stack.blocked && t.layer !== this.stack.top) continue;
      out.push({ id: t.id, rect: t.rect(), disabled: !t.enabled() });
    }
    return out;
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      this.stack.back();
      return;
    }
    const dir = keyToDir(e.key, e.shiftKey);
    if (dir) {
      if (e.key === 'Tab') e.preventDefault();
      const wasKeyboard = this.keyboard;
      this.setKeyboardMode(true);
      const items = this.liveTargets();
      const has = this.focusedId !== null && items.some((i) => i.id === this.focusedId);
      // Первое нажатие только показывает, где фокус; следующие — двигают его.
      if (!has) this.focus(nextFocus(items, null, dir));
      else if (wasKeyboard) this.focus(nextFocus(items, this.focusedId, dir));
      else this.focus(this.focusedId);
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && this.keyboard && this.focusedId) {
      const t = this.targets.get(this.focusedId);
      if (t && t.enabled() && this.active(t.layer)) {
        e.preventDefault();
        t.activate();
      }
    }
  }

  private afterStackChange(): void {
    // Фокус остался в перекрытом слое — переносим в верхний.
    const t = this.focusedId ? this.targets.get(this.focusedId) : undefined;
    if (t && this.active(t.layer) && (!this.stack.blocked || t.layer === this.stack.top)) return;
    const items = this.liveTargets();
    this.focusedId = nextFocus(items, null, 'next');
  }

  /** Вызвать после закрытия окна: вернуть фокус туда, где он был. */
  restoreFocus(id: string | null): void {
    if (id && this.targets.has(id)) this.focus(id);
  }

  private updateRing(): void {
    const t = this.keyboard && this.focusedId ? this.targets.get(this.focusedId) : undefined;
    if (!t || !this.active(t.layer)) {
      this.ring.setVisible(false);
      return;
    }
    const r = t.rect();
    const pad = 8;
    this.ring
      .setVisible(true)
      .setPosition(r.x + r.w / 2, r.y + r.h / 2)
      .setSize((r.w + pad * 2) * TEX_SCALE, (r.h + pad * 2) * TEX_SCALE);
  }
}
