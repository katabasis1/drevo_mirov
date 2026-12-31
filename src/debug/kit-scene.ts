/**
 * Витрина набора интерфейса (S3.1), только в разработке: `?kit=1` или кнопка «Витрина»
 * в отладочной панели (`drevoDebug.kit()`).
 *
 * Показывает все компоненты в настоящей раскладке экрана: верхняя плашка со счётчиками,
 * панель со списком улучшений (прокрутка, покупка, «не хватает», долгое нажатие), кнопки
 * всех видов, полоса прогресса, значки, вкладки, окна (в том числе окно поверх окна)
 * и всплывающие сообщения. Для автоматической проверки (tools/shots/kit-check.ts) состояние
 * доступно в `window.drevoKit`.
 *
 * Тексты витрины — не игровые, поэтому без i18n (правило AGENTS.md для src/debug);
 * названия вкладок берутся из таблиц, чтобы видеть длину английских строк.
 */
import { type Game, GameObjects, Scene } from 'phaser';
import { formatNum } from '../core/format.ts';
import { t } from '../i18n/index.ts';
import type { Layout, Rect } from '../ui/layout.ts';
import { Button } from '../ui/kit/Button.ts';
import { UiContext } from '../ui/kit/context.ts';
import { Dialog } from '../ui/kit/Dialog.ts';
import { ScrollList } from '../ui/kit/ScrollList.ts';
import { TabBar, type TabSpec } from '../ui/kit/TabBar.ts';
import { SLICE, TEX, TEX_SCALE, iconTex, type IconName } from '../ui/kit/textures.ts';
import { Toasts } from '../ui/kit/Toasts.ts';
import { Badge, Counter, InfoCard, Panel, ProgressBar } from '../ui/kit/widgets.ts';
import { css } from '../ui/palette.ts';
import { onLayout } from '../ui/screen.ts';
import { TOUCH_MIN, TYPE } from '../ui/theme.ts';
import { SCENE } from '../scenes/keys.ts';

export const KIT_SCENE = 'Kit';

/** Витрина запрошена адресом `?kit=1`. */
export function kitRequested(search: string = location.search): boolean {
  return new URLSearchParams(search).get('kit') === '1';
}

/** Открыть или закрыть витрину. Возвращает, открыта ли она теперь. */
export function toggleKit(game: Game, want?: boolean): boolean {
  const open = game.scene.getScene(KIT_SCENE) !== null;
  const next = want ?? !open;
  if (next && !open) {
    game.scene.sleep(SCENE.ui);
    game.scene.add(KIT_SCENE, KitScene, true);
  } else if (!next && open) {
    game.scene.remove(KIT_SCENE);
    game.scene.wake(SCENE.ui);
  }
  return next;
}

interface Upgrade {
  name: string;
  icon: IconName;
  level: number;
  price: number;
}

const NAMES = ['Росток', 'Корни', 'Ручей', 'Светлячки', 'Птичий хор', 'Ветер с моря', 'Сказитель', 'Хоровод', 'Берёзовая роща', 'Ключ-вода', 'Жар-цвет', 'Гусли-самогуды'];
const ICON_CYCLE: readonly IconName[] = ['zhiva', 'skazy', 'dary', 'tree', 'roots', 'upgrades'];
const TABS: readonly (Omit<TabSpec, 'label'> & { key: string })[] = [
  { id: 'tree', icon: 'tree', key: 'ui.tab.tree' },
  { id: 'tasks', icon: 'tasks', key: 'ui.tab.tasks' },
  { id: 'upgrades', icon: 'upgrades', key: 'ui.tab.upgrades' },
  { id: 'roots', icon: 'roots', key: 'ui.tab.roots' },
  { id: 'settings', icon: 'settings', key: 'ui.tab.settings' },
];

