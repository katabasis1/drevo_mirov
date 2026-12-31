/**
 * Набор «сочности» (S3.2): пружина, тряска, стоп-кадр, вспышка, всплывающие числа из пула,
 * полёт монет к счётчику, искры и вибрация. Один объект на сцену: `Juice.of(scene)`.
 *
 * Вся математика — в `fx/model` (проверяется тестами без браузера), здесь только Phaser.
 * Анимации идут по своим часам в событии update сцены, без твинов: стоп-кадр замораживает
 * и их, и твины, и частицы одним множителем.
 *
 * Референс: art/fx-refs/JX-01_tap_purchase.png (пода). Оттуда цвета: искры `zhiva-500` и
 * `zhiva-300` со сложением цвета, числа `parch-100` с обводкой `ink-900`, монеты Живы с
 * коротким шлейфом, вспышка тёплая и слабая (не больше 35 %).
 *
 * Всё отключаемо (`setJuiceSettings`): тряска, вспышки, вибрация, качество частиц.
 */
import { type GameObjects, type Scene } from 'phaser';
import type { NumLike } from '../core/num.ts';
import { Num } from '../core/num.ts';
import { color, css, type PaletteToken } from '../ui/palette.ts';
import { FONT_UI } from '../ui/fonts.ts';
import { TEXT_STROKE, TYPE } from '../ui/theme.ts';
import { LAYOUT_EVENT, getLayout, onSceneEnd, textResolution } from '../ui/screen.ts';
import type { Layout } from '../ui/layout.ts';
import { ICON_SIZE, TEX_SCALE, iconTex, type IconName } from '../ui/kit/textures.ts';
import { SPRING, Spring, type SpringConfig } from './model/spring.ts';
import { Shake, TRAUMA } from './model/shake.ts';
import { HITSTOP, HitStop } from './model/hitstop.ts';
import { Pool } from './model/pool.ts';
import { FLOAT, bezier, easeInCubicOut, floatFrame, floatJitter, floatStartY, planFlight, splitReward, type CoinPlan, type Pt } from './model/flight.ts';
import { FX_BUDGET, RateLimiter, Vibration, coinCount, defaultJuiceSettings, particleCount, type JuiceSettings, type VibrationKind } from './model/settings.ts';

export { HITSTOP, SPRING, TRAUMA };

/** Слой эффектов: над окнами, под всплывающими сообщениями (DEPTH в ui/kit/context.ts). */
export const FX_DEPTH = 2500;
/** Наибольшее отклонение размера при пружинящем отклике (0,25 — на четверть). */
export const PUNCH_LIMIT = 0.25;
const TEX_DOT = 'fx-dot';

// ---------------------------------------------------------------- настройки

/** Система просит меньше движения: тряска и вспышки по умолчанию выключены. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

let settings: JuiceSettings = defaultJuiceSettings(prefersReducedMotion());
const LIVE = new Set<Juice>();

/** Сколько слоёв эффектов сейчас живо (проверка: после закрытия сцены слой уходит). */
export function liveJuiceCount(): number {
  return LIVE.size;
}

export function juiceSettings(): Readonly<JuiceSettings> {
  return settings;
}

/** Поменять настройки для всех сцен сразу (экран настроек — S3.4). */
export function setJuiceSettings(patch: Partial<JuiceSettings>): Readonly<JuiceSettings> {
  settings = { ...settings, ...patch };
  for (const j of LIVE) j.applySettings();
  return settings;
}

function deviceVibrate(): ((p: readonly number[]) => boolean) | null {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return null;
  return (p) => navigator.vibrate([...p]);
}

// ---------------------------------------------------------------- искры

export type BurstKind = 'tap' | 'buy' | 'reward' | 'deny';

interface BurstPreset {
  count: number;
  tint: PaletteToken[];
  speed: [number, number];
  life: [number, number];
  scale: number;
  gravity: number;
  add: boolean;
}

