/**
 * Демо-сцена «сочности» (S3.2), только в разработке: `?juice=1` или кнопка «Сочность»
 * в отладочной панели (`drevoDebug.juice()`).
 *
 * Все приёмы `fx/juice.ts` на одном экране: касание Сердца (пружина, искры, число из пула,
 * вибрация, каждое десятое — «крит» с тряской и стоп-кадром), покупка, награда монетами
 * к счётчику, удар, «не хватает», рост яруса (замедление), очередь из 30 касаний (пул),
 * переключатели качества, тряски, вспышек и вибрации. Для автоматической проверки
 * (tools/shots/juice-check.ts) состояние доступно в `window.drevoJuice`.
 *
 * Тексты демо — не игровые, поэтому без i18n (правило AGENTS.md для src/debug).
 */
import { type Game, GameObjects, Scene } from 'phaser';
import { Num } from '../core/num.ts';
import { formatNum } from '../core/format.ts';
import { getLocale } from '../i18n/index.ts';
import { HITSTOP, Juice, SPRING, TRAUMA, juiceSettings, liveJuiceCount, setJuiceSettings } from '../fx/juice.ts';
import type { FxQuality, JuiceSettings } from '../fx/model/settings.ts';
import type { Layout, Rect } from '../ui/layout.ts';
import { Button } from '../ui/kit/Button.ts';
import { UiContext } from '../ui/kit/context.ts';
import { SLICE, TEX, TEX_SCALE, iconTex } from '../ui/kit/textures.ts';
import { Counter, Panel } from '../ui/kit/widgets.ts';
import { css } from '../ui/palette.ts';
import { onLayout } from '../ui/screen.ts';
import { TOUCH_MIN, TYPE } from '../ui/theme.ts';
import { SCENE } from '../scenes/keys.ts';
import { getSound } from '../scenes/session.ts';
import { toggleKit } from './kit-scene.ts';

export const JUICE_SCENE = 'JuiceDemo';

/** Демо запрошено адресом `?juice=1`. */
export function juiceRequested(search: string = location.search): boolean {
  return new URLSearchParams(search).get('juice') === '1';
}

/** Открыть или закрыть демо. Возвращает, открыто ли оно теперь. */
export function toggleJuice(game: Game, want?: boolean): boolean {
  const open = game.scene.getScene(JUICE_SCENE) !== null;
  const next = want ?? !open;
  if (next && !open) {
    toggleKit(game, false);
    game.scene.sleep(SCENE.ui);
    game.scene.add(JUICE_SCENE, JuiceScene, true);
  } else if (!next && open) {
    game.scene.remove(JUICE_SCENE);
    game.scene.wake(SCENE.ui);
  }
  return next;
}

/** Действия демо: имя кнопки (`ctl:<имя>` для `at()`) → что делает. */
export const JUICE_ACTIONS = ['tap', 'buy', 'reward', 'hit', 'deny', 'tier', 'burst30'] as const;
export type JuiceAction = (typeof JUICE_ACTIONS)[number];
const SETTINGS_CTL = ['quality', 'shake', 'flash', 'vibration', 'exit'] as const;

const LABEL: Record<JuiceAction | (typeof SETTINGS_CTL)[number], string> = {
  tap: 'Касание',
  buy: 'Покупка',
  reward: 'Награда',
  hit: 'Удар',
  deny: 'Не хватает',
  tier: 'Рост яруса',
  burst30: 'Очередь ×30',
  quality: 'Качество',
  shake: 'Тряска',
  flash: 'Вспышки',
  vibration: 'Вибрация',
  exit: 'Выйти',
};

const QUALITY_NAME: Record<FxQuality, string> = { high: 'высокое', medium: 'среднее', off: 'выкл.' };
const QUALITY_NEXT: Record<FxQuality, FxQuality> = { high: 'medium', medium: 'off', off: 'high' };
const onOff = (v: boolean): string => (v ? 'вкл.' : 'выкл.');

/** Сколько даёт награда и сколько стоит покупка в демо. */
export const REWARD = 1000;
export const PRICE = 600;
const TAP = 7;

type Box = { x: number; y: number; w: number; h: number };

