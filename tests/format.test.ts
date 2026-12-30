import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatClock, formatDuration, formatNum } from '../src/core/format.ts';
import { num } from '../src/core/num.ts';

const NB = '\u00a0';

test('малые числа', () => {
  assert.equal(formatNum(0), '0');
  assert.equal(formatNum(7), '7');
  assert.equal(formatNum(2.5), '2,5');
  assert.equal(formatNum(2.5, { locale: 'en' }), '2.5');
  assert.equal(formatNum(1.159), '1,15');
  assert.equal(formatNum(1.15), '1,15');
  assert.equal(formatNum(42.37), '42,3');
  assert.equal(formatNum(999.9), '999');
  assert.equal(formatNum(7.9, { integer: true }), '7');
  assert.equal(formatNum(-3), '\u22123');
});

test('по умолчанию K, M, B, T с запятой в русском; усечение, а не округление', () => {
  assert.equal(formatNum(1000), '1K');
  assert.equal(formatNum(1999), '1,99K');
  assert.equal(formatNum(12_345), '12,3K');
  assert.equal(formatNum(999_999), '999K');
  assert.equal(formatNum(num('2.71e12')), '2,71T');
});

test('слова для русского по настройке', () => {
  const w = { notation: 'words' } as const;
  assert.equal(formatNum(1000, w), `1${NB}тыс.`);
  assert.equal(formatNum(1_500_000, w), `1,5${NB}млн`);
  assert.equal(formatNum(num('2.71e12'), w), `2,71${NB}трлн`);
  assert.equal(formatNum(num('1e36'), w), '1aa', 'после «дцлн» — буквы, без пробела');
});

test('короткая запись и буквенные порядки', () => {
  assert.equal(formatNum(1234, { locale: 'en' }), '1.23K');
  assert.equal(formatNum(num('4.5e9'), { locale: 'en' }), '4.5B');
  assert.equal(formatNum(num('1e36'), { locale: 'en' }), '1aa');
  assert.equal(formatNum(num('3.3e40'), { locale: 'en' }), '33ab');
  assert.equal(formatNum(num('1e36')), '1aa');
  assert.equal(formatNum(num('1.5e1234567')), '1,5e1234567', 'за буквами — экспонента');
});

test('научная запись', () => {
  assert.equal(formatNum(num('1.2345e45'), { notation: 'sci' }), '1,23e45');
  assert.equal(formatNum(1234, { notation: 'sci', locale: 'en' }), '1.23e3');
});

test('длительность и таймер', () => {
  assert.equal(formatDuration(45), `45${NB}с`);
  assert.equal(formatDuration(725), `12${NB}мин 05${NB}с`);
  assert.equal(formatDuration(7500), `2${NB}ч 05${NB}мин`);
  assert.equal(formatDuration(3 * 86400 + 4 * 3600 + 59), `3${NB}д 4${NB}ч`);
  assert.equal(formatDuration(7500, 'en'), '2h 05m');
  assert.equal(formatDuration(-5), `0${NB}с`);
  assert.equal(formatClock(309), '05:09');
  assert.equal(formatClock(3909), '1:05:09');
  assert.equal(formatClock(0.2), '00:01');
});
