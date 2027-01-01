import { GameObjects, Scene } from 'phaser';
import { CONTENT, MILESTONES, textKey, type Effect, type GeneratorDef, type UpgradeDef } from '../content/index.ts';
import { buyGenerator, buyUpgrade, isUnlocked, quote } from '../core/actions.ts';
import type { BuyMode } from '../core/economy.ts';
import { formatNum } from '../core/format.ts';
import { collectMods } from '../core/mods.ts';
import { generatorRate, nextMilestone, resourceRates } from '../core/production.ts';
import { getLevel, getRes, type GameState } from '../core/state.ts';
import { getLocale, t } from '../i18n/index.ts';
import { Button } from '../ui/kit/Button.ts';
import { UiContext } from '../ui/kit/context.ts';
import { ScrollList } from '../ui/kit/ScrollList.ts';
import { Segmented } from '../ui/kit/Segmented.ts';
import { TabBar } from '../ui/kit/TabBar.ts';
import { SLICE, TEX, TEX_SCALE, iconTex, isArt, type IconName } from '../ui/kit/textures.ts';
import { Toasts } from '../ui/kit/Toasts.ts';
import { Counter, InfoCard, Panel, ProgressBar } from '../ui/kit/widgets.ts';
import type { Layout, Rect } from '../ui/layout.ts';
import { color, css } from '../ui/palette.ts';
import { onLayout, sharpenTexts } from '../ui/screen.ts';
import { clampScale } from '../ui/model/label-fit.ts';
import { TOUCH_MIN, TYPE } from '../ui/theme.ts';
import { EVT, SCENE } from './keys.ts';
import { getSession, getSound } from './session.ts';

/** Счётчики верхней плашки — как в макете главного экрана. */
/**
 * Счётчики верхней плашки — как в макете главного экрана. weight — доля ширины: у Живы число
 * длиннее всех («1,38K» против «64»), при равных долях оно ужималось мельче соседей.
 */
const TOP_RES: readonly { res: string; icon: IconName; weight: number }[] = [
  { res: 'zhiva', icon: 'zhiva', weight: 1.3 },
  { res: 'skazy', icon: 'skazy', weight: 0.9 },
  { res: 'dary', icon: 'dary', weight: 0.9 },
  { res: 'samocvety', icon: 'gems', weight: 0.9 },
];
const TOP_WEIGHT = TOP_RES.reduce((a, x) => a + x.weight, 0);

const TABS: readonly { id: string; icon: IconName }[] = [
  { id: 'tree', icon: 'tree' },
  { id: 'tasks', icon: 'tasks' },
  { id: 'upgrades', icon: 'upgrades' },
  { id: 'roots', icon: 'roots' },
  { id: 'settings', icon: 'settings' },
];

const MODES: readonly { mode: BuyMode; key: string }[] = [
  { mode: 1, key: 'ui.buy.x1' },
  { mode: 10, key: 'ui.buy.x10' },
  { mode: 'max', key: 'ui.buy.max' },
];

/** Медальон в дубовом венке для строки (рисованные ui-upg-*). */
const MEDAL_OF: Readonly<Record<string, string>> = {
  svetlyachok: 'firefly',
  rodnichok: 'fern',
  luchik: 'lamp',
  kolodec: 'acorn',
};

function medalKey(item: Item): string {
  if (item.kind === 'gen') return `ui-upg-${MEDAL_OF[item.def.id] ?? 'acorn'}`;
  // Улучшения касания — Сердце, остальные — свиток.
  return item.def.effects.some((e) => e.target.startsWith('tap')) ? 'ui-upg-heart' : 'ui-upg-scroll';
}

type Item = { kind: 'gen'; def: GeneratorDef } | { kind: 'upg'; def: UpgradeDef };

/**
 * Уже этого список покупок раскладывает карточку в два этажа (ПК-макет: узкая панель слева),
 * шире — в одну строку (телефонный макет: панель во всю ширину).
 */
