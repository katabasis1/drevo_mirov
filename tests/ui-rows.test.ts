import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RowLayout } from '../src/ui/model/rows.ts';

function make(): RowLayout {
  const r = new RowLayout({ gap: 10, padTop: 20, padBottom: 30 });
  for (const h of [100, 50, 100, 80]) r.add(h);
  return r;
}

test('строки идут подряд с промежутками и отступами', () => {
  const r = make();
  assert.deepEqual(r.span(0), { top: 20, bottom: 120 });
  assert.deepEqual(r.span(1), { top: 130, bottom: 180 });
  assert.deepEqual(r.span(3), { top: 300, bottom: 380 });
  assert.equal(r.contentHeight, 410);
  assert.equal(new RowLayout({ padTop: 5, padBottom: 7 }).contentHeight, 12);
});

test('видимые строки: частично попавшие тоже считаются', () => {
  const r = make();
  assert.deepEqual(r.visible(0, 125), [0, 0]);
  assert.deepEqual(r.visible(0, 135), [0, 1]);
  assert.deepEqual(r.visible(119, 12), [0, 1]);
  assert.deepEqual(r.visible(185, 120), [2, 3]);
  assert.equal(r.visible(1000, 100), null);
  assert.deepEqual(r.visible(-50, 80), [0, 0]);
  assert.equal(r.visible(-50, 40), null);
  // Запас: строка чуть ниже окна уже считается видимой (успеет появиться при прокрутке).
  assert.deepEqual(r.visible(0, 100, 40), [0, 1]);
  assert.equal(new RowLayout().visible(0, 100), null);
});

test('смена высоты сдвигает строки ниже', () => {
  const r = make();
  r.setHeight(1, 150);
  assert.deepEqual(r.span(2), { top: 290, bottom: 390 });
  assert.equal(r.contentHeight, 510);
  r.setHeight(9, 10);
  r.setHeight(0, Number.NaN);
  assert.deepEqual(r.span(0), { top: 20, bottom: 20 });
});

test('строка под точкой', () => {
  const r = make();
  assert.equal(r.rowAt(25), 0);
  assert.equal(r.rowAt(125), -1);
  assert.equal(r.rowAt(140), 1);
  assert.equal(r.rowAt(5), -1);
  assert.equal(r.rowAt(379), 3);
  assert.equal(r.rowAt(380), -1);
});

test('на тысяче строк видимые ищутся верно', () => {
  const r = new RowLayout({ gap: 4 });
  for (let i = 0; i < 1000; i++) r.add(60 + (i % 3) * 10);
  const range = r.visible(30_000, 800);
  assert.ok(range);
  const [a, b] = range;
  assert.ok(r.span(a).bottom > 30_000 && (a === 0 || r.span(a - 1).bottom <= 30_000));
  assert.ok(r.span(b).top < 30_800 && (b === 999 || r.span(b + 1).top >= 30_800));
});
