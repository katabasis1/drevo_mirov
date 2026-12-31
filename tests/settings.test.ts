import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MemoryStorage, type KeyValueStorage } from '../src/save/storage.ts';
import { SETTINGS_KEY, SettingsStore, defaultSettings, parseSettings, patchSettings, serializeSettings } from '../src/settings/settings.ts';

test('по умолчанию: звук и музыка включены, покупка ×1; «меньше движения» — без тряски и вспышек', () => {
  const s = defaultSettings();
  assert.equal(s.sound.sound, true);
  assert.equal(s.sound.music, true);
  assert.equal(s.buyMode, 1);
  assert.equal(s.juice.shake, true);
  const calm = defaultSettings(true);
  assert.equal(calm.juice.shake, false);
  assert.equal(calm.juice.flash, false);
});

test('запись и чтение возвращают то же самое', () => {
  const s = patchSettings(defaultSettings(), { sound: { music: false, sfxVolume: 0.3 }, juice: { quality: 'medium', vibration: false }, buyMode: 'max' });
  assert.deepEqual(parseSettings(serializeSettings(s)), s);
});

test('чтение терпит мусор: битый JSON, null, массив, чужие типы — по умолчанию', () => {
  const d = defaultSettings();
  for (const raw of [null, '', '{', 'null', '[]', '42', '"текст"']) assert.deepEqual(parseSettings(raw), d, String(raw));
  const s = parseSettings(JSON.stringify({ sound: { sound: 'да', musicVolume: 'громко', sfxVolume: 7 }, juice: { quality: 'ultra', shake: 0 }, buyMode: 100 }));
  assert.equal(s.sound.sound, true);
  assert.equal(s.sound.musicVolume, d.sound.musicVolume);
  assert.equal(s.sound.sfxVolume, 1); // за краем — к краю
  assert.equal(s.juice.quality, 'high');
  assert.equal(s.juice.shake, true);
  assert.equal(s.buyMode, 1);
});

test('годные поля берём, даже если рядом негодные или незнакомые (старая и новая версии)', () => {
  const s = parseSettings(JSON.stringify({ v: 99, sound: { music: false, eq: 'bass' }, juice: { flash: false }, buyMode: 10, theme: 'dark' }));
  assert.equal(s.sound.music, false);
  assert.equal(s.juice.flash, false);
  assert.equal(s.buyMode, 10);
  assert.equal(s.sound.sound, true);
});

test('patchSettings: меняет только указанное, негодное отбрасывает', () => {
  const d = defaultSettings();
  const s = patchSettings(d, { sound: { musicVolume: -3 } });
  assert.equal(s.sound.musicVolume, 0);
  assert.deepEqual(s.juice, d.juice);
  const bad = patchSettings(s, { buyMode: 5 as never, juice: { quality: 'max' as never } });
  assert.equal(bad.buyMode, 1);
  assert.equal(bad.juice.quality, 'high');
});

test('SettingsStore: сохраняет сразу, следующий запуск читает то же; сброс прогресса не трогает', () => {
  const storage = new MemoryStorage();
  const a = new SettingsStore(storage);
  const seen: string[] = [];
  a.onChange((s, prev) => seen.push(`${String(prev.buyMode)}→${String(s.buyMode)}`));
  a.update({ buyMode: 10 });
  a.update({ buyMode: 10 }); // без изменений — без записи и без события
  a.update({ sound: { sound: false } });
  assert.deepEqual(seen, ['1→10', '10→10']);
  storage.removeItem('drevo-mirov.save'); // сброс прогресса
  const b = new SettingsStore(storage);
  assert.equal(b.get().buyMode, 10);
  assert.equal(b.get().sound.sound, false);
  assert.ok(storage.getItem(SETTINGS_KEY));
});

test('SettingsStore: хранилище не пишет и не читает — настройки живут в памяти, игра не падает', () => {
  const broken: KeyValueStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
    removeItem: () => undefined,
  };
  const st = new SettingsStore(broken);
  assert.equal(st.persisted, false);
  assert.equal(st.update({ juice: { shake: false } }).juice.shake, false);
  assert.equal(st.get().juice.shake, false);
  assert.equal(st.persisted, false);
});