const ROW_COMPACT_W = 420;
/** Узкая карточка: 10 + название 32 + полоса 26 + зазоры + кнопка цены 50 + 10. */
const ROW_H_COMPACT = 140;
const ROW_H_WIDE = 100;
const ROW_PAD = 10;
const ROW_BTN_H = 50;

/** Ужать надпись до ширины w (и не растягивать). */
function fitWidth(tx: GameObjects.Text, w: number): void {
  tx.setScale(1);
  if (tx.width > w) tx.setScale(clampScale(w / tx.width));
}

interface Row {
  item: Item;
  btn: Button;
  bar: ProgressBar | null;
  lvl: GameObjects.Text;
  fit: () => void;
}

const fmt = (v: Parameters<typeof formatNum>[0]): string => formatNum(v, { locale: getLocale() });

/** Значение эффекта в описании: ×2, +25 %, +0.03. */
function effectText(e: Effect | undefined): string {
  if (!e) return '';
  if (e.op === 'mul') return `×${fmt(e.value)}`;
  if (e.op === 'pct') return `+${fmt(e.value * 100)} %`;
  return `+${fmt(e.value)}`;
}

/**
 * Главный экран поверх мира (S3.2): верхняя плашка с ресурсами, панель покупок с ×1/×10/МАКС
 * и списком генераторов и улучшений из настоящей экономики, лента вкладок. Компоненты — из
 * src/ui/kit, текстуры — рисованные ассеты (src/art), код рисует замену, только если их нет.
 *
 * В разработке `?layout=1` показывает безопасную зону, область мира и размеры окна,
 * а касание рисует кольцо — проверка, что координаты ввода совпадают с картинкой.
 */
export class UIScene extends Scene {
  private ui!: UiContext;
  private built: GameObjects.GameObject[] = [];
  private texts: GameObjects.Text[] = [];
  private counters: { res: string; c: Counter }[] = [];
  private rateText: GameObjects.Text | null = null;
  private list: ScrollList | null = null;
  private panel: Panel | null = null;
  private rows: Row[] = [];
  private modes: Segmented<BuyMode> | null = null;
  private tabs: TabBar | null = null;
  private toasts!: Toasts;
  private card!: InfoCard;
  private mode: BuyMode = 1;
  private tab = 'upgrades';
  private itemsKey = '';
  private nextCheck = 0;
  private layout: Layout | null = null;
  private rateRoom = 0;
  private debug: GameObjects.Graphics | null = null;
  private info: GameObjects.Text | null = null;

  constructor() {
    super(SCENE.ui);
  }

  private get state(): GameState {
    return getSession(this).state;
  }

  create(): void {
    this.ui = UiContext.of(this);
    this.toasts = new Toasts(this);
    this.card = new InfoCard(this);
    if (__DEV__ && new URLSearchParams(window.location.search).has('layout')) {
      this.debug = this.add.graphics().setDepth(1000);
      this.info = this.add.text(0, 0, '', { fontFamily: 'monospace', fontSize: '18px', color: css('parch-100'), backgroundColor: css('ink-900') }).setDepth(1001);
      this.input.on('pointerdown', (p: { worldX: number; worldY: number }) => {
        this.debug?.lineStyle(4, color('zhiva-500')).strokeCircle(p.worldX, p.worldY, 24);
      });
    }
    onLayout(this, (l) => this.build(l));
    this.events.on('update', this.tick, this);
    // UI запускается после World (PreloadScene.create), так что к этому моменту готовы обе сцены.
    this.game.events.emit(EVT.scenesReady);
  }

  // --- Сборка экрана ---

  private keep<T extends GameObjects.GameObject>(o: T): T {
    this.built.push(o);
    return o;
  }

  private txt(x: number, y: number, s: string, o: Parameters<UiContext['text']>[3]): GameObjects.Text {
    const tx = this.ui.text(x, y, s, o);
    this.texts.push(tx);
    return tx;
  }