/** Что видит проверка juice-check. */
export interface JuiceProbe {
  ready: boolean;
  /** Цель счётчика Живы (строкой: Num). */
  zhiva: string;
  taps: number;
  stats: Juice['stats'];
  active: Juice['active'];
  settings: JuiceSettings;
  /** Смещение камеры: после тряски должно вернуться ровно в 0. */
  cam: { x: number; y: number };
  /** Наименьший множитель времени мира с последнего `resetMin()` (стоп-кадр, замедление). */
  minWorldScale: number;
  /** Сейчас: множитель твинов сцены. */
  tweenScale: number;
  heart: { scale: number; y: number; baseY: number };
  /** Сколько в сцене текстов и картинок (пул не должен расти без предела). */
  objects: { texts: number; images: number };
  /** Прошло полётов, что закончились (onDone). */
  flightsDone: number;
  scene: Scene | null;
  juice: Juice | null;
  /** Выполнить действие без касания (для очереди и проверок). */
  act: (name: JuiceAction) => void;
  resetMin: () => void;
  /** Центр элемента в CSS-пикселях страницы: `heart`, `counter`, `ctl:<имя>`. */
  at: (name: string) => { x: number; y: number } | null;
  names: () => string[];
  /** Сколько слоёв эффектов живо во всей игре (после выхода из демо — 0). */
  liveCount: () => number;
}

export class JuiceScene extends Scene {
  private ui!: UiContext;
  private juice!: Juice;
  private built: GameObjects.GameObject[] = [];
  private heart: GameObjects.Container | null = null;
  private heartBaseY = 0;
  private counter: Counter | null = null;
  private statsText: GameObjects.Text | null = null;
  private hint: GameObjects.Text | null = null;
  private zhiva = Num.from(2500);
  private taps = 0;
  private flightsDone = 0;
  private minScale = 1;
  private ctl = new Map<string, Button>();
  private targets = new Map<string, () => Box | null>();
  private probe: JuiceProbe = {
    ready: false,
    zhiva: '0',
    taps: 0,
    stats: { floats: 0, coinsLaunched: 0, coinsArrived: 0, bursts: 0, flashes: 0, hitstops: 0, vibrations: 0, shakes: 0 },
    active: { floats: 0, flights: 0, springs: 0, shaking: false, stopped: false },
    settings: juiceSettings(),
    cam: { x: 0, y: 0 },
    minWorldScale: 1,
    tweenScale: 1,
    heart: { scale: 1, y: 0, baseY: 0 },
    objects: { texts: 0, images: 0 },
    flightsDone: 0,
    scene: null,
    juice: null,
    act: (name) => this.act(name),
    resetMin: () => {
      this.minScale = 1;
    },
    at: (name) => this.at(name),
    names: () => [...this.targets.keys()],
    liveCount: () => liveJuiceCount(),
  };

  constructor() {
    super(JUICE_SCENE);
  }

  create(): void {
    this.ui = UiContext.of(this);
    this.juice = Juice.of(this);
    this.cameras.main.setBackgroundColor(css('teal-900'));
    onLayout(this, (l) => this.build(l));
    this.events.on('update', this.tick, this);
    const w = window as unknown as { drevoJuice?: JuiceProbe };
    w.drevoJuice = this.probe;
    this.probe.scene = this;
    this.probe.juice = this.juice;
    this.probe.ready = true;
    const drop = (): void => {
      if (w.drevoJuice === this.probe) delete w.drevoJuice;
    };
    this.events.once('shutdown', drop);
    this.events.once('destroy', drop);
  }

  private tick(): void {
    const p = this.probe;
    const cam = this.cameras.main;
    this.minScale = Math.min(this.minScale, this.tweens.timeScale);
    p.zhiva = this.zhiva.toString();
    p.taps = this.taps;
    p.stats = { ...this.juice.stats };
    p.active = this.juice.active;
    p.settings = { ...juiceSettings() };
    p.cam = { x: cam.scrollX, y: cam.scrollY };
    p.minWorldScale = this.minScale;
    p.tweenScale = this.tweens.timeScale;
    p.flightsDone = this.flightsDone;
    if (this.heart) p.heart = { scale: this.heart.scaleX, y: this.heart.y, baseY: this.heartBaseY };
    let texts = 0;
    let images = 0;
    for (const o of this.children.list) {
      if (o instanceof GameObjects.Text) texts++;
      else if (o instanceof GameObjects.Image) images++;
    }
    p.objects = { texts, images };
    this.statsText?.setText(this.statsLine());
  }

