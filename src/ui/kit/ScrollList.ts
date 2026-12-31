/**
 * Список с инерционной прокруткой (S3.1): строки любой высоты, прокрутка пальцем с инерцией
 * и «резинкой» на краях, колесом мыши и с клавиатуры (фокус сам прокручивает к строке).
 *
 * - Физика — ScrollModel, раскладка строк — RowLayout, жест — GestureTracker (только по
 *   вертикали): всё это чистые модели с тестами.
 * - Обрезка по окну списка — CustomContext со scissor (WebGL, без лишнего прохода через
 *   кадровый буфер). В Canvas обрезки нет: там строки вне окна только прячутся.
 * - Ввод маска не режет, поэтому кнопки в строках получают `gate`: нажатие считается,
 *   только если палец внутри окна списка.
 * - Невидимые строки прячутся (setVisible(false)) — длинный список не тормозит.
 * Позиция — левый верхний угол окна списка.
 */
import { GameObjects, WEBGL, type Input, type Scene } from 'phaser';
import { GestureTracker } from '../model/gesture.ts';
import { RowLayout } from '../model/rows.ts';
import { ScrollModel } from '../model/scroll.ts';
import { color } from '../palette.ts';
import { MOTION } from '../theme.ts';
import { Button, worldPoint } from './Button.ts';
import { UiContext } from './context.ts';

export interface ScrollListOptions {
  w: number;
  h: number;
  layer?: string | null;
  gap?: number;
  padTop?: number;
  padBottom?: number;
}

/** Сколько логических единиц прокрутки даёт одна «строка» колеса (deltaMode = 1). */
const WHEEL_LINE = 40;

export class ScrollList extends GameObjects.Container {
  readonly ui: UiContext;
  readonly model = new ScrollModel();
  private rows = new RowLayout();
  private items: GameObjects.Container[] = [];
  private content: GameObjects.Container;
  private clip: GameObjects.Container;
  private bar: GameObjects.Graphics;
  private barAlpha = 0;
  private lw: number;
  private lh: number;
  private layer: string | null;
  private gesture = new GestureTracker({ axis: 'y' });
  private pointerId = -1;
  private lastStep = 0;

  constructor(scene: Scene, x: number, y: number, o: ScrollListOptions) {
    super(scene, x, y);
    this.ui = UiContext.of(scene);
    this.lw = o.w;
    this.lh = o.h;
    this.layer = o.layer ?? null;
    this.rows = new RowLayout({ gap: o.gap ?? 12, padTop: o.padTop ?? 8, padBottom: o.padBottom ?? 16 });
    this.content = new GameObjects.Container(scene, 0, 0);
    if (scene.game.renderer.type === WEBGL) {
      this.clip = new GameObjects.CustomContext(scene, 0, 0, [this.content], (ctx) => {
        const r = this.screenRect();
        ctx.setScissorEnable(true);
        ctx.setScissorBox(r.x, r.y, r.w, r.h);
      });
    } else {
      this.clip = new GameObjects.Container(scene, 0, 0, [this.content]);
    }
    this.bar = new GameObjects.Graphics(scene);
    this.add([this.clip, this.bar]);
    this.model.setSize(this.lh, this.rows.contentHeight);

    scene.input.on('pointerdown', this.onDown, this);
    scene.input.on('pointermove', this.onMove, this);
    scene.input.on('pointerup', this.onUp, this);
    scene.input.on('pointerupoutside', this.onUp, this);
    scene.input.on('wheel', this.onWheel, this);
    scene.events.on('update', this.tick, this);
    this.once('destroy', () => {
      scene.input.off('pointerdown', this.onDown, this);
      scene.input.off('pointermove', this.onMove, this);
      scene.input.off('pointerup', this.onUp, this);
      scene.input.off('pointerupoutside', this.onUp, this);
      scene.input.off('wheel', this.onWheel, this);
      scene.events.off('update', this.tick, this);
    });
    this.lastStep = scene.time.now;
    scene.add.existing(this);
  }

  get listWidth(): number {
    return this.lw;
  }
  get listHeight(): number {
    return this.lh;
  }
  get rowCount(): number {
    return this.items.length;
  }

  /** Для кнопок в строках: нажатие считается, только если палец в окне списка. */
  readonly gate = (wx: number, wy: number): boolean => this.containsWorld(wx, wy);

  /**
   * Добавить строку высотой h. Строка — контейнер с началом в левом верхнем углу, шириной
   * listWidth. Кнопкам внутри строки список сам ставит прокрутку к ним при фокусе.
   */
  addRow(row: GameObjects.Container, h: number): number {
    const i = this.rows.add(h);
    row.setPosition(0, this.rows.span(i).top);
    this.content.add(row);
    this.items.push(row);
    for (const b of findButtons(row)) b.revealer = () => this.revealRow(i);
    this.model.setSize(this.lh, this.rows.contentHeight);
    this.place();
    return i;
  }

  /** Убрать и уничтожить все строки. */
  clearRows(): void {
    for (const r of this.items) r.destroy();
    this.items = [];
    this.rows.clear();
    this.model.setSize(this.lh, this.rows.contentHeight);
    this.model.scrollTo(0, false);
    this.place();
  }

  resize(w: number, h: number): this {
    this.lw = w;
    this.lh = h;
    this.model.setSize(h, this.rows.contentHeight);
    this.place();
    return this;
  }

  /** Прокрутить так, чтобы строка была видна целиком. */
  revealRow(i: number, animate = true): void {
    const s = this.rows.span(i);
    this.model.ensureVisible(s.top, s.bottom, 12, animate);
    this.showBar();
  }