  private build(l: Layout): void {
    this.layout = l;
    const listPos = this.list?.model.pos ?? 0;
    for (const o of this.built) o.destroy();
    this.built = [];
    this.texts = [];
    this.counters = [];
    this.modes = null;
    this.list = null;
    this.panel = null;
    this.buildTopBar(l.topBar);
    this.buildPanel(l.panel, listPos);
    this.tabs = this.keep(
      new TabBar(
        this,
        TABS.map((x) => ({ id: x.id, icon: x.icon, label: t(`ui.tab.${x.id}`) })),
        this.tab,
        {
          onSelect: (id, again) => this.selectTab(id, again),
          onHold: (id, on, anchor) => {
            if (on) this.card.showFor(anchor, t(`ui.tab.${id}`), '');
            else this.card.hide();
          },
        },
      ).layoutIn(l.tabs, { x: 0, w: l.width }),
    );
    this.applyTab();
    this.drawDebug(l);
    sharpenTexts(this.info ? [...this.texts, this.info] : this.texts, l);
  }

  /** Верхняя плашка: пергамент с резными концами, четыре ресурса и «+». */
  private buildTopBar(r: Rect): void {
    const art = isArt('ui-plate');
    const [a, b, c, d] = art ? [108, 108, 40, 40] : SLICE.card;
    const bg = this.keep(this.add.nineslice(r.x, r.y, art ? 'ui-plate' : TEX.card, undefined, r.w * TEX_SCALE, r.h * TEX_SCALE, a, b, c, d));
    bg.setOrigin(0, 0).setScale(1 / TEX_SCALE);
    // Резные концы плашки — по ~54 единицы с каждой стороны; счётчики — между ними.
    const inset = art ? 52 : 16;
    const plusW = Math.min(TOUCH_MIN * 0.62, r.h - 16);
    const x0 = r.x + inset;
    const room = r.w - inset * 2 - plusW - 6;
    const cy = r.y + r.h / 2;
    let sx = x0;
    TOP_RES.forEach((x, i) => {
      const slot = (room * x.weight) / TOP_WEIGHT;
      const counter = this.keep(new Counter(this, sx + 4, cy, { icon: x.icon, size: TYPE.number * 0.85, initial: getRes(this.state, x.res) }));
      counter.setMaxWidth(slot - 10);
      this.counters.push({ res: x.res, c: counter });
      if (i > 0) {
        // Тонкий разделитель между счётчиками, как прорезь на плашке.
        const sep = this.keep(this.add.rectangle(sx - 3, cy, 2, r.h * 0.42, color('bark-500'), 0.45));
        sep.setOrigin(0.5);
      }
      sx += slot;
    });
    const plus = this.keep(
      new Button(this, r.x + r.w - inset - plusW / 2 + 6, cy, {
        w: plusW,
        h: plusW,
        label: '',
        icon: 'plus',
        variant: 'buy',
        // Круглая иконка без плашки: плашка на такой высоте сминалась в зелёный ромб.
        bare: true,
        touchMin: TOUCH_MIN,
        onTap: () => this.toasts.push({ text: t('ui.soon'), key: 'soon' }),
      }),
    );
    void plus;
  }

  /** Панель покупок: переключатель ×1/×10/МАКС и прокручиваемый список. */
  private buildPanel(r: Rect, listPos: number): void {
    const panel = this.keep(new Panel(this, r.x, r.y, r.w, r.h));
    this.panel = panel;
    const pad = isArt(TEX.panel) ? 30 : 22;
    // Переключатель количества — три плашки в ряд по центру сверху, как на макетах.
    const inner = r.w - pad * 2;
    const segTotal = Math.min(420, inner);
    const segH = 52;
    const segY = r.y + pad + segH / 2 + 2;
    const modes = this.keep(
      new Segmented<BuyMode>(this, r.x + r.w / 2, segY, segTotal, segH, MODES.map((m) => ({ value: m.mode, label: t(m.key) })), this.mode, (m) => this.setMode(m)),
    );
    this.modes = modes;
    // Доход в секунду — справа от переключателя, если там есть место (на телефоне).
    const rateRoom = (inner - segTotal) / 2 - 8;
    const rate = this.txt(r.x + r.w - pad - 4, segY, '', { size: TYPE.caption, color: 'ink-700', weight: '700', originX: 1 });
    this.rateText = rate;
    this.rateRoom = rateRoom;
    this.keep(rate);
    if (rateRoom < 72) rate.setVisible(false);

    const top = segY + segH / 2 + 12 - r.y;
    const list = this.keep(new ScrollList(this, r.x + pad, r.y + top, { w: r.w - pad * 2, h: r.h - top - pad + 6, gap: 8, padTop: 2, padBottom: 6 }));
    this.list = list;
    this.fillList();
    list.model.scrollTo(listPos, false);
  }

