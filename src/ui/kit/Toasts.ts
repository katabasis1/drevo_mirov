/**
 * Всплывающие сообщения (S3.1): «Сохранено», «Не хватает Живы», «Новое задание».
 * Очередь и склейка одинаковых — ToastQueue (чистая модель с тестами); здесь только отрисовка.
 *
 * - Плашки под верхней панелью, по центру, новые снизу; не больше трёх сразу.
 * - Вид зависит от рода: info — тёмная, good — зелёная, warn — киноварь; у warn ещё и «!»,
 *   чтобы смысл не держался на одном цвете.
 * - Повтор того же сообщения — «×N» и продление, а не новая плашка.
 * - Касание по плашке убирает её раньше времени. Ввод под плашкой не блокируется.
 */
import { GameObjects, type Scene } from 'phaser';
import type { Layout } from '../layout.ts';
import { ToastQueue, type ToastInput, type ToastKind } from '../model/toast.ts';
import { color, type PaletteToken } from '../palette.ts';
import { LAYOUT_EVENT } from '../screen.ts';
import { TYPE } from '../theme.ts';
import { worldPoint } from './Button.ts';
import { DEPTH, UiContext } from './context.ts';
import { SLICE, TEX, TEX_SCALE } from './textures.ts';

const KIND: Record<ToastKind, { fill: PaletteToken; text: PaletteToken }> = {
  info: { fill: 'teal-900', text: 'parch-100' },
  good: { fill: 'green-600', text: 'parch-100' },
  warn: { fill: 'verm-700', text: 'parch-100' },
};
const H = 64;
const GAP = 10;
const MAX_W = 560;
const ease = (x: number): number => 1 - (1 - x) * (1 - x);

interface View {
  root: GameObjects.Container;
  rim: GameObjects.NineSlice;
  bg: GameObjects.NineSlice;
  text: GameObjects.Text;
  count: number;
  slotY: number;
}

export class Toasts extends GameObjects.Container {
  readonly ui: UiContext;
  readonly queue = new ToastQueue();
  private views = new Map<number, View>();
  private top = 0;
  private cx = 0;
  private maxW = MAX_W;

  constructor(scene: Scene) {
    super(scene, 0, 0);
    this.ui = UiContext.of(scene);
    this.setDepth(DEPTH.toast);
    const onLayout = (l: Layout): void => this.relayout(l);
    scene.game.events.on(LAYOUT_EVENT, onLayout);
    scene.events.on('update', this.tick, this);
    scene.input.on('pointerup', this.onTap, this);
    this.once('destroy', () => {
      scene.game.events.off(LAYOUT_EVENT, onLayout);
      scene.events.off('update', this.tick, this);
      scene.input.off('pointerup', this.onTap, this);
    });
    this.relayout(this.ui.layout);
    scene.add.existing(this);
  }

  push(t: ToastInput): void {
    this.queue.push(t, this.scene.time.now);
    this.sync(this.scene.time.now);
  }

  /** Сколько сообщений на экране (для проверок). */
  get shown(): number {
    return this.views.size;
  }

  private relayout(l: Layout): void {
    this.cx = l.safeRect.x + l.safeRect.w / 2;
    this.top = l.topBar.y + l.topBar.h + 12;
    this.maxW = Math.min(MAX_W, l.safeRect.w - 32);
  }

  private tick(time: number): void {
    this.queue.update(time);
    this.sync(time);
  }

  private sync(now: number): void {
    const vis = this.queue.visible();
    const alive = new Set<number>();
    vis.forEach((t, i) => {
      alive.add(t.id);
      let v = this.views.get(t.id);
      if (!v) {
        v = this.make(t.kind);
        this.views.set(t.id, v);
      }
      const label = (t.kind === 'warn' ? '! ' : '') + t.text + (t.count > 1 ? `  ×${t.count}` : '');
      if (v.text.text !== label || v.count !== t.count) {
        const grew = v.count > 0 && t.count > v.count;
        v.text.setText(label);
        v.count = t.count;
        this.fit(v);
        if (grew) {
          this.scene.tweens.killTweensOf(v.text);
          v.text.setScale(v.text.scaleX);
          const s = v.text.scaleX;
          this.scene.tweens.add({ targets: v.text, scale: s * 1.12, duration: 90, yoyo: true });
        }
      }
      v.slotY = this.top + i * (H + GAP) + H / 2;
      const { phase, k } = this.queue.phase(t, now);
      if (phase === 'enter') {
        v.root.setAlpha(ease(k)).setY(v.slotY - 24 * (1 - ease(k)));
      } else if (phase === 'leave') {
        v.root.setAlpha(1 - k).setY(v.slotY - 16 * k);
      } else {
        // Плашка выше ушла — эта плавно поднимается на её место.
        v.root.setAlpha(1).setY(v.root.y + (v.slotY - v.root.y) * 0.25);
      }
      v.root.setX(this.cx);
    });
    for (const [id, v] of this.views) {
      if (!alive.has(id)) {
        v.root.destroy();
        this.views.delete(id);
      }
    }
  }

  private make(kind: ToastKind): View {
    const s = this.scene;
    const [l, r, t, b] = SLICE.pill;
    const rim = new GameObjects.NineSlice(s, 0, 0, TEX.pill, undefined, 200, H * TEX_SCALE, l, r, t, b).setScale(1 / TEX_SCALE).setTint(color('ink-900'));
    const bg = new GameObjects.NineSlice(s, 0, 0, TEX.pill, undefined, 200, (H - 8) * TEX_SCALE, l, r, t, b).setScale(1 / TEX_SCALE).setTint(color(KIND[kind].fill));
    const text = this.ui.text(0, 0, '', { size: TYPE.body, color: KIND[kind].text, weight: '700' });
    const root = new GameObjects.Container(s, this.cx, this.top, [rim, bg, text]);
    this.add(root);
    return { root, rim, bg, text, count: 0, slotY: this.top };
  }

  private fit(v: View): void {
    v.text.setScale(1);
    const inner = this.maxW - 48;
    if (v.text.width > inner) v.text.setScale(inner / v.text.width);
    const w = Math.max(200, Math.min(this.maxW, v.text.displayWidth + 56));
    v.rim.setSize(w * TEX_SCALE, H * TEX_SCALE);
    v.bg.setSize((w - 8) * TEX_SCALE, (H - 8) * TEX_SCALE);
  }

  private onTap(p: Parameters<typeof worldPoint>[1]): void {
    if (this.views.size === 0) return;
    const w = worldPoint(this.scene, p);
    for (const t of this.queue.visible()) {
      const v = this.views.get(t.id);
      if (!v) continue;
      const hw = v.rim.displayWidth / 2;
      if (Math.abs(w.x - v.root.x) <= hw && Math.abs(w.y - v.root.y) <= H / 2) {
        this.queue.dismiss(t.id, this.scene.time.now);
        return;
      }
    }
  }
}