/** Что видит проверка kit-check. */
export interface KitProbe {
  ready: boolean;
  zhiva: number;
  bought: number;
  denied: number;
  tab: string;
  stackTop: string | null;
  stackSize: number;
  focused: string | null;
  list: { pos: number; max: number; rows: number; phase: string };
  toasts: number;
  /** Открыты ли окна: [первое, второе поверх]. */
  dialogs: [boolean, boolean];
  /** Видна ли карточка по долгому нажатию. */
  card: boolean;
  dialog: Dialog | null;
  scene: Scene | null;
  /**
   * Центр элемента в CSS-пикселях страницы (для касаний через DevTools) или null, если его нет
   * или он вне видимой части. Имена: `buy:<i>`, `tab:<id>`, `ctl:<надпись>`, `plus`, `list`,
   * `dialog:take2`, `dialog:more`, `dialog:close`, `dialog2:ok`.
   */
  at: (name: string) => { x: number; y: number } | null;
  /** Все известные имена для `at()`. */
  names: () => string[];
}

type Box = { x: number; y: number; w: number; h: number };

/** Строка списка улучшений. */
interface Row {
  b: Button;
  u: Upgrade;
  bar: ProgressBar;
  lvl: GameObjects.Text;
  fitName: () => void;
}

export class KitScene extends Scene {
  private ui!: UiContext;
  private built: GameObjects.GameObject[] = [];
  private toasts!: Toasts;
  private card!: InfoCard;
  private dialog!: Dialog;
  private dialog2!: Dialog;
  private list: ScrollList | null = null;
  private tabs: TabBar | null = null;
  private zhiva = 2500;
  private zhivaCounter: Counter | null = null;
  private buyButtons: Row[] = [];
  private upgrades: Upgrade[] = [];
  private tab = 'upgrades';
  private probe: KitProbe = {
    ready: false,
    zhiva: 0,
    bought: 0,
    denied: 0,
    tab: '',
    stackTop: null,
    stackSize: 0,
    focused: null,
    list: { pos: 0, max: 0, rows: 0, phase: 'idle' },
    toasts: 0,
    dialogs: [false, false],
    card: false,
    dialog: null,
    scene: null,
    at: (name) => this.at(name),
    names: () => [...this.targets.keys()],
  };
  /** Где искать элементы для `at()`: прямоугольник в логических единицах сцены. */
  private targets = new Map<string, () => Box | null>();

  constructor() {
    super(KIT_SCENE);
  }

  create(): void {
    this.ui = UiContext.of(this);
    this.cameras.main.setBackgroundColor(css('teal-900'));
    this.upgrades = Array.from({ length: 24 }, (_, i) => ({
      name: `${NAMES[i % NAMES.length]}${i >= NAMES.length ? ' II' : ''}`,
      icon: ICON_CYCLE[i % ICON_CYCLE.length]!,
      level: i % 4,
      price: Math.round(100 * 1.6 ** i),
    }));
    this.toasts = new Toasts(this);
    this.card = new InfoCard(this);
    this.dialog = this.makeDialog();
    this.dialog2 = this.makeDialog2();
    onLayout(this, (l) => this.build(l));
    this.events.on('update', this.tick, this);
    const w = window as unknown as { drevoKit?: KitProbe };
    w.drevoKit = this.probe;
    this.probe.dialog = this.dialog;
    this.probe.scene = this;
    this.probe.ready = true;
    // scene.remove() шлёт только 'destroy', остановка — 'shutdown': убираем консоль в обоих случаях.
    const drop = (): void => {
      if (w.drevoKit === this.probe) delete w.drevoKit;
    };
    this.events.once('shutdown', drop);
    this.events.once('destroy', drop);
  }

  private tick(): void {
    const p = this.probe;
    p.zhiva = this.zhiva;
    p.tab = this.tab;
    p.stackTop = this.ui.stack.top;
    p.stackSize = this.ui.stack.size;
    p.focused = this.ui.focused;
    p.toasts = this.toasts.shown;
    p.dialogs = [this.dialog.isOpen, this.dialog2.isOpen];
    p.card = this.card.visible;
    if (this.list) p.list = { pos: this.list.model.pos, max: this.list.model.max, rows: this.list.rowCount, phase: this.list.model.phase };
  }

