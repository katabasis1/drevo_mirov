import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUTTON, TEXT_ON, TOUCH_MIN, TYPE, contrast, textContrast } from '../src/ui/theme.ts';

test('контраст: эталонные значения WCAG', () => {
  assert.ok(Math.abs(contrast('ink-900', 'ink-900') - 1) < 1e-9);
  assert.ok(contrast('parch-100', 'ink-900') > 14);
});

test('весь текст интерфейса читается: контраст не меньше 4,5', () => {
  for (const [name, b] of Object.entries(BUTTON)) {
    assert.ok(textContrast(b.text) >= 4.5, `кнопка ${name}: текст ${textContrast(b.text).toFixed(2)}`);
    assert.ok(textContrast(b.price) >= 4.5, `кнопка ${name}: цена ${textContrast(b.price).toFixed(2)}`);
  }
  for (const [name, s] of Object.entries(TEXT_ON)) {
    assert.ok(textContrast(s) >= 4.5, `${name}: ${textContrast(s).toFixed(2)}`);
  }
});

test('«не хватает» отличается от «можно купить» не только цветом цены', () => {
  // Плашка другая и по яркости — видно даже без цветового зрения.
  assert.ok(contrast(BUTTON.buy.fill, BUTTON.disabled.fill) >= 2);
});

test('размеры: текст не меньше 16 css px на телефоне 360, цель касания не меньше 44 css px', () => {
  const cssPerUnit = 360 / 720;
  assert.ok(TYPE.body * cssPerUnit >= 16);
  assert.ok(TYPE.button * cssPerUnit >= 16);
  assert.ok(TYPE.number * cssPerUnit >= 18);
  assert.ok(TOUCH_MIN * cssPerUnit >= 44);
});