  private visibleItems(): Item[] {
    const s = this.state;
    const out: Item[] = [];
    for (const g of CONTENT.generators) if (isUnlocked(s, g)) out.push({ kind: 'gen', def: g });
    for (const u of CONTENT.upgrades) if (isUnlocked(s, u) && getLevel(s, u.id) < u.maxLevel) out.push({ kind: 'upg', def: u });
    return out;
  }

  private fillList(): void {
    const list = this.list;
    if (!list) return;
    list.clearRows();
    this.rows = [];
    const items = this.visibleItems();
    this.itemsKey = items.map((x) => x.def.id).join(',');
    const rowH = list.listWidth < ROW_COMPACT_W ? ROW_H_COMPACT : ROW_H_WIDE;
    for (const it of items) list.addRow(this.makeRow(it, list.listWidth, rowH, list), rowH);
    this.refreshRows();
  }

  /**
   * Карточка покупки. Две раскладки, обе по макетам:
   * - узкая (ПК, панель слева): медальон, под ним «ур. N»; справа название, полоса до вехи
   *   с «3/10» и зелёная кнопка цены во всю ширину колонки;
   * - широкая (телефон, панель во всю ширину): медальон, название и «ур. N» над полосой,
   *   кнопка цены справа.
   * Каждая надпись ужимается под своё место, ничто ни на что не налезает.
   */
  private makeRow(item: Item, w: number, h: number, list: ScrollList): GameObjects.Container {
    const row = new GameObjects.Container(this, 0, 0);
    const [a, b, c, d] = SLICE.card;
    const cw = w - 8;
    const bg = new GameObjects.NineSlice(this, 0, 0, TEX.card, undefined, cw * TEX_SCALE, h * TEX_SCALE, a, b, c, d).setOrigin(0, 0).setScale(1 / TEX_SCALE);
    const compact = w < ROW_COMPACT_W;
    const medalD = compact ? 84 : h - 10;
    const medalX = 10 + medalD / 2;
    const medalY = compact ? 12 + medalD / 2 : h / 2;
    const mk = medalKey(item);
    const parts: GameObjects.GameObject[] = [bg];
    if (this.textures.exists(mk) && isArt(mk)) {
      parts.push(new GameObjects.Image(this, medalX, medalY, mk).setDisplaySize(medalD, medalD));
    } else {
      parts.push(new GameObjects.Image(this, medalX, medalY, TEX.medal).setDisplaySize(medalD * 0.9, medalD * 0.9));
      parts.push(new GameObjects.Image(this, medalX, medalY, iconTex(item.kind === 'gen' ? 'zhiva' : 'upgrades')).setDisplaySize(medalD * 0.5, medalD * 0.5));
    }
    const textX = medalX + medalD / 2 + (compact ? 10 : 12);
    const right = cw - 12;
    const btnW = compact ? right - textX : Math.min(190, Math.max(140, w * 0.28));
    const btnH = compact ? ROW_BTN_H : h - 24;
    // Правый край колонки текста: в узкой — край карточки, в широкой — до кнопки цены.
    const colR = compact ? right : right - btnW - 16;
    const colW = colR - textX;
    // Узкая: три этажа — название, полоса (с «3/10» внутри), кнопка цены; между ними зазор.
    const nameY = compact ? 24 : h * 0.31;
    const barH = compact ? 26 : 28;
    const barTop = compact ? 48 : h * 0.69 - barH / 2;
    const lineY = compact ? barTop + barH / 2 : h * 0.69;
    const name = this.txt(textX, nameY, t(textKey(item.kind, item.def.id)), { size: TYPE.body, color: 'ink-900', weight: '700', originX: 0 });
    // «ур. N»: в узкой — под медальоном, в широкой — справа от названия.
    const lvl = compact
      ? this.txt(medalX, medalY + medalD / 2 + 16, '', { size: TYPE.caption * 0.9, color: 'ink-700', weight: '700', originX: 0.5 })
      : this.txt(colR, nameY, '', { size: TYPE.caption, color: 'ink-700', weight: '700', originX: 1 });
    const fit = (): void => {
      if (compact) {
        fitWidth(lvl, medalD + 14);
        fitWidth(name, colW);
      } else {
        fitWidth(lvl, colW * 0.4);
        fitWidth(name, colW - (lvl.text ? lvl.displayWidth + 12 : 0));
      }
    };
    parts.push(name, lvl);
    let bar: ProgressBar | null = null;
    if (item.kind === 'gen') {
      // Полоса до следующей отметки (10, 25, 50…) во всю колонку, «3/10» — на самой полосе:
      // рядом с полосой подпись в узкой карточке налезала на кнопку цены.
      bar = new ProgressBar(this, textX, barTop, colW, barH, true);
      parts.push(bar);
    } else {
      const desc = t(textKey('upg', item.def.id, 'desc'), { v: effectText(item.def.effects[0]) });
      const dt = this.txt(textX, lineY, desc, { size: TYPE.caption, color: 'ink-700', weight: '600', originX: 0 });
      fitWidth(dt, colW);
      parts.push(dt);
    }
    const btnX = compact ? textX + btnW / 2 : right - btnW / 2;
    const btnY = compact ? h - ROW_PAD - btnH / 2 : h / 2;
    const btn = new Button(this, btnX, btnY, {
      w: btnW,
      h: btnH,
      label: '',
      price: '0',
      icon: 'zhiva',
      gate: list.gate,
      touchMin: TOUCH_MIN,
      onTap: () => this.buy(item),
      onDenied: () => this.toasts.push({ text: t('ui.nomoney', { res: t(`res.${item.def.price.res}.name`) }), kind: 'warn', key: 'nomoney' }),
      onHold: (on) => {
        if (!on) return this.card.hide();
        const bb = btn.getBounds();
        const title = t(textKey(item.kind, item.def.id));
        const body = t(textKey(item.kind, item.def.id, 'desc'), { v: item.kind === 'upg' ? effectText(item.def.effects[0]) : '' });
        this.card.showFor({ x: bb.x, y: bb.y, w: bb.width, h: bb.height }, title, body);
      },
    });
    parts.push(btn);
    row.add(parts);
    this.rows.push({ item, btn, bar, lvl, fit });
    return row;
  }