const BURST: Record<BurstKind, BurstPreset> = {
  tap: { count: 12, tint: ['zhiva-500', 'zhiva-300'], speed: [140, 380], life: [380, 620], scale: 0.55, gravity: 240, add: true },
  buy: { count: 14, tint: ['gold-300', 'gold-500', 'zhiva-300'], speed: [160, 420], life: [480, 780], scale: 0.6, gravity: 320, add: true },
  reward: { count: 26, tint: ['gold-300', 'zhiva-500', 'parch-100'], speed: [200, 540], life: [700, 1100], scale: 0.7, gravity: 200, add: true },
  // Отказ — без искр-«награды»: несколько тусклых пылинок киновари, обычное наложение.
  deny: { count: 5, tint: ['verm-300', 'parch-500'], speed: [60, 140], life: [260, 420], scale: 0.4, gravity: 120, add: false },
};

function ensureDot(scene: Scene): void {
  if (scene.textures.exists(TEX_DOT)) return;
  const size = 32;
  const tex = scene.textures.createCanvas(TEX_DOT, size, size);
  if (!tex) return;
  const c = tex.getContext();
  const g = c.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  tex.refresh();
}

// ---------------------------------------------------------------- всплывающие числа и монеты

export type FloatStyle = 'plain' | 'zhiva' | 'crit' | 'deny';

const FLOAT_STYLE: Record<FloatStyle, { fill: PaletteToken; size: number; rise: number; ms: number }> = {
  plain: { fill: 'parch-100', size: Math.round(TYPE.number * 1.1), rise: FLOAT.rise, ms: FLOAT.ms },
  zhiva: { fill: 'zhiva-300', size: Math.round(TYPE.number * 1.1), rise: FLOAT.rise, ms: FLOAT.ms },
  crit: { fill: 'gold-300', size: TYPE.headline, rise: FLOAT.rise * 1.5, ms: FLOAT.ms * 1.3 },
  deny: { fill: 'verm-300', size: TYPE.body, rise: FLOAT.rise * 0.5, ms: FLOAT.ms * 0.8 },
};

interface FloatItem {
  text: GameObjects.Text;
  x: number;
  y: number;
  t: number;
  ms: number;
  rise: number;
  big: number;
}

interface CoinItem {
  main: GameObjects.Image;
  ghosts: GameObjects.Image[];
  /** Чей это сейчас полёт. Пул может отдать монету новому полёту — старый тогда её отпускает. */
  owner: Flight | null;
}

interface Flight {
  plans: CoinPlan[];
  coins: (CoinItem | null)[];
  parts: Num[];
  arrived: boolean[];
  t: number;
  size: number;
  target: GameObjects.Components.Transform | null;
  onArrive: ((part: Num, i: number) => void) | null;
  onDone: (() => void) | null;
}

export interface FlyOptions {
  /** Сколько монет хочется показать (бюджет качества может урезать). */
  count?: number;
  /** Сумма: делится между монетами, каждая часть отдаётся в onArrive при прилёте. */
  total?: NumLike;
  icon?: IconName;
  /** Размер монеты, логические единицы. */
  size?: number;
  /** Что «подпрыгивает» при прилёте (значок счётчика). */
  target?: GameObjects.Components.Transform | null;
  onArrive?: (part: Num, i: number) => void;
  onDone?: () => void;
  seed?: number;
}

type Scalable = GameObjects.GameObject & GameObjects.Components.Transform;

interface SpringItem {
  obj: Scalable;
  spring: Spring;
  base: number;
  kind: 'scale' | 'y';
}

const JUICES = new WeakMap<Scene, Juice>();

export class Juice {
  readonly scene: Scene;
  private shakeModel = new Shake();
  private stopModel = new HitStop();
  private vib = new Vibration(deviceVibrate());
  private flashLimit = new RateLimiter(3, 1000);
  private springs: SpringItem[] = [];
  private floats: Pool<FloatItem>;
  private liveFloats = new Set<FloatItem>();
  private coins: Pool<CoinItem>;
  private flights: Flight[] = [];
  private emitters = new Map<BurstKind, GameObjects.Particles.ParticleEmitter>();
  private flashRect: GameObjects.Rectangle | null = null;
  private flashT = 1;
  private flashMs = 0;
  private flashAlpha = 0;
  private applied = { x: 0, y: 0, angle: 0 };
  private camBase: { x: number; y: number } | null = null;
  private worldScale = 1;
  private floatSeq = 0;
  private seed = 1;
  /** Счётчики для проверки в браузере (juice-check). */
  readonly stats = { floats: 0, coinsLaunched: 0, coinsArrived: 0, bursts: 0, flashes: 0, hitstops: 0, vibrations: 0, shakes: 0 };

