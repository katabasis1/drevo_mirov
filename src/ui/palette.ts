/**
 * Палитра стиля A «Билибин-модерн». Источник — арт-библия, раздел 3.
 * Имена токенов совпадают с документом. Новые цвета добавлять только вместе с арт-библией.
 */
export const PALETTE = {
  'ink-900': 0x1e190a,
  'ink-700': 0x402811,
  'bark-600': 0x52441b,
  'bark-500': 0x795c26,
  'bark-300': 0x9c7331,
  'parch-500': 0xbb9357,
  'parch-400': 0xd8b372,
  'parch-300': 0xe6cd98,
  'parch-100': 0xf2e6c8,
  'verm-700': 0x783317,
  'verm-500': 0xa8401e,
  'verm-300': 0xd0683a,
  'teal-900': 0x0f2a2a,
  'teal-600': 0x1f4d4b,
  'teal-400': 0x3e7a73,
  'green-800': 0x24311c,
  'green-600': 0x305c31,
  'green-500': 0x395b39,
  'green-400': 0x4d9935,
  'gold-700': 0xa26b09,
  'gold-500': 0xd9a441,
  'gold-300': 0xf8e071,
  'zhiva-700': 0x7e9a1e,
  'zhiva-500': 0xcfe04a,
  'zhiva-300': 0xf6f2a8,
  'sky-700': 0x3e7a8c,
  'sky-500': 0x81b3be,
  'sky-200': 0xcfe3df,
  'cloud-sh': 0x9fb3ad,
  'fog-800': 0x3c353b,
  'fog-500': 0x62545d,
  'fog-300': 0x9b85b5,
} as const;

export type PaletteToken = keyof typeof PALETTE;

/** Цвет токена в виде числа 0xRRGGBB (для Phaser). */
export function color(token: PaletteToken): number {
  return PALETTE[token];
}

/** Цвет токена в виде CSS-строки '#rrggbb' (для текста Phaser и DOM). */
export function css(token: PaletteToken): string {
  return '#' + PALETTE[token].toString(16).padStart(6, '0');
}

/** Цвет токена как [r, g, b] в диапазоне 0..1 (для uniform-переменных шейдеров). */
export function rgb01(token: PaletteToken): [number, number, number] {
  const c = PALETTE[token];
  return [((c >> 16) & 0xff) / 255, ((c >> 8) & 0xff) / 255, (c & 0xff) / 255];
}
