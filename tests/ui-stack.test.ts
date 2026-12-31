import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScreenStack } from '../src/ui/model/stack.ts';

test('стек: ввод получает только то, что над последним модальным окном', () => {
  const s = new ScreenStack();
  assert.ok(s.isActive(null), 'основной экран активен без окон');
  s.push({ id: 'shop', modal: true }, 'tab-shop');
  assert.equal(s.top, 'shop');
  assert.equal(s.isActive(null), false);
  s.push({ id: 'toast', modal: false });
  assert.ok(s.isActive('shop') && s.isActive('toast'));
  s.push({ id: 'confirm', modal: true }, 'buy-1');
  assert.equal(s.isActive('shop'), false);
  assert.ok(s.isActive('confirm'));
  assert.ok(s.blocked);
});

test('закрытие возвращает фокус, сохранённый у слоя под окном', () => {
  const s = new ScreenStack();
  s.push({ id: 'shop', modal: true }, 'tab-shop');
  s.push({ id: 'confirm', modal: true }, 'buy-1');
  assert.equal(s.pop(), 'buy-1');
  assert.equal(s.top, 'shop');
  assert.equal(s.pop(), null); // фокус основного экрана хранит сам экран
  assert.equal(s.size, 0);
});

test('назад: слой может отказаться; повторный push поднимает слой без дубля', () => {
  const s = new ScreenStack();
  let allow = false;
  s.push({ id: 'buying', modal: true, onBack: () => allow });
  assert.equal(s.back(), false);
  assert.equal(s.top, 'buying');
  allow = true;
  assert.equal(s.back(), true);
  assert.equal(s.size, 0);
  assert.equal(s.back(), false, 'закрывать нечего');
  s.push({ id: 'a', modal: true });
  s.push({ id: 'b', modal: true });
  s.push({ id: 'a', modal: true });
  assert.equal(s.size, 2);
  assert.equal(s.top, 'a');
});

test('закрытие слоя из середины и подписка на смену верхнего', () => {
  const s = new ScreenStack();
  const tops: (string | null)[] = [];
  const off = s.onChange((t) => tops.push(t));
  s.push({ id: 'a', modal: true });
  s.push({ id: 'b', modal: false });
  assert.equal(s.pop('a'), null);
  assert.equal(s.top, 'b');
  off();
  s.clear();
  assert.deepEqual(tops, ['a', 'b', 'b']);
});