  static of(scene: Scene): Juice {
    let j = JUICES.get(scene);
    if (!j) {
      j = new Juice(scene);
      JUICES.set(scene, j);
    }
    return j;
  }

  private constructor(scene: Scene) {
    this.scene = scene;
    ensureDot(scene);
    this.floats = new Pool(() => this.makeFloat(), FX_BUDGET.high.floats, (f) => this.hideFloat(f));
    this.coins = new Pool(() => this.makeCoin(), FX_BUDGET.high.coins * 3, (c) => this.hideCoin(c));
    this.applySettings();
    scene.events.on('update', this.update, this);
    scene.game.events.on(LAYOUT_EVENT, this.onLayout, this);
    onSceneEnd(scene, () => this.destroy());
    LIVE.add(this);
  }

  /** Перечитать общие настройки (вызывается из setJuiceSettings). */
  applySettings(): void {
    this.shakeModel.enabled = settings.shake;
    if (!settings.shake) this.shakeModel.stop();
    this.vib.enabled = settings.vibration;
    // Стоп-кадр — часть «движения»: выключается вместе с тряской.
    this.stopModel.enabled = settings.shake;
  }

  get settings(): Readonly<JuiceSettings> {
    return settings;
  }

  // ------------------------------------------------------------ пружины

  /**
   * Пружинящий отклик по размеру: amount > 0 — «раздувается» и оседает, amount < 0 — сжимается
   * и отпрыгивает. Повторный вызов на том же объекте добавляет толчок, а не сбрасывает размер.
   */
  punch(obj: Scalable, amount = 0.12, cfg: SpringConfig = SPRING.tap): void {
    const it = this.springFor(obj, 'scale', cfg);
    // Толчки складываются (частые касания «раскачивают» сильнее), но не больше ±PUNCH_LIMIT.
    it.spring.displace(amount, Math.max(PUNCH_LIMIT, Math.abs(amount)));
  }

  /** Подпрыгнуть вверх на height логических единиц (иконка улучшения после покупки). */
  jump(obj: Scalable, height = 24, cfg: SpringConfig = SPRING.pop): void {
    const it = this.springFor(obj, 'y', cfg);
    const v = height * Math.sqrt(cfg.stiffness) * 1.5;
    // Повторный прыжок в полёте добавляет скорость, но не выше полутора одиночных.
    it.spring.kick(-v, v * 1.5);
  }

  private springFor(obj: Scalable, kind: 'scale' | 'y', cfg: SpringConfig): SpringItem {
    let it = this.springs.find((s) => s.obj === obj && s.kind === kind);
    if (!it) {
      const base = kind === 'scale' ? obj.scaleX : obj.y;
      it = { obj, kind, base, spring: new Spring(kind === 'scale' ? 1 : 0, cfg) };
      this.springs.push(it);
    }
    return it;
  }

  // ------------------------------------------------------------ тряска, стоп-кадр, вспышка

  shake(trauma: number = TRAUMA.light): void {
    if (!settings.shake) return;
    this.shakeModel.add(trauma);
    this.stats.shakes++;
  }

  /** Стоп-кадр (scale = 0) или замедление на ms миллисекунд. */
  hitstop(ms: number = HITSTOP.hit, scale = 0): boolean {
    const ok = this.stopModel.request(ms, this.now(), scale);
    if (ok) this.stats.hitstops++;
    return ok;
  }

  /** Вспышка экрана: цвет, длительность, сила (не больше 0,35). Не чаще трёх в секунду. */
  flash(token: PaletteToken = 'parch-100', ms = 160, alpha = 0.22): boolean {
    if (!settings.flash || !this.flashLimit.take(this.now())) return false;
    const r = this.ensureFlashRect();
    r.setFillStyle(color(token), 1);
    this.flashAlpha = Math.min(0.35, Math.max(0, alpha));
    this.flashMs = Math.max(60, ms);
    this.flashT = 0;
    r.setVisible(true).setAlpha(0);
    this.stats.flashes++;
    return true;
  }

