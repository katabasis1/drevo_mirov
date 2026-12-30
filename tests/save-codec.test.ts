import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createState, gain } from '../src/core/state.ts';
import {
  base64url,
  decodeSave,
  encodeSave,
  exportString,
  fnv1a,
  fromBase64url,
  importString,
  utf8Decode,
  utf8Encode,
} from '../src/save/codec.ts';
import { SaveError } from '../src/save/errors.ts';
import { toSaveData } from '../src/save/schema.ts';

const code = (c: string) => (e: unknown) => e instanceof SaveError && e.code === c;

function sample() {
  const s = createState(1_000);
  gain(s, 'zhiva', '3.5e18');
  s.flags['сказ.прочитан'] = true;
  s.flags['emoji🌳'] = true;
  s.levels['svetlyachok'] = 4;
  return s;
}

test('запись и чтение конверта', () => {
  const text = encodeSave(sample(), 123_456);
  const l = decodeSave(text);
  assert.equal(l.savedAt, 123_456);
  assert.equal(l.fromVersion, 1);
  assert.deepEqual(l.issues, []);
  assert.deepEqual(toSaveData(l.state), toSaveData(sample()));
});

test('испорченная запись: не JSON, обрезана, чужая игра, подмена данных', () => {
  const text = encodeSave(sample(), 1);
  assert.throws(() => decodeSave(''), code('format'));
  assert.throws(() => decodeSave('{"game":"drevo-mirov"'), code('format'));
  assert.throws(() => decodeSave(text.slice(0, text.length - 5)), code('format'));
  assert.throws(() => decodeSave(text.replace('drevo-mirov', 'tower')), code('format'));
  assert.throws(() => decodeSave(text.replace('"svetlyachok":4', '"svetlyachok":400')), code('checksum'));
  assert.throws(() => decodeSave(text.replace(/"sum":"[0-9a-f]+"/, '"sum":5')), code('format'));
});

test('сохранение из будущей версии не читается', () => {
  const data = { ...toSaveData(sample()), version: 99 };
  const json = JSON.stringify(data);
  const text = `{"game":"drevo-mirov","savedAt":1,"sum":"${fnv1a(json)}","data":${json}}`;
  assert.throws(() => decodeSave(text), code('future'));
});

test('строка экспорта: туда и обратно, пробелы и переносы не мешают', () => {
  const s = exportString(sample(), 777);
  assert.match(s, /^DREVO1\.[A-Za-z0-9_-]+$/);
  const wrapped = s.replace(/(.{60})/g, '$1\n  ');
  const l = importString(wrapped);
  assert.equal(l.savedAt, 777);
  assert.equal(l.state.flags['emoji🌳'], true);
  assert.deepEqual(toSaveData(l.state), toSaveData(sample()));
});

test('испорченная строка экспорта', () => {
  const s = exportString(sample(), 1);
  assert.throws(() => importString('hello'), code('format'));
  assert.throws(() => importString(s.slice(0, -10)), (e: unknown) => e instanceof SaveError);
  assert.throws(() => importString(s.slice(0, 20) + '*' + s.slice(21)), code('format'));
  // Порча одного знака в середине ловится суммой или разбором.
  const i = Math.floor(s.length / 2);
  const flipped = s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
  assert.throws(() => importString(flipped), (e: unknown) => e instanceof SaveError);
});

test('UTF-8 и base64url совпадают с эталоном Node', () => {
  // [строка, байты UTF-8 в hex, base64url] — получены из Buffer в Node.
  const vectors: [string, string, string][] = [
    ['', '', ''],
    ['a', '61', 'YQ'],
    ['ab', '6162', 'YWI'],
    ['abc', '616263', 'YWJj'],
    ['Древо', 'd094d180d0b5d0b2d0be', '0JTRgNC10LLQvg'],
    ['🌳 и ёж', 'f09f8cb320d0b820d191d0b6', '8J-MsyDQuCDRkdC2'],
    ['\u0000\u07ff\uffff', '00dfbfefbfbf', 'AN-_77-_'],
  ];
  const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  for (const [str, h, b64] of vectors) {
    const bytes = utf8Encode(str);
    assert.equal(hex(bytes), h, str);
    assert.equal(utf8Decode(bytes), str);
    assert.equal(base64url(bytes), b64, str);
    assert.equal(hex(fromBase64url(b64)), h);
  }
  assert.throws(() => utf8Decode(Uint8Array.from([0xd0])));
  assert.throws(() => utf8Decode(Uint8Array.from([0x80])));
  assert.throws(() => fromBase64url('abcde'));
});

test('FNV-1a: известные значения', () => {
  assert.equal(fnv1a(''), '811c9dc5');
  assert.equal(fnv1a('a'), 'e40c292c');
  assert.equal(fnv1a('foobar'), 'bf9cf968');
});