  // --- Данные → экран ---

  private tick(time: number): void {
    const s = this.state;
    for (const { res, c } of this.counters) c.set(getRes(s, res));
    if (time >= this.nextCheck) {
      this.nextCheck = time + 250;
      const key = this.visibleItems()
        .map((x) => x.def.id)
        .join(',');
      if (key !== this.itemsKey) this.fillList();
      else this.refreshRows();
      if (this.rateText?.visible) {
        const rates = resourceRates(s, collectMods(s, s.lastTickAt));
        this.rateText.setText(t('ui.rate', { v: fmt(rates.zhiva) }));
        fitWidth(this.rateText, this.rateRoom);
      }
    }
    if (this.layout) sharpenTexts(this.texts, this.layout);
  }

  private refreshRows(): void {
    const s = this.state;
    for (const r of this.rows) {
      const def = r.item.def;
      const owned = getLevel(s, def.id);
      const max = r.item.kind === 'upg' ? r.item.def.maxLevel : Infinity;
      let q = quote(s, def.price, owned, this.mode, max);
      // «МАКС» без денег на одну штуку: показываем цену одной, кнопка приглушена.
      if (q.count <= 0) q = quote(s, def.price, owned, 1, max);
      r.btn.setPrice(fmt(q.cost));
      r.btn.setAffordable(q.affordable);
      if (r.item.kind === 'gen') {
        const next = nextMilestone(owned);
        // Последняя пройденная веха. Не toReversed(): код игры — ES2020.
        const prev = MILESTONES.reduce((acc, m) => (m <= owned ? m : acc), 0);
        r.lvl.setText(this.mode === 1 || q.count <= 1 ? t('ui.level', { n: owned }) : `${t('ui.level', { n: owned })} +${q.count}`);
        r.bar?.setValue(next ? (owned - prev) / (next - prev) : 1);
        r.bar?.setLabel(next ? `${owned}/${next}` : `${owned}`);
        void generatorRate;
      } else {
        r.lvl.setText('');
      }
      r.fit();
    }
  }