  private ensureFlashRect(): GameObjects.Rectangle {
    if (!this.flashRect) {
      const l = getLayout(this.scene);
      this.flashRect = this.scene.add.rectangle(0, 0, l.width, l.height, 0xffffff, 1).setOrigin(0, 0).setDepth(FX_DEPTH + 10).setVisible(false);
      this.flashRect.setScrollFactor(0);
    }
    return this.flashRect;
  }

  // ------------------------------------------------------------ вибрация

  vibrate(kind: VibrationKind): boolean {
    const ok = this.vib.play(kind, this.now());
    if (ok) this.stats.vibrations++;
    return ok;
  }

  get canVibrate(): boolean {
    return this.vib.supported;
  }

  // ------------------------------------------------------------ искры

  burst(x: number, y: number, kind: BurstKind = 'tap', scale = 1): number {
    const n = particleCount(settings.quality, BURST[kind].count * scale);
    if (n <= 0) return 0;
    this.emitter(kind).explode(n, x, y);
    this.stats.bursts++;
    return n;
  }

  private emitter(kind: BurstKind): GameObjects.Particles.ParticleEmitter {
    let e = this.emitters.get(kind);
    if (!e) {
      const p = BURST[kind];
      e = this.scene.add.particles(0, 0, TEX_DOT, {
        emitting: false,
        speed: { min: p.speed[0], max: p.speed[1] },
        angle: { min: 0, max: 360 },
        lifespan: { min: p.life[0], max: p.life[1] },
        scale: { start: p.scale, end: 0 },
        alpha: { start: 1, end: 0 },
        gravityY: p.gravity,
        tint: p.tint.map((t) => color(t)),
        blendMode: p.add ? 'ADD' : 'NORMAL',
      });
      e.setDepth(FX_DEPTH);
      this.emitters.set(kind, e);
    }
    return e;
  }

  // ------------------------------------------------------------ всплывающие числа

  /** Число «+N» над точкой касания: поднимается, вспыхивает размером и гаснет. */
  popNumber(x: number, y: number, label: string, style: FloatStyle = 'plain'): void {
    const s = FLOAT_STYLE[style];
    const f = this.floats.acquire();
    const cap = FX_BUDGET[settings.quality].floats;
    // Бюджет качества меньше размера пула: лишние старые числа гасим сразу.
    while (this.liveFloats.size >= cap) {
      const oldest = this.liveFloats.values().next().value;
      if (!oldest || oldest === f) break;
      this.floats.release(oldest);
    }
    f.text.setText(label).setColor(css(s.fill)).setFontSize(s.size).setVisible(true).setAlpha(1).setScale(0.6);
    f.x = x + floatJitter(this.floatSeq++);
    f.big = style === 'crit' ? 1.2 : 1;
    // Верх видимой области: прокрутка камеры (без тряски) плюс вырез экрана.
    const top = (this.camBase?.y ?? this.scene.cameras.main.scrollY) + getLayout(this.scene).safeRect.y;
    f.y = floatStartY(y, s.rise, s.size * f.big * 1.25, top);
    f.t = 0;
    f.ms = s.ms;
    f.rise = s.rise;
    f.text.setPosition(f.x, f.y);
    this.liveFloats.add(f);
    this.stats.floats++;
  }

  private makeFloat(): FloatItem {
    const text = this.scene.add.text(0, 0, '', {
      fontFamily: FONT_UI,
      fontSize: `${TYPE.number}px`,
      fontStyle: '900',
      color: css('parch-100'),
      stroke: css('ink-900'),
      strokeThickness: TEXT_STROKE,
      resolution: textResolution(getLayout(this.scene)),
    });
    text.setOrigin(0.5, 1).setDepth(FX_DEPTH + 1).setVisible(false);
    return { text, x: 0, y: 0, t: 1, ms: FLOAT.ms, rise: FLOAT.rise, big: 1 };
  }

  private hideFloat(f: FloatItem): void {
    f.text.setVisible(false);
    this.liveFloats.delete(f);
  }

  // ------------------------------------------------------------ полёт монет

