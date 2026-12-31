/**
 * Тема интерфейса (S3.1): размеры, шрифты, цвета вариантов и время анимаций в одном месте.
 * Источник — арт-библия (разделы 3, 8, 9). Чистый модуль без Phaser: проверяется тестами
 * (контраст текста, минимальные размеры).
 *
 * Единицы — логические (короткая сторона = 720). На телефоне шириной 360 css px одна единица —
 * 0,5 css px, поэтому «текст не меньше 16 css px» из арт-библии — это не меньше 32 единиц.
 */
import { PALETTE, type PaletteToken } from './palette.ts';

/** Кегли в логических единицах. */
export const TYPE = {
  /** Мелкие подписи, где текст не главный (подпись под вкладкой, «×3» у сообщения). */
  caption: 28,
  /** Основной текст. */
  body: 32,
  /** Надписи на кнопках. */
  button: 34,
  /** Числа на плашках и ценах. */
  number: 40,
  /** Заголовки окон и панелей (Ruslan Display). */
  title: 48,
  /** Крупные объявления (новый ярус). */
  headline: 64,
} as const;

/** Минимальный размер того, во что попадает палец: 44 css px на телефоне 360 px = 88 единиц. */
export const TOUCH_MIN = 88;

/** Обводка светлого текста на цветном (арт-библия: 3 px при 2×). */
export const TEXT_STROKE = 6;

export const RADIUS = { button: 22, card: 18, pill: 40 } as const;

/** Время анимаций интерфейса, мс. */
export const MOTION = {
  press: 70,
  release: 160,
  /** Нажатие сжимает кнопку до 92 % (арт-библия, раздел 8). */
  pressScale: 0.92,
  windowIn: 320,
  windowOut: 180,
  /** Задержка между строками списка при «волне» появления. */
  rowStagger: 40,
  badgePulse: 900,
  barFill: 300,
} as const;

/** Цветовая пара текста: заливка, обводка (если есть) и фон, на котором он стоит. */
export interface TextStyleSpec {
  readonly fill: PaletteToken;
  readonly stroke: PaletteToken | null;
  readonly on: PaletteToken;
}

export type ButtonVariant = 'buy' | 'primary' | 'secondary' | 'disabled' | 'teal';

export interface ButtonSpec {
  readonly fill: PaletteToken;
  /** Светлая полоса сверху — блик на плашке. */
  readonly light: PaletteToken;
  readonly rim: PaletteToken;
  readonly text: TextStyleSpec;
  /** Цена на кнопке; у disabled — «не хватает». */
  readonly price: TextStyleSpec;
}

export const BUTTON: Readonly<Record<ButtonVariant, ButtonSpec>> = {
  // «Купить»: зелёная плашка, золотой ободок, светлый текст (арт-библия, раздел 8).
  buy: {
    fill: 'green-600',
    light: 'green-400',
    rim: 'gold-500',
    text: { fill: 'parch-100', stroke: 'ink-900', on: 'green-600' },
    price: { fill: 'parch-100', stroke: 'ink-900', on: 'green-600' },
  },
  // Главное действие окна («Забрать ×2»): золото, тёмный текст.
  primary: {
    fill: 'gold-500',
    light: 'gold-300',
    rim: 'ink-700',
    text: { fill: 'ink-900', stroke: null, on: 'gold-500' },
    price: { fill: 'ink-900', stroke: null, on: 'gold-500' },
  },
  // Второстепенное («Закрыть», «Забрать» без рекламы): пергамент.
  secondary: {
    fill: 'parch-400',
    light: 'parch-100',
    rim: 'bark-500',
    text: { fill: 'ink-900', stroke: null, on: 'parch-400' },
    price: { fill: 'ink-900', stroke: null, on: 'parch-400' },
  },
  // Нельзя оплатить: приглушённая плашка, цена киноварью (с обводкой — иначе не читается).
  disabled: {
    fill: 'parch-500',
    light: 'parch-400',
    rim: 'bark-500',
    text: { fill: 'parch-100', stroke: 'ink-900', on: 'parch-500' },
    price: { fill: 'verm-300', stroke: 'ink-900', on: 'parch-500' },
  },
  // Выбранный переключатель (×1 / ×10 / МАКС): тёмная бирюза, светлый текст — как на макете.
  teal: {
    fill: 'teal-600',
    light: 'teal-400',
    rim: 'gold-500',
    text: { fill: 'parch-100', stroke: 'ink-900', on: 'teal-600' },
    price: { fill: 'parch-100', stroke: 'ink-900', on: 'teal-600' },
  },
};

/** Остальные текстовые пары интерфейса — для проверки контраста. */
export const TEXT_ON: Readonly<Record<string, TextStyleSpec>> = {
  panelTitle: { fill: 'ink-700', stroke: null, on: 'parch-300' },
  panelText: { fill: 'ink-900', stroke: null, on: 'parch-300' },
  cardText: { fill: 'ink-900', stroke: null, on: 'parch-400' },
  windowTitle: { fill: 'parch-100', stroke: 'ink-900', on: 'verm-500' },
  topBarNumber: { fill: 'ink-900', stroke: null, on: 'parch-300' },
  tabLabel: { fill: 'parch-100', stroke: 'ink-900', on: 'verm-500' },
  badge: { fill: 'parch-100', stroke: 'ink-900', on: 'verm-500' },
  toastInfo: { fill: 'parch-100', stroke: null, on: 'teal-900' },
  toastGood: { fill: 'ink-900', stroke: null, on: 'zhiva-500' },
  toastWarn: { fill: 'parch-100', stroke: null, on: 'verm-700' },
  barLabel: { fill: 'parch-100', stroke: 'ink-900', on: 'teal-900' },
};

/** Фон сообщения по виду. */
export const TOAST_STYLE = {
  info: TEXT_ON['toastInfo']!,
  good: TEXT_ON['toastGood']!,
  warn: TEXT_ON['toastWarn']!,
} as const;

/** Относительная яркость по WCAG 2.x. */
export function luminance(token: PaletteToken): number {
  const c = PALETTE[token];
  const ch = [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}

/** Контраст двух цветов, от 1 до 21. */
export function contrast(a: PaletteToken, b: PaletteToken): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Контраст текста: с обводкой глаз читает букву по обводке, без неё — по фону.
 * Нужен не меньше 4,5 (навык game-ui-ux, Xbox AG 102).
 */
export function textContrast(s: TextStyleSpec): number {
  return contrast(s.fill, s.stroke ?? s.on);
}