  private buy(item: Item): void {
    const s = this.state;
    const r = item.kind === 'gen' ? buyGenerator(s, item.def.id, this.mode) : buyUpgrade(s, item.def.id, this.mode === 'max' ? 1 : 1);
    if (r.ok) getSound(this)?.play('buy');
    else if (r.why === 'money') getSound(this)?.play('deny');
    if (!r.ok && r.why === 'money') this.toasts.push({ text: t('ui.nomoney', { res: t(`res.${item.def.price.res}.name`) }), kind: 'warn', key: 'nomoney' });
    this.nextCheck = 0;
  }

  private setMode(m: BuyMode): void {
    this.mode = m;
    this.modes?.select(m);
    this.refreshRows();
  }

  private selectTab(id: string, again: boolean): void {
    if (id === 'upgrades' || id === 'tree') {
      this.tab = id;
      if (again && id === 'upgrades') this.list?.scrollToTop();
      this.applyTab();
      return;
    }
    // Разделы ещё не сделаны: остаёмся где были.
    this.toasts.push({ text: t('ui.soon'), key: 'soon' });
    this.tabs?.select(this.tab, false);
  }

  /** «Древо» прячет панель — видно всё дерево; «Улучшения» показывает её. */
  private applyTab(): void {
    const show = this.tab !== 'tree';
    for (const o of this.built) {
      if (o === this.tabs) continue;
      const isPanelPart = this.panel && (o === this.panel || o === this.list || o === this.rateText || o === this.modes);
      if (isPanelPart) (o as unknown as { setVisible: (v: boolean) => void }).setVisible(show);
    }
    this.game.events.emit('ui-panel', show);
  }

  private drawDebug(l: Layout): void {
    if (!this.debug || !this.info) return;
    const d = this.debug.clear();
    d.lineStyle(4, color('verm-300')).strokeRect(l.safeRect.x + 2, l.safeRect.y + 2, l.safeRect.w - 4, l.safeRect.h - 4);
    d.lineStyle(3, color('zhiva-500')).strokeRect(l.world.x, l.world.y, l.world.w, l.world.h);
    d.fillStyle(color('verm-500'));
    for (const [x, y] of [
      [0, 0],
      [l.width - 24, 0],
      [0, l.height - 24],
      [l.width - 24, l.height - 24],
    ] as const) {
      d.fillRect(x, y, 24, 24);
    }
    this.info
      .setText(
        `${l.cssWidth}×${l.cssHeight} css @${l.dpr} → ${l.pxWidth}×${l.pxHeight} px\n` +
          `${l.orientation} ${Math.round(l.width)}×${Math.round(l.height)} u · unit ${l.unit.toFixed(3)}`,
      )
      .setPosition(l.world.x + 8, l.world.y + 8);
  }
}
