import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { createZip, crc32 } from '../../tools/zip.ts';

test('crc32 совпадает с эталоном', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('zip: файл читается обратно из локального заголовка', () => {
  const text = 'Древо миров '.repeat(50);
  const zip = Buffer.from(createZip([{ name: 'папка/файл.txt', data: Buffer.from(text) }]));
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  const method = zip.readUInt16LE(8);
  const compSize = zip.readUInt32LE(18);
  const nameLen = zip.readUInt16LE(26);
  assert.equal(zip.subarray(30, 30 + nameLen).toString('utf8'), 'папка/файл.txt');
  const body = zip.subarray(30 + nameLen, 30 + nameLen + compSize);
  const out = method === 8 ? inflateRawSync(body) : body;
  assert.equal(out.toString('utf8'), text);
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
});