  // --- Поиск элементов для проверки ---

  private target(name: string, o: GameObjects.Container | (() => Box | null)): void {
    this.targets.set(name, typeof o === 'function' ? o : () => boundsOf(o));
  }

  private at(name: string): { x: number; y: number } | null {
    const r = this.targets.get(name)?.();
    if (!r) return null;
    let cx = r.x + r.w / 2;
    let cy = r.y + r.h / 2;
    // Строка списка может быть прокручена за край: считаем только видимую часть.
    if (name.startsWith('buy:') && this.list) {
      const v = this.listBox();
      if (!v || cy < v.y || cy > v.y + v.h) return null;
    }
    const cam = this.cameras.main;
    const canvas = this.game.canvas;
    const b = canvas.getBoundingClientRect();
    cx = (cx - cam.scrollX) * cam.zoom + cam.x;
    cy = (cy - cam.scrollY) * cam.zoom + cam.y;
    return { x: b.left + (cx * b.width) / canvas.width, y: b.top + (cy * b.height) / canvas.height };
  }

  private listBox(): Box | null {
    const l = this.list;
    if (!l) return null;
    const m = l.getWorldTransformMatrix();
    return { x: m.tx, y: m.ty, w: l.listWidth, h: l.listHeight };
  }

  // --- Экран ---

  private keep<T extends GameObjects.GameObject>(o: T): T {
    this.built.push(o);
    return o;
  }

  private build(l: Layout): void {
    const listPos = this.list?.model.pos ?? 0;
    for (const o of this.built) o.destroy();
    this.built = [];
    this.buyButtons = [];
    this.list = null;
    for (const k of this.targets.keys()) if (!k.startsWith('dialog')) this.targets.delete(k);
    this.target('list', () => this.listBox());
    this.buildTopBar(l.topBar);
    this.buildPanel(l.panel, listPos);
    this.buildControls(l.sidePanel ?? l.world, l.sidePanel === null);
    this.tabs = this.keep(
      new TabBar(
        this,
        TABS.map((x) => ({ id: x.id, icon: x.icon, label: t(x.key) })),
        this.tab,
        {
          onSelect: (id, again) => {
            this.tab = id;
            if (again && id === 'upgrades') this.list?.scrollToTop();
            else if (id === 'upgrades') this.list?.animateIn();
            this.toasts.push({ text: `Вкладка: ${TABS.find((x) => x.id === id) ? t(TABS.find((x) => x.id === id)!.key) : id}`, key: 'tab' });
          },
          onHold: (id, on, anchor) => {
            const spec = TABS.find((x) => x.id === id);
            if (on && spec) this.card.showFor(anchor, t(spec.key), 'Долгое нажатие показывает название вкладки.');
            else this.card.hide();
          },
        },
      ).layoutIn(l.tabs),
    );
    this.tabs.setBadge('tasks', true).setBadge('roots', 3);
    const bar = this.tabs;
    TABS.forEach((x, i) => this.target(`tab:${x.id}`, () => bar.hitRect(i)));
    this.refreshAffordable();
  }

