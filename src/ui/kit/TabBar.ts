/**
 * Нижние вкладки (S3.1): лента киновари и медальоны с иконками, как в макете главного экрана.
 *
 * - Активный медальон крупнее, в золотом ромбе, под ним подпись — игрок видит, где он,
 *   не только по цвету (навык game-ui-ux: «цвет — не единственный сигнал»).
 * - Касание срабатывает при отпускании и только если палец не уехал; долгое нажатие на любой
 *   вкладке показывает её название (onHold) — подсказка для иконок без подписи.
 * - Значок «!» или число на каждой вкладке (badge).
 * - С клавиатуры: фокус стрелками, Enter выбирает.
 * Позиция — левый верхний угол области вкладок (layout.tabs).
 */
import { GameObjects, type Input, type Scene } from 'phaser';
import type { Rect } from '../layout.ts';
import { GestureTracker } from '../model/gesture.ts';
import { MOTION, TOUCH_MIN, TYPE } from '../theme.ts';
import { worldPoint } from './Button.ts';
import { UiContext } from './context.ts';
import { ICON_SIZE, SLICE, TEX, TEX_SCALE, activeRingShare, iconTex, isArt, type IconName } from './textures.ts';
import { Badge } from './widgets.ts';

export interface TabSpec {
  readonly id: string;
  readonly icon: IconName;
  readonly label: string;
}

export interface TabBarOptions {
  layer?: string | null;
  /** Вкладку выбрали (касанием или с клавиатуры). Повторное касание активной тоже приходит. */
  onSelect?: (id: string, again: boolean) => void;
  /** Долгое нажатие: true — началось, false — палец отпущен. */
  onHold?: (id: string, on: boolean, anchor: Rect) => void;
}

const RIBBON_H = 64;
/** Рисованная лента выше: орнамент в ней крупнее, и медальоны стоят на ней, как в макете. */
const RIBBON_H_ART = 84;
/** Медальон: обычный и активный, логические единицы. */
const MEDAL = 76;
const MEDAL_ACTIVE = 100;
/** Рисованный активный медальон — ромб, круг в нём занимает 62 %: сам ромб крупнее. */
const MEDAL_ACTIVE_ART = 132;

interface Tab {
  spec: TabSpec;
  holder: GameObjects.Container;
  medal: GameObjects.Image;
  icon: GameObjects.Image;
  badge: Badge;
  unregister: () => void;
}

export class TabBar extends GameObjects.Container {
  readonly ui: UiContext;
  private ribbon: GameObjects.NineSlice | GameObjects.TileSprite;
  private ribbonH: number;
  private label: GameObjects.Text;
  private tabs: Tab[] = [];
  private activeId: string;
  private rect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  private step = 0;
  private gesture = new GestureTracker();
  private pointerId = -1;
  private pressedIdx = -1;
  private o: TabBarOptions;

  constructor(scene: Scene, specs: readonly TabSpec[], active: string, o: TabBarOptions = {}) {
    super(scene, 0, 0);
    this.ui = UiContext.of(scene);
    this.o = o;
    this.activeId = specs.some((s) => s.id === active) ? active : (specs[0]?.id ?? '');
    if (isArt(TEX.ribbon)) {
      // Рисованная лента — полоса орнамента, обрезанная по периоду узора: повторяется без шва.
      // TileSprite, а не NineSlice: узор масштабируется по высоте ленты и не сплющивается.
      this.ribbonH = RIBBON_H_ART;
      const src = scene.textures.get(TEX.ribbon).getSourceImage();
      const ts = new GameObjects.TileSprite(scene, 0, 0, 100, this.ribbonH, TEX.ribbon);
      ts.setTileScale(this.ribbonH / src.height).setOrigin(0, 0.5);
      this.ribbon = ts;
    } else {
      this.ribbonH = RIBBON_H;
      const [sl, sr, st, sb] = SLICE.ribbon;
      this.ribbon = new GameObjects.NineSlice(scene, 0, 0, TEX.ribbon, undefined, 100, RIBBON_H * TEX_SCALE, sl, sr, st, sb, true, false);
      this.ribbon.setScale(1 / TEX_SCALE).setOrigin(0, 0.5);
    }
    this.add(this.ribbon);
    for (const spec of specs) {
      const holder = new GameObjects.Container(scene, 0, 0);
      const medal = new GameObjects.Image(scene, 0, 0, TEX.medal);
      const icon = new GameObjects.Image(scene, 0, 0, iconTex(spec.icon));
      const badge = new Badge(scene, 0, 0, 36);
      holder.add([medal, icon, badge]);
      this.add(holder);
      const tab: Tab = { spec, holder, medal, icon, badge, unregister: () => {} };
      tab.unregister = this.ui.register({
        id: this.ui.uid('tab'),
        layer: o.layer ?? null,
        rect: () => this.hitRect(this.tabs.indexOf(tab)),
        enabled: () => this.visible,
        activate: () => this.choose(this.tabs.indexOf(tab)),
      });
      this.tabs.push(tab);
    }
    this.label = this.ui.text(0, 0, '', { size: TYPE.caption, color: 'parch-100', stroke: 'ink-900', weight: '900' });
    this.add(this.label);

    scene.input.on('pointerdown', this.onDown, this);
    scene.input.on('pointermove', this.onMove, this);
    scene.input.on('pointerup', this.onUp, this);
    scene.input.on('pointerupoutside', this.onUp, this);
    scene.events.on('update', this.tick, this);
    this.once('destroy', () => {
      scene.input.off('pointerdown', this.onDown, this);
      scene.input.off('pointermove', this.onMove, this);
      scene.input.off('pointerup', this.onUp, this);
      scene.input.off('pointerupoutside', this.onUp, this);
      scene.events.off('update', this.tick, this);
      for (const t of this.tabs) t.unregister();
    });
    scene.add.existing(this);
  }