  private statsLine(): string {
    const s = this.juice.stats;
    const a = this.juice.active;
    const set = juiceSettings();
    return [
      `касаний ${this.taps} · чисел ${a.floats} · полётов ${a.flights}`,
      `монет ${s.coinsArrived}/${s.coinsLaunched} · искр ${s.bursts} · вспышек ${s.flashes}`,
      `стоп-кадров ${s.hitstops} · встрясок ${s.shakes} · вибраций ${s.vibrations}${this.juice.canVibrate ? '' : ' (нет на устройстве)'}`,
      `качество ${QUALITY_NAME[set.quality]} · тряска ${onOff(set.shake)} · вспышки ${onOff(set.flash)} · вибрация ${onOff(set.vibration)}`,
    ].join('\n');
  }

  // --- Поиск элементов для проверки ---

  private at(name: string): { x: number; y: number } | null {
    const r = this.targets.get(name)?.();
    if (!r) return null;
    const cam = this.cameras.main;
    const canvas = this.game.canvas;
    const b = canvas.getBoundingClientRect();
    const cx = (r.x + r.w / 2 - cam.scrollX) * cam.zoom + cam.x;
    const cy = (r.y + r.h / 2 - cam.scrollY) * cam.zoom + cam.y;
    return { x: b.left + (cx * b.width) / canvas.width, y: b.top + (cy * b.height) / canvas.height };
  }

  // --- Экран ---

  private keep<T extends GameObjects.GameObject>(o: T): T {
    this.built.push(o);
    return o;
  }

  private build(l: Layout): void {
    for (const o of this.built) o.destroy();
    this.built = [];
    this.ctl.clear();
    this.targets.clear();
    this.heart = null;
    this.buildTopBar(l.topBar);
    this.buildWorld(l.world);
    if (l.sidePanel) {
      this.buildControls(l.panel, 'Приёмы', JUICE_ACTIONS);
      this.buildControls(l.sidePanel, 'Настройки', SETTINGS_CTL);
    } else {
      // В портрете вкладок в демо нет: панель занимает и их место.
      const r = { x: l.panel.x, y: l.panel.y, w: l.panel.w, h: l.tabs.y + l.tabs.h - l.panel.y - 8 };
      this.buildControls(r, 'Сочность', [...JUICE_ACTIONS, ...SETTINGS_CTL]);
    }
    this.syncLabels();
  }

  private buildTopBar(r: Rect): void {
    const [a, b, c, d] = SLICE.card;
    const bg = this.keep(new GameObjects.NineSlice(this, r.x, r.y, TEX.card, undefined, r.w * TEX_SCALE, r.h * TEX_SCALE, a, b, c, d));
    bg.setOrigin(0, 0).setScale(1 / TEX_SCALE);
    this.add.existing(bg);
    const counter = this.keep(new Counter(this, r.x + 20, r.y + r.h / 2, { icon: 'zhiva', initial: this.zhiva }));
    counter.setMaxWidth(r.w / 2);
    this.counter = counter;
    const iconW = TYPE.number * 1.15;
    this.targets.set('counter', () => ({ x: counter.x, y: counter.y - iconW / 2, w: iconW, h: iconW }));
  }

  private buildWorld(r: Rect): void {
    const cx = r.x + r.w / 2;
    // Подсказка гаснет после первого касания: иначе всплывающие числа ложатся прямо на неё.
    const hint = this.keep(this.ui.text(cx, r.y + 28, 'Коснитесь Сердца', { size: TYPE.body, color: 'parch-100', stroke: 'ink-900', weight: '900', originY: 0 }));
    hint.setAlpha(this.taps > 0 ? 0 : 0.9);
    this.hint = hint;
    const stats = this.keep(
      this.ui.text(r.x + 24, r.y + r.h - 16, '', { size: TYPE.caption, color: 'parch-100', stroke: 'ink-900', weight: '800', originX: 0, originY: 1, wrap: r.w - 48 }),
    );
    stats.setText(this.statsLine());
    this.statsText = stats;
    // Сердце — между подсказкой и строкой счётчиков, с запасом в строку: в альбомной
    // ориентации место по высоте короткое, и раньше счётчики наезжали на медальон.
    const top = r.y + 28 + hint.displayHeight + 16;
    const bottom = r.y + r.h - 16 - stats.displayHeight - TYPE.caption * 1.4;
    const d = Math.max(120, Math.min(260, r.w * 0.45, bottom - top));
    const cy = (top + bottom) / 2;
    const medal = new GameObjects.Image(this, 0, 0, TEX.medal).setDisplaySize(d, d);
    const icon = new GameObjects.Image(this, 0, 0, iconTex('zhiva')).setDisplaySize(d * 0.55, d * 0.55);
    const heart = this.keep(new GameObjects.Container(this, cx, cy, [medal, icon]));
    this.add.existing(heart);
    this.heart = heart;
    this.heartBaseY = cy;
    medal.setInteractive({ useHandCursor: true });
    medal.on('pointerdown', (p: { worldX: number; worldY: number }) => this.tapHeart(p.worldX, p.worldY));
    this.targets.set('heart', () => ({ x: cx - d / 2, y: cy - d / 2, w: d, h: d }));
  }