  /**
   * Монеты летят из from в to (например, от кнопки покупки к счётчику Живы). Сумма total
   * делится между монетами: onArrive получает долю при прилёте каждой, так счётчик растёт
   * вместе с полётом. Возвращает, сколько монет полетело.
   */
  flyCoins(from: Pt, to: Pt, o: FlyOptions = {}): number {
    const n = coinCount(settings.quality, o.count ?? 8);
    const plans = planFlight(from, to, n, o.seed ?? this.seed++);
    const parts = o.total !== undefined ? splitReward(o.total, n) : plans.map(() => Num.ZERO);
    const size = o.size ?? 44;
    const flight: Flight = { plans, coins: [], parts, arrived: plans.map(() => false), t: 0, size, target: o.target ?? null, onArrive: o.onArrive ?? null, onDone: o.onDone ?? null };
    flight.coins = plans.map(() => {
      const c = this.coins.acquire();
      c.owner = flight;
      const tex = iconTex(o.icon ?? 'zhiva');
      const k = size / (ICON_SIZE * TEX_SCALE);
      c.main.setTexture(tex).setScale(k).setVisible(false).setAlpha(1);
      c.ghosts.forEach((g, i) => g.setTexture(tex).setScale(k * (0.8 - i * 0.2)).setVisible(false));
      return c;
    });
    this.flights.push(flight);
    this.stats.coinsLaunched += n;
    return n;
  }

  private makeCoin(): CoinItem {
    const main = this.scene.add.image(0, 0, iconTex('zhiva')).setDepth(FX_DEPTH + 2).setVisible(false);
    const ghosts = [0, 1].map((i) =>
      this.scene.add
        .image(0, 0, iconTex('zhiva'))
        .setDepth(FX_DEPTH + 1)
        .setAlpha(0.45 - i * 0.2)
        .setBlendMode('ADD')
        .setVisible(false),
    );
    return { main, ghosts, owner: null };
  }

  private hideCoin(c: CoinItem): void {
    c.owner = null;
    c.main.setVisible(false);
    for (const g of c.ghosts) g.setVisible(false);
  }

  // ------------------------------------------------------------ кадр

  private now(): number {
    return this.scene.game.loop.time;
  }

  private update(_time: number, delta: number): void {
    const now = this.now();
    const dt = Math.min(delta, 250);
    // Стоп-кадр: один множитель на всё, что движется в сцене.
    const ws = this.stopModel.scale(now);
    if (ws !== this.worldScale) {
      this.worldScale = ws;
      this.scene.tweens.timeScale = ws;
      this.scene.time.timeScale = ws;
      for (const e of this.emitters.values()) e.timeScale = ws;
    }
    const wdt = dt * ws;
    this.stepSprings(wdt / 1000);
    this.stepFloats(wdt);
    this.stepFlights(wdt);
    this.stepFlash(dt);
    this.stepShake(dt / 1000);
  }

  private stepSprings(sec: number): void {
    this.springs = this.springs.filter((it) => {
      if (!it.obj.active) return false;
      const v = it.spring.step(sec);
      if (it.kind === 'scale') it.obj.setScale(it.base * v);
      else it.obj.y = it.base + v;
      return !it.spring.settled;
    });
  }

  private stepFloats(ms: number): void {
    // Удалять текущий элемент Set при обходе можно: обход это допускает.
    for (const f of this.liveFloats) {
      f.t += ms / f.ms;
      if (f.t >= 1) {
        this.floats.release(f);
        continue;
      }
      const fr = floatFrame(f.t, f.rise);
      f.text.setPosition(f.x, f.y + fr.dy).setAlpha(fr.alpha).setScale(fr.scale * f.big);
    }
  }

