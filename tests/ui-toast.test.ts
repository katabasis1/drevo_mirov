import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ToastQueue } from '../src/ui/model/toast.ts';

test('не больше трёх на экране, остальные ждут и выходят по очереди', () => {
  const q = new ToastQueue({ maxVisible: 3, durationMs: 1000, leaveMs: 200 });
  for (let i = 0; i < 5; i++) q.push({ text: `m${i}` }, 0);
  assert.deepEqual(q.visible().map((t) => t.text), ['m0', 'm1', 'm2']);
  assert.equal(q.pending, 2);
  q.update(1100); // уходят, но ещё на экране
  assert.equal(q.visible().length, 3);
  q.update(1250);
  assert.deepEqual(q.visible().map((t) => t.text), ['m3', 'm4']);
});

test('одинаковые сообщения склеиваются в ×N и продлевают показ', () => {
  const q = new ToastQueue({ durationMs: 1000 });
  q.push({ text: 'Не хватает Живы', key: 'lack', kind: 'warn' }, 0);
  q.push({ text: 'Не хватает Живы', key: 'lack', kind: 'warn' }, 600);
  q.push({ text: 'Не хватает Живы', key: 'lack', kind: 'warn' }, 900);
  const v = q.visible();
  assert.equal(v.length, 1);
  assert.equal(v[0]!.count, 3);
  assert.equal(v[0]!.hideAt, 1900);
  assert.equal(v[0]!.kind, 'warn');
});

test('фазы для анимации и закрытие касанием', () => {
  const q = new ToastQueue({ durationMs: 1000, enterMs: 200, leaveMs: 200 });
  q.push({ text: 'a' }, 0);
  const t = q.visible()[0]!;
  assert.deepEqual(q.phase(t, 100), { phase: 'enter', k: 0.5 });
  assert.deepEqual(q.phase(t, 500), { phase: 'show', k: 1 });
  q.dismiss(t.id, 600);
  assert.deepEqual(q.phase(t, 700), { phase: 'leave', k: 0.5 });
  q.update(801);
  assert.equal(q.visible().length, 0);
});

test('очередь ограничена: старые ожидающие выбрасываются', () => {
  const q = new ToastQueue({ maxVisible: 1, maxQueued: 2 });
  for (let i = 0; i < 6; i++) q.push({ text: `m${i}` }, 0);
  assert.equal(q.pending, 2);
});