  private buildControls(r: Rect, title: string, items: readonly string[]): void {
    const panel = this.keep(new Panel(this, r.x, r.y, r.w, r.h, title));
    const pad = 20;
    const gap = 12;
    const top = r.y + panel.contentTop;
    const w = r.w - pad * 2;
    // Столбцов столько, чтобы кнопка была не уже MIN_BW (в узкой боковой панели две колонки
    // ужимали надписи до мелких), но все ряды влезли по высоте.
    const MIN_BW = 170;
    const roomH = r.y + r.h - pad - top;
    let cols = Math.max(1, Math.min(3, Math.floor((w + gap) / (MIN_BW + gap))));
    while (cols < 3 && Math.ceil(items.length / cols) * (64 + gap) - gap > roomH) cols++;
    const rows = Math.ceil(items.length / cols);
    const bh = Math.max(64, Math.min(TOUCH_MIN, (r.y + r.h - pad - top - (rows - 1) * gap) / rows));
    const bw = (w - (cols - 1) * gap) / cols;
    items.forEach((name, i) => {
      const x = r.x + pad + (i % cols) * (bw + gap) + bw / 2;
      const y = top + Math.floor(i / cols) * (bh + gap) + bh / 2;
      const variant = name === 'exit' ? 'secondary' : (SETTINGS_CTL as readonly string[]).includes(name) ? 'teal' : name === 'reward' || name === 'buy' ? 'buy' : 'primary';
      const b = this.keep(new Button(this, x, y, { w: bw, h: bh, label: LABEL[name as keyof typeof LABEL], variant, onTap: () => this.press(name) }));
      this.ctl.set(name, b);
      this.targets.set(`ctl:${name}`, () => (b.active ? { x: b.x - bw / 2, y: b.y - bh / 2, w: bw, h: bh } : null));
    });
  }

  /**
   * «Вкл./выкл.» на кнопке ужимает надпись до нечитаемой, поэтому на кнопке — только название,
   * включённое — бирюзовое, выключенное — светлое, а словами состояние написано в строке
   * под Сердцем.
   */
  private syncLabels(): void {
    const s = juiceSettings();
    this.ctl.get('quality')?.setVariant(s.quality === 'off' ? 'secondary' : 'teal');
    this.ctl.get('shake')?.setVariant(s.shake ? 'teal' : 'secondary');
    this.ctl.get('flash')?.setVariant(s.flash ? 'teal' : 'secondary');
    this.ctl.get('vibration')?.setVariant(s.vibration ? 'teal' : 'secondary');
    this.statsText?.setText(this.statsLine());
  }

  // --- Действия ---

  private press(name: string): void {
    const s = juiceSettings();
    switch (name) {
      case 'quality':
        setJuiceSettings({ quality: QUALITY_NEXT[s.quality] });
        break;
      case 'shake':
        setJuiceSettings({ shake: !s.shake });
        break;
      case 'flash':
        setJuiceSettings({ flash: !s.flash });
        break;
      case 'vibration':
        setJuiceSettings({ vibration: !s.vibration });
        break;
      case 'exit':
        toggleJuice(this.game, false);
        return;
      default:
        if ((JUICE_ACTIONS as readonly string[]).includes(name)) this.act(name as JuiceAction);
    }
    this.syncLabels();
  }

  private heartPoint(): { x: number; y: number } {
    return { x: this.heart?.x ?? 0, y: this.heartBaseY };
  }