  get activeTab(): string {
    return this.activeId;
  }

  /**
   * Разместить в области вкладок. span — по какой ширине тянуть ленту (обычно весь экран:
   * в макете лента идёт от края до края, а медальоны стоят в области вкладок).
   */
  layoutIn(r: Rect, span?: { x: number; w: number }): this {
    this.rect = r;
    this.setPosition(r.x, r.y);
    const sx = span ? span.x - r.x : 0;
    const sw = span ? span.w : r.w;
    if (this.ribbon instanceof GameObjects.TileSprite) {
      this.ribbon.setPosition(sx, r.h / 2).setSize(sw, this.ribbonH);
      // Узор начинается от середины экрана: по краям он симметричен при любой ширине.
      this.ribbon.tilePositionX = -((sw / 2) / this.ribbon.tileScaleX);
    } else this.ribbon.setPosition(sx, r.h / 2).setSize(sw * TEX_SCALE, this.ribbonH * TEX_SCALE);
    this.step = this.tabs.length > 0 ? r.w / this.tabs.length : 0;
    this.tabs.forEach((t, i) => t.holder.setPosition(this.step * (i + 0.5), r.h / 2));
    this.applyActive(false);
    return this;
  }

  select(id: string, animate = true): this {
    if (!this.tabs.some((t) => t.spec.id === id)) return this;
    this.activeId = id;
    this.applyActive(animate);
    return this;
  }

  /** Значок на вкладке: true — «!», число — счётчик, null/0 — спрятать. */
  setBadge(id: string, v: boolean | number | null): this {
    this.tabs.find((t) => t.spec.id === id)?.badge.show(v);
    return this;
  }

  setLabels(labels: Readonly<Record<string, string>>): this {
    for (const t of this.tabs) {
      const s = labels[t.spec.id];
      if (s !== undefined) (t.spec as { label: string }).label = s;
    }
    this.applyActive(false);
    return this;
  }

  /** Где вкладка на экране (логические единицы), не меньше TOUCH_MIN. */
  hitRect(i: number): Rect {
    const w = Math.max(TOUCH_MIN, Math.min(this.step, MEDAL_ACTIVE + 16));
    const h = Math.max(TOUCH_MIN, Math.min(this.rect.h, MEDAL_ACTIVE + 8));
    const cx = this.rect.x + this.step * (i + 0.5);
    const cy = this.rect.y + this.rect.h / 2;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }

