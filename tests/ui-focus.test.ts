import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyToDir, nextFocus, type Focusable } from '../src/ui/model/focus.ts';

const r = (x: number, y: number, w = 100, h = 60) => ({ x, y, w, h });
// Сетка 2×2 и кнопка на всю ширину снизу.
const GRID: Focusable[] = [
  { id: 'a', rect: r(0, 0) },
  { id: 'b', rect: r(200, 0) },
  { id: 'c', rect: r(0, 100) },
  { id: 'd', rect: r(200, 100) },
  { id: 'wide', rect: r(0, 200, 300, 60) },
];

test('стрелки: ближайший по направлению, на краю — остаёмся', () => {
  assert.equal(nextFocus(GRID, 'a', 'right'), 'b');
  assert.equal(nextFocus(GRID, 'a', 'down'), 'c');
  assert.equal(nextFocus(GRID, 'd', 'left'), 'c');
  assert.equal(nextFocus(GRID, 'd', 'up'), 'b');
  assert.equal(nextFocus(GRID, 'c', 'down'), 'wide');
  assert.equal(nextFocus(GRID, 'a', 'up'), 'a');
  assert.equal(nextFocus(GRID, 'b', 'right'), 'b');
});

test('Tab идёт по кругу, недоступные пропускаются, без фокуса — первый', () => {
  const items = GRID.map((i) => (i.id === 'b' ? { ...i, disabled: true } : i));
  assert.equal(nextFocus(items, 'a', 'next'), 'c');
  assert.equal(nextFocus(items, 'wide', 'next'), 'a');
  assert.equal(nextFocus(items, 'a', 'prev'), 'wide');
  assert.equal(nextFocus(items, null, 'down'), 'a');
  assert.equal(nextFocus(items, 'b', 'next'), 'a', 'фокус на недоступном — как без фокуса');
  assert.equal(nextFocus([], 'a', 'next'), null);
});

test('клавиши', () => {
  assert.equal(keyToDir('ArrowLeft'), 'left');
  assert.equal(keyToDir('Tab', true), 'prev');
  assert.equal(keyToDir('Enter'), null);
});