  private buildTopBar(r: Rect): void {
    const [a, b, c, d] = SLICE.card;
    const bg = this.keep(new GameObjects.NineSlice(this, r.x, r.y, TEX.card, undefined, r.w * TEX_SCALE, r.h * TEX_SCALE, a, b, c, d));
    bg.setOrigin(0, 0).setScale(1 / TEX_SCALE);
    this.add.existing(bg);
    const slot = (r.w - TOUCH_MIN) / 3;
    const cy = r.y + r.h / 2;
    const room = slot - 12;
    this.zhivaCounter = this.keep(new Counter(this, r.x + 16, cy, { icon: 'zhiva', initial: this.zhiva })).setMaxWidth(room);
    this.keep(new Counter(this, r.x + 16 + slot, cy, { icon: 'skazy', initial: 1_234_567 })).setSuffix('/с').setMaxWidth(room);
    this.keep(new Counter(this, r.x + 16 + slot * 2, cy, { icon: 'dary', initial: 42 })).setMaxWidth(room);
    const plus = this.keep(
      new Button(this, r.x + r.w - TOUCH_MIN / 2 - 4, cy, {
        w: TOUCH_MIN,
        h: Math.min(TOUCH_MIN, r.h - 4),
        label: '',
        icon: 'plus',
        variant: 'buy',
        onTap: () => this.addZhiva(1000),
      }),
    );
    this.target('plus', plus);
  }

  private buildPanel(r: Rect, listPos: number): void {
    const panel = this.keep(new Panel(this, r.x, r.y, r.w, r.h, t('ui.panel.upgrades')));
    const top = panel.contentTop;
    const pad = 22;
    const list = this.keep(new ScrollList(this, r.x + pad, r.y + top, { w: r.w - pad * 2, h: r.h - top - pad, gap: 10, padTop: 4, padBottom: 8 }));
    this.list = list;
    // В узкой панели (альбомная раскладка) кнопка уходит во вторую строку: строка выше.
    const rowH = list.listWidth < 360 ? 64 + TOUCH_MIN + 12 : 96;
    this.upgrades.forEach((u) => list.addRow(this.makeRow(u, list.listWidth, rowH, list), rowH));
    list.model.scrollTo(listPos, false);
  }

  private makeRow(u: Upgrade, w: number, h: number, list: ScrollList): GameObjects.Container {
    const row = new GameObjects.Container(this, 0, 0);
    const [a, b, c, d] = SLICE.card;
    const bg = new GameObjects.NineSlice(this, 0, 0, TEX.card, undefined, (w - 14) * TEX_SCALE, h * TEX_SCALE, a, b, c, d).setOrigin(0, 0).setScale(1 / TEX_SCALE);
    // Узкая боковая панель альбомной раскладки (от 256 единиц): название с уровнем — первой
    // строкой во всю ширину, полоса и кнопка — второй. В широкой — кнопка справа на всю высоту.
    const compact = w < 360;
    const medalD = compact ? 56 : 76;
    const medalX = compact ? 36 : 48;
    const medalY = compact ? 34 : h / 2;
    const medal = new GameObjects.Image(this, medalX, medalY, TEX.medal).setDisplaySize(medalD, medalD);
    const icon = new GameObjects.Image(this, medalX, medalY, iconTex(u.icon)).setDisplaySize(medalD * 0.55, medalD * 0.55);
    const textX = compact ? 72 : 98;
    const right = w - 14 - 12;
    const btnW = compact ? Math.min(120, Math.max(96, w * 0.4)) : Math.min(170, Math.max(120, w * 0.3));
    const btnH = compact ? TOUCH_MIN : h - 20;
    // Во второй строке узкой раскладки полоса начинается от края карточки, под медальоном.
    const barX = compact ? 20 : textX;
    const barW = Math.max(40, right - btnW - 16 - barX);
    const nameW = compact ? right - textX : right - btnW - 16 - textX;
    const name = this.ui.text(textX, compact ? 34 : 26, u.name, { size: TYPE.body, color: 'ink-900', weight: '900', originX: 0 });
    const lvl = this.ui.text(textX + nameW, compact ? 34 : 26, '', { size: TYPE.caption, color: 'ink-700', weight: '800', originX: 1 });
    const fitName = (): void => {
      // Уровень меняется при покупке: название ужимается так, чтобы с ним не сталкиваться.
      const room = nameW - lvl.width - 8;
      name.setScale(name.width > room ? Math.max(0.55, room / name.width) : 1);
    };
    const bar = new ProgressBar(this, barX, compact ? h - 12 - btnH / 2 - 13 : 52, barW, 26);
    const btn = new Button(this, right - btnW / 2, compact ? h - 12 - btnH / 2 : h / 2, {
      w: btnW,
      h: btnH,
      label: '',
      price: price(u.price),
      icon: 'zhiva',
      gate: list.gate,
      onTap: () => this.buy(u),
      onDenied: () => {
        this.probe.denied++;
        this.toasts.push({ text: 'Не хватает Живы', kind: 'warn' });
      },
      onHold: (on) => {
        if (on) {
          const bb = btn.getBounds();
          this.card.showFor({ x: bb.x, y: bb.y, w: bb.width, h: bb.height }, u.name, `Уровень ${u.level}. Следующий даст +${u.level + 1} Живы в секунду. Цена: ${fmt(u.price)} Живы.`);
        } else this.card.hide();
      },
    });
    row.add([bg, medal, icon, name, lvl, bar, btn]);
    this.target(`buy:${this.buyButtons.length}`, btn);
    this.buyButtons.push({ b: btn, u, bar, lvl, fitName });
    this.syncRow(this.buyButtons[this.buyButtons.length - 1]!, false);
    return row;
  }

