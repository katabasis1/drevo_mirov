import { GameObjects, type Input, Scene } from 'phaser';
import { ART } from '../art/manifest.ts';
import { CONTENT, TIER_BY_NO } from '../content/index.ts';
import { growTier, tap } from '../core/actions.ts';
import { formatNum } from '../core/format.ts';
import { canAfford, type Cost } from '../core/state.ts';
import { getLocale, t } from '../i18n/index.ts';
import { FONT_TITLE, FONT_UI, TITLE_WEIGHT } from '../ui/fonts.ts';
import { iconTex, TEX } from '../ui/kit/textures.ts';
import type { Layout } from '../ui/layout.ts';
import { color, css } from '../ui/palette.ts';
import { onLayout, sharpenTexts } from '../ui/screen.ts';
import { SCENE } from './keys.ts';
import { getSession, getSound } from './session.ts';

/** Ключи рисованных ассетов мира (src/art/manifest.ts → ART.world). */
const W = {
  bgPortrait: 'bg-portrait',
  bgLand: 'bg-land',
  trunk: 'trunk',
  crown: 'crown',
  roots: 'roots',
  tier: (no: number) => `tier-${no}`,
} as const;

const G = ART.geom;
/** Шаг яруса в пикселях ассета коры: куски чуть заходят друг на друга, чтобы не было щели. */
const STEP = G.trunk.h - 6;
/** Насколько крона опускается на верхний ярус (доля её высоты): ветви свисают на кору. */
const CROWN_DROP = 0.28;
/** Насколько корни заходят под нижний ярус, пиксели ассета. */
const ROOTS_TUCK = 40;
/** Порог, после которого касание становится прокруткой, логические единицы. */
const DRAG_START = 14;
/** Фон сдвигается за стволом на эту долю (параллакс). */
const PARALLAX = 0.06;

/** Где стоит граница верхнего открытого и запертого ярусов: доля высоты области мира сверху. */
const HOME_AT = 0.42;

/** Связка «Вырастить ярус» при масштабе 1, логические единицы: название с замком, медальон, цена. */
const GROW = { name: 30, medal: 124, price: 26, gap: 10 } as const;

/** Сколько ярусов нарисовано (на остальные интерьеров пока нет). */
const PAINTED_TIERS = 3;

interface Hit {
  x: number;
  y: number;
  w: number;
  h: number;
  on: () => void;
}

/**
 * Мир: рисованная долина на весь экран и Древо из кусков коры. Каждый открытый ярус — кора
 * с дуплом, в дупле интерьер; над верхним открытым — запертый ярус с кнопкой «Вырастить»;
 * сверху крона, снизу корни. Ствол прокручивается вертикальным свайпом, фон чуть отстаёт.
 * Касание Сердца (ярус 1) приносит Живу.
 *
 * Если ассеты мира не загрузились, рисуется прежняя заглушка из фигур.
 */
export class WorldScene extends Scene {
  private bg!: GameObjects.Image;
  private tree!: GameObjects.Container;
  private texts: GameObjects.Text[] = [];
  private hits: Hit[] = [];
  private layout: Layout | null = null;
  /** Масштаб дерева: логических единиц на пиксель ассета коры. */
  private k = 1;
  /** Пределы прокрутки (y контейнера) и где стоит ствол сейчас. */
  private minY = 0;
  private maxY = 0;
  private homeY = 0;
  private builtTiers = -1;
  private drag: { id: number; y0: number; tree0: number; moved: boolean } | null = null;
  private fallback = false;
  /** Кнопка «Вырастить ярус»: раскладывается после того, как ствол встал «домой». */
  private growUi: {
    x: number;
    hollowTop: number;
    hollowBottom: number;
    name: GameObjects.Text;
    lock: GameObjects.Image;
    medal: GameObjects.Image;
    icon: GameObjects.Image;
    glow: GameObjects.Arc;
    price: GameObjects.Text;
    hit: Hit;
  } | null = null;

  constructor() {
    super(SCENE.world);
  }