  private applyActive(animate: boolean): void {
    const art = isArt(TEX.medalActive);
    const maxD = art ? Math.min(this.rect.h + 32, this.step + 8) : Math.min(this.rect.h + 8, this.step - 6);
    const share = activeRingShare();
    this.tabs.forEach((t, i) => {
      const on = t.spec.id === this.activeId;
      const want = on ? (art ? MEDAL_ACTIVE_ART : MEDAL_ACTIVE) : MEDAL;
      const d = Math.max(40, Math.min(want, on ? maxD : Math.min(maxD, this.step - 6)));
      t.medal.setTexture(on ? TEX.medalActive : TEX.medal);
      // Медальон вписан в квадрат текстуры (176 px = 88 единиц); у активного круг — доля ромба.
      t.medal.setScale(d / 88 / TEX_SCALE);
      const ring = on ? d * share : d;
      // Рисованное кольцо толще нарисованного кодом: иконка чуть меньше, чтобы не налезать на золото.
      const iconD = ring * (art ? 0.6 : 0.56);
      t.icon.setScale(iconD / ICON_SIZE / TEX_SCALE);
      t.badge.setPosition(ring * 0.38, -ring * 0.38);
      this.scene.tweens.killTweensOf(t.holder);
      t.holder.setScale(1).setDepth(on ? 1 : 0);
      if (on && animate) this.scene.tweens.add({ targets: t.holder, scale: { from: 0.8, to: 1 }, duration: 260, ease: 'Back.easeOut' });
      if (on) {
        this.label.setText(t.spec.label);
        const maxW = Math.max(this.step * 1.4, 120);
        const k = this.label.width > maxW ? maxW / this.label.width : 1;
        this.label.setScale(k);
        // Подпись под медальоном, но не ниже полосы вкладок: ниже — край экрана или жестовая зона.
        const below = this.rect.h / 2 + ring * 0.5 + 4;
        const lowest = this.rect.h - (this.label.height * k) / 2 - 2;
        this.label.setPosition(this.step * (i + 0.5), Math.min(below, lowest));
      }
    });
    this.bringToTop(this.label);
  }

  private indexAt(wx: number, wy: number): number {
    for (let i = 0; i < this.tabs.length; i++) {
      const r = this.hitRect(i);
      if (wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h) return i;
    }
    return -1;
  }

  private live(): boolean {
    return this.visible && this.ui.active(this.o.layer ?? null);
  }

  private onDown(p: Input.Pointer): void {
    if (!this.live()) return;
    const w = worldPoint(this.scene, p);
    const i = this.indexAt(w.x, w.y);
    if (i < 0) return;
    this.pointerId = p.id;
    this.pressedIdx = i;
    this.gesture.down(w.x, w.y, this.scene.time.now);
    const h = this.tabs[i]!.holder;
    this.scene.tweens.killTweensOf(h);
    this.scene.tweens.add({ targets: h, scale: MOTION.pressScale, duration: MOTION.press, ease: 'Quad.easeOut' });
  }

  private onMove(p: Input.Pointer): void {
    if (p.id !== this.pointerId) return;
    const w = worldPoint(this.scene, p);
    const ev = this.gesture.move(w.x, w.y, this.scene.time.now);
    if (ev === 'drag-start') this.releasePress();
    else if (ev === 'long-press') this.hold(true);
  }

  private onUp(p: Input.Pointer): void {
    if (p.id !== this.pointerId) return;
    this.pointerId = -1;
    const w = worldPoint(this.scene, p);
    const ev = this.gesture.up(w.x, w.y, this.scene.time.now);
    const i = this.pressedIdx;
    if (ev === 'hold-end') this.hold(false);
    this.releasePress();
    if (ev === 'tap' && i >= 0 && this.indexAt(w.x, w.y) === i) this.choose(i);
  }

  private tick(): void {
    if (this.gesture.phase === 'pressed' && this.gesture.update(this.scene.time.now) === 'long-press') this.hold(true);
    if (this.gesture.phase !== 'idle' && !this.live()) {
      if (this.gesture.phase === 'held') this.hold(false);
      this.gesture.cancel();
      this.pointerId = -1;
      this.releasePress();
    }
  }

  private hold(on: boolean): void {
    const t = this.tabs[this.pressedIdx];
    if (t) this.o.onHold?.(t.spec.id, on, this.hitRect(this.pressedIdx));
  }

  private releasePress(): void {
    const t = this.tabs[this.pressedIdx];
    if (t) {
      this.scene.tweens.killTweensOf(t.holder);
      this.scene.tweens.add({ targets: t.holder, scale: 1, duration: MOTION.release, ease: 'Back.easeOut' });
    }
  }

  private choose(i: number): void {
    const t = this.tabs[i];
    if (!t) return;
    const again = t.spec.id === this.activeId;
    if (!again) this.select(t.spec.id);
    this.o.onSelect?.(t.spec.id, again);
  }
}