  private stepFlights(ms: number): void {
    const trails = FX_BUDGET[settings.quality].trails;
    this.flights = this.flights.filter((fl) => {
      fl.t += ms;
      let left = 0;
      fl.plans.forEach((p, i) => {
        const c = fl.coins[i];
        if (fl.arrived[i] || !c) return;
        // Монету мог забрать пул для нового полёта: тогда она считается прилетевшей
        // (доля награды всё равно отдаётся — сумма сходится), а двигает её новый владелец.
        if (c.owner !== fl) {
          fl.coins[i] = null;
          this.arrive(fl, i);
          return;
        }
        const local = (fl.t - p.delay) / p.duration;
        if (local < 0) {
          left++;
          return;
        }
        if (local >= 1) {
          this.coins.release(c);
          fl.coins[i] = null;
          this.arrive(fl, i);
          return;
        }
        left++;
        const e = easeInCubicOut(local);
        const pos = bezier(p.from, p.ctrl, p.to, e);
        // Монета чуть растёт в середине пути и сжимается у цели — «втягивается» в счётчик.
        const k = fl.size / (ICON_SIZE * TEX_SCALE);
        const grow = 1 + 0.25 * Math.sin(Math.PI * Math.min(1, local * 1.2));
        c.main.setVisible(true).setPosition(pos.x, pos.y).setScale(k * grow * (local > 0.85 ? 1 - (local - 0.85) * 2.5 : 1));
        c.ghosts.forEach((g, gi) => {
          const lag = Math.max(0, e - 0.05 * (gi + 1));
          const gp = bezier(p.from, p.ctrl, p.to, lag);
          g.setVisible(trails && local > 0.05).setPosition(gp.x, gp.y);
        });
      });
      if (left === 0) {
        fl.onDone?.();
        return false;
      }
      return true;
    });
  }

  private arrive(fl: Flight, i: number): void {
    fl.arrived[i] = true;
    this.stats.coinsArrived++;
    fl.onArrive?.(fl.parts[i] ?? Num.ZERO, i);
    if (fl.target && (fl.target as unknown as Scalable).active) this.punch(fl.target as unknown as Scalable, 0.1, SPRING.pop);
  }

  private stepFlash(ms: number): void {
    const r = this.flashRect;
    if (!r || this.flashT >= 1) return;
    this.flashT = Math.min(1, this.flashT + ms / this.flashMs);
    // Быстрый подъём (первые 25 %), плавное угасание.
    const a = this.flashT < 0.25 ? this.flashT / 0.25 : 1 - (this.flashT - 0.25) / 0.75;
    r.setAlpha(this.flashAlpha * Math.max(0, a));
    if (this.flashT >= 1) r.setVisible(false);
  }

  /**
   * Тряска двигает камеру от «места покоя» camBase, а не прибавками к scroll: сотни прибавок
   * с плавающей точкой оставляли камеру не ровно в нуле (1e-15 вместо 0). Место покоя
   * запоминается в начале тряски; если камеру сдвинул кто-то ещё (прокрутка мира), тряска
   * переезжает на новое место. В конце камера встаёт ровно в camBase.
   */
  private stepShake(sec: number): void {
    const cam = this.scene.cameras.main;
    const o = this.shakeModel.step(sec);
    const moving = o.x !== 0 || o.y !== 0;
    let base = this.camBase;
    if (!base) {
      if (!moving) return;
      base = { x: cam.scrollX, y: cam.scrollY };
    } else if (cam.scrollX !== base.x + this.applied.x || cam.scrollY !== base.y + this.applied.y) {
      base = { x: cam.scrollX - this.applied.x, y: cam.scrollY - this.applied.y };
    }
    cam.setScroll(base.x + o.x, base.y + o.y);
    this.applied = o;
    this.camBase = moving ? base : null;
  }

  private onLayout(l: Layout): void {
    // fitCamera только что поставил камеру заново: наше смещение больше не приложено.
    this.applied = { x: 0, y: 0, angle: 0 };
    this.camBase = null;
    this.flashRect?.setSize(l.width, l.height);
    const r = textResolution(l);
    this.floats.forEachActive((f) => f.text.setResolution(r));
  }

  /** Сколько сейчас летит монет и живёт чисел (для проверки). */
  get active(): { floats: number; flights: number; springs: number; shaking: boolean; stopped: boolean } {
    return { floats: this.liveFloats.size, flights: this.flights.length, springs: this.springs.length, shaking: this.shakeModel.level > 0, stopped: this.worldScale < 1 };
  }

  private destroy(): void {
    LIVE.delete(this);
    this.scene.events.off('update', this.update, this);
    this.scene.game.events.off(LAYOUT_EVENT, this.onLayout, this);
    // Полёты и числа держат объекты сцены и колбэки демо: после закрытия они не нужны.
    this.flights = [];
    this.springs = [];
    this.liveFloats.clear();
    this.emitters.clear();
    this.flashRect = null;
    if (JUICES.get(this.scene) === this) JUICES.delete(this.scene);
  }
}