  private buildControls(r: Rect, compact: boolean): void {
    const pad = 16;
    const x0 = r.x + pad;
    const w = r.w - pad * 2;
    const cols = w >= 600 ? 3 : 2;
    const bw = (w - (cols - 1) * 12) / cols;
    const bh = TOUCH_MIN;
    let y = r.y + pad + (compact ? 8 : 0);
    const items: { label: string; variant: 'buy' | 'primary' | 'secondary' | 'disabled'; tap: () => void; enabled?: boolean }[] = [
      { label: 'Окно', variant: 'primary', tap: () => this.dialog.open() },
      { label: 'Сообщение', variant: 'secondary', tap: () => this.toasts.push({ text: 'Игра сохранена', kind: 'good' }) },
      { label: '+1000 Живы', variant: 'buy', tap: () => this.addZhiva(1000) },
      { label: 'Длинная надпись на кнопке', variant: 'secondary', tap: () => this.toasts.push({ text: 'Длинная надпись ужимается, а не вылезает за плашку — проверка для английского и немецкого', key: 'long' }) },
      { label: 'Нельзя', variant: 'disabled', tap: () => {}, enabled: false },
      { label: 'Выйти', variant: 'secondary', tap: () => toggleKit(this.game, false) },
    ];
    items.forEach((it, i) => {
      const cx = x0 + (i % cols) * (bw + 12) + bw / 2;
      const cy = y + Math.floor(i / cols) * (bh + 12) + bh / 2;
      const b = this.keep(new Button(this, cx, cy, { w: bw, h: bh, label: it.label, variant: it.variant, onTap: it.tap }));
      if (it.enabled === false) b.setEnabled(false);
      this.target(`ctl:${it.label}`, b);
    });
    y += Math.ceil(items.length / cols) * (bh + 12) + 8;
    const bar = this.keep(new ProgressBar(this, x0, y, w, 32, true));
    let v = 0.15;
    bar.setValue(v, false).setLabel('Ярус 3 → 4');
    const badge = this.keep(new Badge(this, x0 + w - 4, y - 6, 40));
    this.keep(
      this.time.addEvent({
        delay: 900,
        loop: true,
        callback: () => {
          v = v >= 1 ? 0 : Math.min(1, v + 0.17);
          bar.setValue(v);
          badge.show(v >= 1 ? true : null);
        },
      }) as unknown as GameObjects.GameObject,
    );
  }

  // --- Действия ---

  private buy(u: Upgrade): void {
    if (this.zhiva < u.price) return;
    this.zhiva -= u.price;
    u.level++;
    u.price = Math.round(u.price * 1.15);
    this.probe.bought++;
    this.zhivaCounter?.set(this.zhiva);
    this.refreshAffordable();
    this.toasts.push({ text: `Куплено: ${u.name}`, kind: 'good', key: 'bought' });
  }

