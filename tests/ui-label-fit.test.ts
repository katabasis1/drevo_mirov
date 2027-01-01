import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LABEL_FLOOR, PLATE_CAP, clampScale, fitLabel, plateScale, plateTextRoom, splitInTwo } from '../src/ui/model/label-fit.ts';
import { SEGMENT_GAP, segmentCenter, segmentWidth } from '../src/ui/model/segments.ts';

test('надпись делится на две строки по пробелу ближе к середине', () => {
  assert.equal(splitInTwo('Длинная надпись на кнопке'), 'Длинная надпись\nна кнопке');
  assert.equal(splitInTwo('Upgrade all'), 'Upgrade\nall');
  assert.equal(splitInTwo('Сообщение'), null);
});

test('короткая надпись остаётся в одну строку и не растёт', () => {
  assert.deepEqual(fitLabel({ w: 100, h: 40 }, null, { w: 160, h: 68 }), { lines: 1, scale: 1 });
  // Чуть шире места: ужимается, но не мельче порога — переносить незачем.
  const f = fitLabel({ w: 180, h: 40 }, { w: 100, h: 80 }, { w: 160, h: 68 });
  assert.equal(f.lines, 1);
  assert.ok(Math.abs(f.scale - 160 / 180) < 1e-9);
});

test('длинная надпись переносится, если в две строки она крупнее', () => {
  const f = fitLabel({ w: 480, h: 46 }, { w: 270, h: 92 }, { w: 160, h: 68 });
  assert.equal(f.lines, 2);
  assert.ok(f.scale > 160 / 480);
  // Без пробелов переносить нечего: просто ужимаем.
  assert.deepEqual(fitLabel({ w: 480, h: 46 }, null, { w: 160, h: 68 }), { lines: 1, scale: 160 / 480 });
});

// Доводка интерфейса (UI-fix): перевёрнутый текст, смятые плашки, «МАКС» под резным концом.
const BUTTON_SLICE = [78, 78, 62, 62] as const;

test('масштаб надписи никогда не отрицательный и не больше 1', () => {
  assert.equal(clampScale(-0.7), LABEL_FLOOR);
  assert.equal(clampScale(0), LABEL_FLOOR);
  assert.equal(clampScale(3), 1);
  assert.equal(clampScale(Number.NaN), 1);
});

test('место под надпись на узкой плашке не меньше половины кнопки', () => {
  // Кнопка ×1 шириной 78: раньше место было 78 − 2·43 < 0, и Phaser переворачивал текст.
  for (const w of [40, 60, 78, 100, 160, 320]) {
    for (const h of [36, 52, 76, 96]) {
      const k = plateScale(w, h, BUTTON_SLICE, 2);
      const room = plateTextRoom(w, k, BUTTON_SLICE, 2);
      assert.ok(room >= w * 0.5 - 1e-9, `w=${w} h=${h}: ${room}`);
      assert.ok(room <= w, `w=${w} h=${h}: ${room}`);
    }
  }
});

test('низкая кнопка — уменьшенная копия плашки, а не смятые концы', () => {
  assert.equal(plateScale(300, 96, BUTTON_SLICE, 2), 1);
  const k = plateScale(104, 52, BUTTON_SLICE, 2);
  assert.ok(k < 1 && k > 0.5);
  // Срезы уменьшенной плашки умещаются в кнопку вместе с серединой.
  assert.ok(((BUTTON_SLICE[2] + BUTTON_SLICE[3]) * k) / 2 < 52);
  assert.ok(((BUTTON_SLICE[0] + BUTTON_SLICE[1]) * k) / 2 < 104);
});

test('резной конец не заходит на надпись: отступ не меньше 80 % среза', () => {
  const k = plateScale(104, 52, BUTTON_SLICE, 2);
  const room = plateTextRoom(104, k, BUTTON_SLICE, 2);
  assert.ok((104 - room) / 2 >= (BUTTON_SLICE[0] / 2) * k * PLATE_CAP);
});

test('плашки ×1 / ×10 / МАКС делят ряд поровну и не заходят друг на друга', () => {
  const w = 324;
  const n = 3;
  const sw = segmentWidth(w, n);
  assert.ok(Math.abs(sw * n + SEGMENT_GAP * (n - 1) - w) < 1e-9);
  const left = (i: number): number => segmentCenter(i, w, n) - sw / 2;
  const right = (i: number): number => segmentCenter(i, w, n) + sw / 2;
  assert.ok(Math.abs(left(0) + w / 2) < 1e-9, 'левый край ряда');
  assert.ok(Math.abs(right(n - 1) - w / 2) < 1e-9, 'правый край ряда');
  for (let i = 1; i < n; i++) assert.ok(Math.abs(left(i) - right(i - 1) - SEGMENT_GAP) < 1e-9);
  assert.equal(segmentWidth(10, 3), 0);
  assert.equal(segmentWidth(120, 0), 120);
});
