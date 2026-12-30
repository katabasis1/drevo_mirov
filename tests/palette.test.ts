import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE, css, rgb01, type PaletteToken } from '../src/ui/palette.ts';

test('палитра: 32 токена, все цвета в диапазоне и без повторов', () => {
  const values = Object.values(PALETTE);
  assert.equal(values.length, 32);
  assert.equal(new Set(values).size, values.length);
  for (const v of values) assert.ok(v >= 0 && v <= 0xffffff);
});

test('палитра: css и rgb01 совпадают с HEX из арт-библии', () => {
  assert.equal(css('ink-900'), '#1e190a');
  assert.equal(css('teal-900'), '#0f2a2a');
  const [r, g, b] = rgb01('parch-100' as PaletteToken);
  assert.equal(Math.round(r * 255), 0xf2);
  assert.equal(Math.round(g * 255), 0xe6);
  assert.equal(Math.round(b * 255), 0xc8);
});