  private addZhiva(n: number): void {
    this.zhiva += n;
    this.zhivaCounter?.set(this.zhiva);
    this.refreshAffordable();
  }

  private refreshAffordable(): void {
    for (const r of this.buyButtons) this.syncRow(r, true);
  }

  private syncRow(r: Row, animate: boolean): void {
    r.b.setAffordable(this.zhiva >= r.u.price).setPrice(price(r.u.price));
    r.lvl.setText(`ур. ${r.u.level}`);
    r.fitName();
    r.bar.setValue((r.u.level % 10) / 10, animate);
  }

  // --- Окна ---

  private makeDialog(): Dialog {
    const d = new Dialog(this, { title: 'Пока вас не было', w: 600, h: 520 });
    const text = this.ui.text(0, 0, 'Древо росло 8 ч 12 мин и собрало 12,4 тыс. Живы. Посмотрите рекламу, чтобы забрать вдвое больше.', {
      size: TYPE.body,
      color: 'ink-900',
      weight: '700',
      originX: 0,
      originY: 0,
      wrap: 400,
    });
    const take2 = new Button(this, 0, 0, {
      w: 300,
      h: TOUCH_MIN,
      label: 'Забрать ×2',
      variant: 'primary',
      layer: d.layer,
      onTap: () => {
        d.close();
        this.addZhiva(24_800);
        this.toasts.push({ text: '+24,8 тыс. Живы', kind: 'good' });
      },
    });
    const more = new Button(this, 0, 0, { w: 300, h: TOUCH_MIN, label: 'Окно поверх', variant: 'secondary', layer: d.layer, onTap: () => this.dialog2.open() });
    d.content.add([text, take2, more]);
    this.target('dialog:take2', take2);
    this.target('dialog:more', more);
    const close = d.closeButton;
    if (close) this.target('dialog:close', close);
    d.focusFirst = take2;
    const place = (w: number, h: number): void => {
      text.setWordWrapWidth(w, true);
      const bw = Math.min(360, w);
      take2.setButtonSize(bw, TOUCH_MIN).setPosition(w / 2, h - TOUCH_MIN * 1.5 - 24);
      more.setButtonSize(bw, TOUCH_MIN).setPosition(w / 2, h - TOUCH_MIN / 2 - 8);
    };
    d.on('relayout', place);
    place(d.bodyWidth, d.bodyHeight);
    return d;
  }

  private makeDialog2(): Dialog {
    const d = new Dialog(this, { title: 'Окно поверх окна', w: 520, h: 360 });
    const text = this.ui.text(0, 0, 'Esc или «назад» закрывает только это окно, фокус вернётся в окно под ним.', {
      size: TYPE.body,
      color: 'ink-900',
      weight: '700',
      originX: 0,
      originY: 0,
      wrap: 400,
    });
    const ok = new Button(this, 0, 0, { w: 260, h: TOUCH_MIN, label: 'Понятно', variant: 'primary', layer: d.layer, onTap: () => d.close() });
    d.content.add([text, ok]);
    this.target('dialog2:ok', ok);
    d.focusFirst = ok;
    const place = (w: number, h: number): void => {
      text.setWordWrapWidth(w, true);
      ok.setPosition(w / 2, h - TOUCH_MIN / 2 - 8);
    };
    d.on('relayout', place);
    place(d.bodyWidth, d.bodyHeight);
    return d;
  }
}

function boundsOf(o: GameObjects.Container): Box | null {
  if (!o.active) return null;
  const b = o.getBounds();
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

/** Цена на кнопке — коротко, как в игре: «4,95M» (core/format, запятая и усечение вниз). */
function price(n: number): string {
  return formatNum(n, { integer: true });
}

/** Цена в тексте карточки — словами: «4,95 млн». */
function fmt(n: number): string {
  return formatNum(n, { notation: 'words', integer: true });
}
