import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getLocale, setLocale, t, TABLES } from '../src/i18n/index.ts';
import { EN } from '../src/i18n/en.ts';
import { RU } from '../src/i18n/ru.ts';
import { LANGS } from '../src/platform/lang.ts';

const vars = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).toSorted();

test('у каждого языка из LANGS есть таблица', () => {
  for (const l of LANGS) assert.ok(TABLES[l], l);
});

test('ru и en: одни и те же ключи', () => {
  const ru = Object.keys(RU).toSorted();
  const en = Object.keys(EN).toSorted();
  assert.deepEqual(
    ru.filter((k) => !(k in EN)),
    [],
    'нет в en',
  );
  assert.deepEqual(
    en.filter((k) => !(k in RU)),
    [],
    'нет в ru',
  );
});

test('ru и en: одинаковые подстановки {v}, нет пустых строк', () => {
  for (const [k, ru] of Object.entries(RU)) {
    const en = EN[k]!;
    assert.deepEqual(vars(en), vars(ru), k);
    assert.ok(ru.trim() && en.trim(), `пусто: ${k}`);
  }
});

test('en: без кириллицы, без длинного тире и «ёлочек» (навык humanizer)', () => {
  for (const [k, s] of Object.entries(EN)) {
    assert.ok(!/[А-Яа-яЁё]/.test(s), `кириллица в ${k}`);
    assert.ok(!/[—«»“”]/.test(s), `тире или кавычки в ${k}: ${s}`);
  }
});

test('ru: без латиницы внутри слов и без «машинных» кавычек', () => {
  for (const [k, s] of Object.entries(RU)) {
    assert.ok(!/[А-Яа-яЁё][A-Za-z]|[A-Za-z][А-Яа-яЁё]/.test(s), `смешение алфавитов в ${k}`);
    assert.ok(!/["“”]/.test(s), `кавычки не «ёлочки» в ${k}`);
  }
});

test('setLocale переключает язык, t() подставляет переменные, пропуск виден ключом', () => {
  assert.equal(getLocale(), 'ru');
  setLocale('en');
  assert.equal(getLocale(), 'en');
  assert.equal(t('ui.tab.tree'), 'Tree');
  assert.equal(t('upg.roj.desc', { v: '×2' }), 'Fireflies give ×2 Zhiva.');
  assert.equal(t('no.such.key'), 'no.such.key');
  setLocale('ru');
  assert.equal(t('ui.tab.tree'), 'Древо');
  assert.equal(t('job.heart.desc', { v: '+10%' }), 'Греют Сердце: Жива +10%.');
});