  create(): void {
    this.fallback = !this.textures.exists(W.trunk) || !this.textures.exists(W.bgPortrait);
    this.bg = this.add.image(0, 0, this.textures.exists(W.bgPortrait) ? W.bgPortrait : '__WHITE');
    this.tree = this.add.container(0, 0);
    if (this.fallback) this.bg.setTint(color('sky-500'));
    onLayout(this, (l) => this.relayout(l));
    this.input.on('pointerdown', this.onDown, this);
    this.input.on('pointermove', this.onMove, this);
    this.input.on('pointerup', this.onUp, this);
    this.input.on('pointerupoutside', this.onUp, this);
    this.events.on('update', this.tick, this);
  }

  private get state() {
    return getSession(this).state;
  }

  private tick(): void {
    if (this.layout && this.state.tiers !== this.builtTiers) this.relayout(this.layout);
  }

  private relayout(l: Layout): void {
    this.layout = l;
    const land = l.width > l.height;
    // Фон — «cover» на весь экран с запасом по высоте для параллакса.
    const bgKey = land && this.textures.exists(W.bgLand) ? W.bgLand : W.bgPortrait;
    if (this.textures.exists(bgKey)) this.bg.setTexture(bgKey);
    const src = this.bg.frame;
    const cover = Math.max(l.width / src.width, (l.height * (1 + PARALLAX * 2)) / src.height);
    this.bg.setScale(cover).setPosition(l.width / 2, l.height / 2);
    if (this.fallback) this.bg.setDisplaySize(l.width, l.height);

    // Ярус занимает ~62 % высоты области мира (видно и соседний), но не шире области мира.
    this.k = Math.min((l.world.w * 0.98) / G.trunk.w, (l.world.h * 0.62) / G.trunk.h);
    this.tree.setScale(this.k);
    this.build();
    this.tree.x = l.world.x + l.world.w / 2;
    this.placeHome(l);
    this.layoutGrow(l);
    sharpenTexts(this.texts, l);
  }

  /** Сколько ярусов показать открытыми и есть ли над ними запертый. */
  private tierPlan(): { open: number; locked: number | null } {
    const open = Math.max(1, Math.min(this.state.tiers, CONTENT.tiers.length));
    const next = TIER_BY_NO.get(open + 1);
    return { open, locked: next && next.available ? next.no : null };
  }

  /** Собрать Древо в координатах контейнера: (0, 0) — середина низа яруса 1, пиксели ассетов. */
  private build(): void {
    this.tree.removeAll(true);
    this.texts = [];
    this.hits = [];
    this.growUi = null;
    this.builtTiers = this.state.tiers;
    if (this.fallback) return this.buildFallback();
    const { open, locked } = this.tierPlan();
    const pieces = open + (locked ? 1 : 0);
    const top = (i: number): number => -(i + 1) * STEP; // верх куска коры i (0 — ярус 1)
    const [hx1, hy1, hx2, hy2] = G.trunk.hollow;
    const hw = hx2 - hx1;
    const hh = hy2 - hy1;
    const hcx = (hx1 + hx2) / 2 - G.trunk.w / 2;

    // Корни — под нижним ярусом.
    this.tree.add(this.add.image(0, -ROOTS_TUCK, W.roots).setOrigin(0.5, 0));

    // Интерьеры — за корой: дупло в коре прозрачное.
    for (let i = 0; i < pieces; i++) {
      const no = i + 1;
      const hcy = top(i) + (hy1 + hy2) / 2;
      if (no <= open) {
        const key = this.textures.exists(W.tier(no)) ? W.tier(no) : W.tier(Math.min(no, PAINTED_TIERS));
        const img = this.add.image(hcx, hcy, key);
        img.setScale(Math.max(hw / img.width, hh / img.height) * 1.02);
        this.tree.add(img);
        if (no === 1) this.hits.push({ x: hcx - hw / 2, y: hcy - hh / 2, w: hw, h: hh, on: () => this.tapHeart(hcx, hcy) });
      } else {
        // Запертый ярус: тёмное дупло с отблеском следующего интерьера.
        const back = this.add.rectangle(hcx, hcy, hw + 40, hh + 40, color('ink-900'));
        this.tree.add(back);
        const key = W.tier(Math.min(no, PAINTED_TIERS));
        if (this.textures.exists(key)) {
          const ghost = this.add.image(hcx, hcy, key).setAlpha(0.22).setTint(color('teal-600'));
          ghost.setScale(Math.max(hw / ghost.width, hh / ghost.height) * 1.02);
          this.tree.add(ghost);
        }
      }
    }
    // Кора поверх интерьеров, снизу вверх.
    for (let i = 0; i < pieces; i++) this.tree.add(this.add.image(0, top(i) + STEP, W.trunk).setOrigin(0.5, 1));
    // Крона над верхним куском.
    const crownBottom = top(pieces - 1) + G.crown.h * CROWN_DROP;
    this.tree.add(this.add.image(0, crownBottom, W.crown).setOrigin(0.5, 1));

    if (locked) this.buildGrow(locked, hcx, top(pieces - 1) + hy1, top(pieces - 1) + hy2);

    // Пределы прокрутки в пикселях ассета: от верха кроны до низа корней.
    this.contentTop = crownBottom - G.crown.h;
    this.contentBottom = -ROOTS_TUCK + G.roots.h;
    this.focusY = top(open - 1); // граница верхнего открытого и запертого ярусов
  }