  private act(name: JuiceAction): void {
    const j = this.juice;
    const h = this.heartPoint();
    const heart = this.heart;
    if (!heart) return;
    switch (name) {
      case 'tap':
        this.tapHeart(h.x + (Math.random() - 0.5) * 80, h.y - 40);
        break;
      case 'buy': {
        // Покупка: медальон подпрыгивает, золотые искры, «ур. +1», короткая вибрация.
        if (this.zhiva.lt(PRICE)) {
          this.act('deny');
          return;
        }
        this.setZhiva(this.zhiva.sub(PRICE));
        j.jump(heart, 30, SPRING.pop);
        j.punch(heart, 0.1, SPRING.pop);
        j.burst(h.x, h.y, 'buy');
        j.popNumber(h.x, h.y - 120, 'ур. +1', 'plain');
        j.vibrate('buy');
        getSound(this)?.play('buy');
        break;
      }
      case 'reward': {
        // Награда: монеты летят к счётчику, каждая приносит свою долю — сумма сходится.
        j.burst(h.x, h.y, 'reward');
        j.flash('gold-300', 220, 0.18);
        j.popNumber(h.x, h.y - 130, `+${formatNum(REWARD, { locale: getLocale() })}`, 'zhiva');
        getSound(this)?.play('reward');
        const to = this.counterPoint();
        j.flyCoins(h, to, {
          count: 10,
          total: REWARD,
          icon: 'zhiva',
          target: this.counter,
          onArrive: (part) => {
            this.setZhiva(this.zhiva.add(part));
            // Звон на каждую монету; слишком частые гасит ограничитель (minGapMs).
            getSound(this)?.play('coin');
          },
          onDone: () => {
            this.flightsDone++;
            j.vibrate('buy');
          },
        });
        break;
      }
      case 'hit':
        // Удар по пелене: стоп-кадр, тряска, белая вспышка, «крит».
        j.hitstop(HITSTOP.hit);
        j.shake(TRAUMA.medium);
        j.flash('parch-100', 140, 0.25);
        j.punch(heart, -0.14, SPRING.tap);
        j.burst(h.x, h.y, 'tap', 1.5);
        j.popNumber(h.x, h.y - 120, 'Удар!', 'crit');
        j.vibrate('hit');
        getSound(this)?.play('hit');
        getSound(this)?.play('crack', { delayMs: 40 });
        break;
      case 'deny':
        // Не хватает: сжатие, тусклые пылинки, красная подпись, двойная вибрация. Без вспышки и тряски.
        j.punch(heart, -0.08, SPRING.tap);
        j.burst(h.x, h.y, 'deny');
        j.popNumber(h.x, h.y - 110, 'Не хватает Живы', 'deny');
        j.vibrate('deny');
        getSound(this)?.play('deny');
        break;
      case 'tier':
        // Рост яруса: замедление, тёплая вспышка Живы, сильная тряска, прыжок и салют.
        j.hitstop(HITSTOP.slowmo, 0.25);
        j.flash('zhiva-300', 420, 0.3);
        j.shake(TRAUMA.heavy);
        j.jump(heart, 48, SPRING.soft);
        j.burst(h.x, h.y, 'reward', 1.5);
        j.popNumber(h.x, h.y - 150, 'Новый ярус!', 'crit');
        j.vibrate('tier');
        // Фанфары приглушают музыку (DUCK) — это решает модель эффекта.
        getSound(this)?.play('tier');
        break;
      case 'burst30':
        // 30 касаний за кадр: пул не растёт, старые числа гаснут раньше.
        for (let i = 0; i < 30; i++) this.tapHeart(h.x + (Math.random() - 0.5) * 200, h.y - 40 + (Math.random() - 0.5) * 80);
        break;
    }
  }

  private tapHeart(x: number, y: number): void {
    const j = this.juice;
    const heart = this.heart;
    if (!heart) return;
    this.taps++;
    if (this.taps === 1 && this.hint) this.tweens.add({ targets: this.hint, alpha: 0, duration: 300 });
    const crit = this.taps % 10 === 0;
    const gain = crit ? TAP * 10 : TAP;
    this.setZhiva(this.zhiva.add(gain));
    j.punch(heart, crit ? -0.16 : -0.09, SPRING.tap);
    j.burst(x, y, 'tap', crit ? 1.6 : 1);
    j.popNumber(x, y - 30, `+${formatNum(gain, { locale: getLocale() })}`, crit ? 'crit' : 'zhiva');
    j.vibrate(crit ? 'hit' : 'tap');
    getSound(this)?.play(crit ? 'tapCrit' : 'tap');
    if (crit) {
      j.shake(TRAUMA.light);
      j.hitstop(HITSTOP.crit);
    }
  }

  private counterPoint(): { x: number; y: number } {
    const c = this.counter;
    if (!c) return { x: 0, y: 0 };
    return { x: c.x + (TYPE.number * 1.15) / 2, y: c.y };
  }

  private setZhiva(v: Num): void {
    this.zhiva = v;
    this.counter?.set(v);
  }
}
