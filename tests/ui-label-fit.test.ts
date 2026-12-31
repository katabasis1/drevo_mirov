import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitLabel, splitInTwo } from '../src/ui/model/label-fit.ts';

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