  private contentTop = 0;
  private contentBottom = 0;
  private focusY = 0;

  /**
   * Кнопка «Вырастить ярус» в запертом дупле: название с замком, медальон со стрелкой и цена.
   * Здесь только создаётся; где и какого размера — решает layoutGrow, когда ствол встал «домой».
   */
  private buildGrow(no: number, x: number, hollowTop: number, hollowBottom: number): void {
    const def = TIER_BY_NO.get(no);
    if (!def) return;
    const medal = this.add.image(x, 0, TEX.medalActive);
    const icon = this.add.image(x, 0, iconTex('upgrades'));
    const lock = this.add.image(x, 0, iconTex('lock'));
    const glow = this.add.circle(x, 0, 10, color('gold-300'), 0.18);
    this.tweens.add({ targets: glow, scale: 1.25, alpha: 0.05, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    const name = this.label(x, 0, t(`tier.${def.id}.name`), GROW.name, true);
    const cost = Object.entries(def.growCost as Cost)
      .map(([res, v]) => `${formatNum(v, { locale: getLocale() })} ${t(`res.${res}.name`)}`)
      .join(' · ');
    const price = this.label(x, 0, cost, GROW.price, false);
    const ok = canAfford(this.state, def.growCost as Cost);
    price.setColor(css(ok ? 'zhiva-300' : 'parch-300'));
    this.tree.add([glow, medal, icon, lock, name, price]);
    const hit: Hit = { x: 0, y: 0, w: 0, h: 0, on: () => this.grow(medal) };
    this.hits.push(hit);
    this.growUi = { x, hollowTop, hollowBottom, name, lock, medal, icon, glow, price, hit };
  }

  /**
   * Уложить «Вырастить ярус» в ту часть запертого дупла, которую видно, когда ствол «дома».
   * Раньше название стояло у верхнего края дупла и уходило под верхнюю плашку. Теперь связка
   * стоит снизу вверх от нижнего края дупла и уменьшается, если видимая часть низкая (планшет).
   */
  private layoutGrow(l: Layout): void {
    const g = this.growUi;
    if (!g) return;
    const k = this.k;
    const u = 1 / k; // логическая единица в пикселях ассета
    // Видимая часть дупла в логических единицах при стволе «дома».
    const screenTop = Math.max(l.world.y + 8, this.homeY + g.hollowTop * k);
    const screenBottom = this.homeY + g.hollowBottom * k - 10;
    const room = Math.max(0, screenBottom - screenTop);
    const natural = GROW.name + GROW.gap + GROW.medal + GROW.gap + GROW.price;
    const s = Math.max(0.55, Math.min(1, room / natural));
    const x = g.x;
    let y = screenBottom; // снизу вверх, в логических единицах экрана
    const toTree = (sy: number): number => (sy - this.homeY) * u;
    // Цена.
    const priceH = GROW.price * s;
    g.price.setFontSize(Math.round(GROW.price * s * u)).setStroke(css('ink-900'), Math.max(2, Math.round(GROW.price * s * u * 0.2)));
    g.price.setPosition(x, toTree(y - priceH / 2));
    y -= priceH + GROW.gap * s;
    // Медальон со стрелкой и свечение.
    const md = GROW.medal * s;
    const my = toTree(y - md / 2);
    g.medal.setPosition(x, my).setDisplaySize(md * u, md * u);
    g.icon.setPosition(x, my).setDisplaySize(md * 0.4 * u, md * 0.4 * u);
    g.glow.setPosition(x, my).setRadius(md * 0.6 * u);
    g.hit.x = x - md * 0.5 * u;
    g.hit.y = my - md * 0.5 * u;
    g.hit.w = md * u;
    g.hit.h = md * u;
    y -= md + GROW.gap * s;
    // Название с замком перед ним — одной строкой, не шире дупла.
    const nameH = GROW.name * s;
    g.name.setFontSize(Math.round(GROW.name * s * u)).setStroke(css('ink-900'), Math.max(2, Math.round(GROW.name * s * u * 0.2)));
    const lockD = nameH * 1.15;
    const maxW = (G.trunk.hollow[2] - G.trunk.hollow[0]) * 0.8;
    const nameW = Math.min(g.name.width, maxW - (lockD + 8) * u);
    g.name.setScale(g.name.width > nameW ? nameW / g.name.width : 1);
    const total = lockD * u + 8 * u + g.name.displayWidth;
    const ny = toTree(y - nameH / 2);
    g.lock.setPosition(x - total / 2 + (lockD * u) / 2, ny).setDisplaySize(lockD * u, lockD * u);
    g.name.setPosition(x - total / 2 + lockD * u + 8 * u + g.name.displayWidth / 2, ny);
  }

  private label(x: number, y: number, s: string, size: number, title: boolean): GameObjects.Text {
    const txt = this.add
      .text(x, y, s, {
        fontFamily: title ? FONT_TITLE : FONT_UI,
        fontSize: `${Math.round(size)}px`,
        fontStyle: title ? TITLE_WEIGHT : '700',
        color: css('parch-100'),
        stroke: css('ink-900'),
        strokeThickness: Math.max(2, Math.round(size * 0.2)),
      })
      .setOrigin(0.5);
    this.texts.push(txt);
    return txt;
  }

  /** Поставить ствол «домой»: граница верхнего открытого яруса — на 38 % области мира. */
  private placeHome(l: Layout): void {
    const k = this.k;
    const view = l.world;
    // Пределы: содержимое не отрывается от краёв области мира.
    const lo = view.y + view.h - this.contentBottom * k; // ниже нельзя: корни оторвутся от низа
    const hi = view.y - this.contentTop * k; // выше нельзя: крона оторвётся от верха
    this.minY = Math.min(lo, hi);
    this.maxY = Math.max(lo, hi);
    this.homeY = this.clampY(view.y + view.h * HOME_AT - this.focusY * k);
    this.setTreeY(this.homeY);
  }

  private clampY(y: number): number {
    return Math.min(this.maxY, Math.max(this.minY, y));
  }

  private setTreeY(y: number): void {
    this.tree.y = y;
    const l = this.layout;
    if (!l) return;
    const room = (this.bg.displayHeight - l.height) / 2;
    const shift = Math.max(-room, Math.min(room, (y - this.homeY) * PARALLAX));
    this.bg.y = l.height / 2 + shift;
  }

  // --- Касания ---

  /** Касание внутри области мира (а не по панелям интерфейса поверх). */
  private inWorld(p: Input.Pointer): boolean {
    const l = this.layout;
    if (!l) return false;
    const w = l.world;
    return p.worldX >= w.x && p.worldX <= w.x + w.w && p.worldY >= w.y && p.worldY <= w.y + w.h;
  }

  private onDown(p: Input.Pointer): void {
    if (!this.inWorld(p)) return;
    this.tweens.killTweensOf(this.tree);
    this.drag = { id: p.id, y0: p.worldY, tree0: this.tree.y, moved: false };
  }

  private onMove(p: Input.Pointer): void {
    const d = this.drag;
    if (!d || d.id !== p.id || !p.isDown) return;
    const dy = p.worldY - d.y0;
    if (!d.moved && Math.abs(dy) < DRAG_START) return;
    d.moved = true;
    // За пределами — с сопротивлением, как резинка.
    let y = d.tree0 + dy;
    if (y > this.maxY) y = this.maxY + (y - this.maxY) * 0.3;
    if (y < this.minY) y = this.minY + (y - this.minY) * 0.3;
    this.setTreeY(y);
  }

  private onUp(p: Input.Pointer): void {
    const d = this.drag;
    if (!d || d.id !== p.id) return;
    this.drag = null;
    if (d.moved) {
      const to = this.clampY(this.tree.y);
      if (to !== this.tree.y) this.tweens.add({ targets: this.tree, y: to, duration: 260, ease: 'Quad.easeOut', onUpdate: () => this.setTreeY(this.tree.y) });
      return;
    }
    // Касание: переводим в координаты дерева.
    const lx = (p.worldX - this.tree.x) / this.k;
    const ly = (p.worldY - this.tree.y) / this.k;
    for (const h of this.hits) if (lx >= h.x && lx <= h.x + h.w && ly >= h.y && ly <= h.y + h.h) return h.on();
  }

  private tapHeart(x: number, y: number): void {
    const s = this.state;
    const v = tap(s, s.lastTickAt);
    getSound(this)?.play('tap');
    const u = 1 / this.k;
    const jx = x + (Math.random() - 0.5) * 220;
    const txt = this.label(jx, y, `+${formatNum(v, { locale: getLocale() })}`, 40 * u, false).setColor(css('zhiva-300'));
    const ico = this.add.image(jx - txt.width / 2 - 26 * u, y, iconTex('zhiva')).setDisplaySize(44 * u, 44 * u);
    if (this.layout) sharpenTexts([txt], this.layout);
    this.tree.add([txt, ico]);
    this.tweens.add({
      targets: [txt, ico],
      y: `-=${160 * u}`,
      alpha: 0,
      duration: 900,
      ease: 'Quad.easeOut',
      onComplete: () => {
        txt.destroy();
        ico.destroy();
        this.texts = this.texts.filter((o) => o !== txt);
      },
    });
  }

  private grow(target: GameObjects.Image): void {
    const r = growTier(this.state, this.state.lastTickAt);
    getSound(this)?.play(r.ok ? 'tier' : 'deny');
    if (r.ok) return; // tick перестроит Древо
    this.tweens.add({ targets: target, angle: { from: -6, to: 6 }, duration: 60, yoyo: true, repeat: 2, onComplete: () => target.setAngle(0) });
  }

  // --- Заглушка без ассетов ---

  private buildFallback(): void {
    const g = this.add.graphics();
    this.tree.add(g);
    const bw = 1100;
    const bh = STEP;
    const open = this.tierPlan().open;
    for (let i = 0; i < open; i++) {
      const top = -(i + 1) * bh;
      g.fillStyle(color('ink-900')).fillRoundedRect(-bw / 2 - 6, top - 6, bw + 12, bh + 12, 60);
      g.fillStyle(color('bark-500')).fillRoundedRect(-bw / 2, top, bw, bh, 56);
      g.fillStyle(color('teal-900')).fillRoundedRect(-380, top + 60, 760, bh - 200, { tl: 300, tr: 300, bl: 30, br: 30 });
    }
    this.contentTop = -open * bh - 200;
    this.contentBottom = 100;
    this.focusY = -open * bh;
  }
}