  scrollToTop(animate = true): void {
    this.model.scrollTo(0, animate);
  }

  /** Строки «волной» выезжают по очереди (открытие вкладки). */
  animateIn(): void {
    const range = this.rows.visible(this.model.pos, this.lh) ?? [0, -1];
    this.items.forEach((r, i) => {
      if (i < range[0] || i > range[1]) return;
      this.scene.tweens.killTweensOf(r);
      r.setAlpha(0).setX(36);
      this.scene.tweens.add({ targets: r, alpha: 1, x: 0, duration: 220, delay: (i - range[0]) * MOTION.rowStagger, ease: 'Cubic.easeOut' });
    });
  }

  /** Окно списка в пикселях холста (для scissor), с учётом масштаба родителей. */
  private screenRect(): { x: number; y: number; w: number; h: number } {
    const m = this.getWorldTransformMatrix();
    const cam = this.scene.cameras.main;
    const z = cam.zoom;
    const x0 = (m.tx - cam.scrollX) * z + cam.x;
    const y0 = (m.ty - cam.scrollY) * z + cam.y;
    const sx = Math.hypot(m.a, m.b) * z;
    const sy = Math.hypot(m.c, m.d) * z;
    const x = Math.floor(x0);
    const y = Math.floor(y0);
    return { x, y, w: Math.max(0, Math.ceil(x0 + this.lw * sx) - x), h: Math.max(0, Math.ceil(y0 + this.lh * sy) - y) };
  }

  private containsWorld(wx: number, wy: number): boolean {
    const m = this.getWorldTransformMatrix();
    const p = m.applyInverse(wx, wy);
    return p.x >= 0 && p.x <= this.lw && p.y >= 0 && p.y <= this.lh;
  }

  private worldOf(p: Input.Pointer): { x: number; y: number } {
    return worldPoint(this.scene, p);
  }

  private live(): boolean {
    return this.visible && this.ui.active(this.layer);
  }

  private onDown(p: Input.Pointer): void {
    if (!this.live()) return;
    const w = this.worldOf(p);
    if (!this.containsWorld(w.x, w.y)) return;
    this.pointerId = p.id;
    const now = eventTime(p);
    this.gesture.down(w.x, w.y, now);
    // Касание ловит летящий список, но в перетаскивание не переходит, пока палец не сдвинется.
    if (this.model.moving) this.model.beginDrag(w.y, now);
  }

  private onMove(p: Input.Pointer): void {
    if (p.id !== this.pointerId) return;
    const w = this.worldOf(p);
    const now = eventTime(p);
    const ev = this.gesture.move(w.x, w.y, now);
    if (ev === 'drag-start') {
      if (this.model.phase !== 'drag') this.model.beginDrag(w.y, now);
      this.showBar();
    }
    if (this.gesture.phase === 'dragging') this.model.drag(w.y, now);
  }

  private onUp(p: Input.Pointer): void {
    if (p.id !== this.pointerId) return;
    this.pointerId = -1;
    const w = this.worldOf(p);
    const now = eventTime(p);
    this.gesture.up(w.x, w.y, now);
    if (this.model.phase === 'drag') this.model.endDrag(now);
  }

  private onWheel(p: Input.Pointer, _over: unknown, _dx: number, dy: number): void {
    if (!this.live()) return;
    const w = this.worldOf(p);
    if (!this.containsWorld(w.x, w.y)) return;
    const ev = p.event as WheelEvent | undefined;
    const delta = ev && ev.deltaMode === 1 ? dy * WHEEL_LINE : ev && ev.deltaMode === 2 ? dy * this.lh : dy / this.ui.layout.unit;
    this.model.wheel(delta);
    this.showBar();
  }

  private tick(time: number): void {
    const dt = Math.min(0.1, Math.max(0, (time - this.lastStep) / 1000));
    this.lastStep = time;
    this.model.step(dt);
    if (this.model.phase !== 'idle') this.showBar();
    else this.barAlpha = Math.max(0, this.barAlpha - dt * 2.5);
    this.place();
  }

  private showBar(): void {
    if (this.model.scrollable) this.barAlpha = 1;
  }

  private place(): void {
    const pos = this.model.pos;
    this.content.setY(-pos);
    // Строки вне окна прячутся: меньше работы отрисовке (и в Canvas, где нет обрезки).
    const range = this.rows.visible(pos, this.lh, 8);
    this.items.forEach((r, i) => r.setVisible(range !== null && i >= range[0] && i <= range[1]));
    this.drawBar();
  }

  private drawBar(): void {
    const g = this.bar.clear();
    if (this.barAlpha <= 0 || !this.model.scrollable) return;
    const { size, offset } = this.model.thumb();
    const track = this.lh - 16;
    const h = Math.max(36, track * size);
    const y = 8 + (track - h) * offset;
    const x = this.lw - 10;
    g.fillStyle(color('ink-900'), 0.55 * this.barAlpha).fillRoundedRect(x - 4, y, 8, h, 4);
  }
}

function findButtons(o: GameObjects.Container): Button[] {
  const out: Button[] = [];
  for (const c of o.list) {
    if (c instanceof Button) out.push(c);
    else if (c instanceof GameObjects.Container) out.push(...findButtons(c));
  }
  return out;
}

/**
 * Время самого события касания, а не кадра. На слабом телефоне кадр бывает 100–300 мс, и все
 * движения пальца за кадр получают одно время: скорость броска выходит нулевой, инерции нет.
 */
function eventTime(p: Input.Pointer): number {
  const t = (p.event as Event | undefined)?.timeStamp;
  return typeof t === 'number' && t > 0 ? t : performance.now();
}
