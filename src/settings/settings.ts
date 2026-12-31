/**
 * Настройки игрока (S3.4): звук, «сочность» и режим покупки. Без Phaser и браузера.
 *
 * Хранятся отдельно от сохранения игры, под своим ключом. Это настройки устройства: громкость
 * на телефоне и на ноутбуке разная, а облачное сохранение (S8.1) переносит прогресс, не их.
 * Сброс прогресса настройки не трогает.
 *
 * Чтение терпит что угодно: битый JSON, старые и чужие поля, громкость 7 или «громко». Что
 * годится — берём, остальное по умолчанию. Настройки не стоят того, чтобы из-за них не
 * запустилась игра.
 */
import type { SoundSettings } from '../audio/model/mix.ts';
import { defaultSoundSettings } from '../audio/model/mix.ts';
import type { BuyMode } from '../core/economy.ts';
import type { FxQuality, JuiceSettings } from '../fx/model/settings.ts';
import { defaultJuiceSettings } from '../fx/model/settings.ts';
import type { KeyValueStorage } from '../save/storage.ts';

export const SETTINGS_KEY = 'drevo-mirov.settings';
export const SETTINGS_VERSION = 1;

export interface PlayerSettings {
  readonly sound: Readonly<SoundSettings>;
  readonly juice: Readonly<JuiceSettings>;
  readonly buyMode: BuyMode;
}

export interface SettingsPatch {
  readonly sound?: Partial<SoundSettings>;
  readonly juice?: Partial<JuiceSettings>;
  readonly buyMode?: BuyMode;
}

const BUY_MODES: readonly BuyMode[] = [1, 10, 'max'];
const QUALITIES: readonly FxQuality[] = ['high', 'medium', 'off'];

/** По умолчанию. `reducedMotion` — система просит меньше движения: без тряски и вспышек. */
export function defaultSettings(reducedMotion = false): PlayerSettings {
  return { sound: defaultSoundSettings(), juice: defaultJuiceSettings(reducedMotion), buyMode: 1 };
}

type Loose = Record<string, unknown>;

function isObject(v: unknown): v is Loose {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/** Громкость (положение ползунка) 0…1; не число — по умолчанию, за краями — к краю. */
function volume(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
}

function oneOf<T>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

function soundFrom(v: unknown, base: SoundSettings): SoundSettings {
  const o: Loose = isObject(v) ? v : {};
  return {
    sound: bool(o.sound, base.sound),
    music: bool(o.music, base.music),
    sfxVolume: volume(o.sfxVolume, base.sfxVolume),
    musicVolume: volume(o.musicVolume, base.musicVolume),
  };
}

function juiceFrom(v: unknown, base: JuiceSettings): JuiceSettings {
  const o: Loose = isObject(v) ? v : {};
  return {
    shake: bool(o.shake, base.shake),
    vibration: bool(o.vibration, base.vibration),
    flash: bool(o.flash, base.flash),
    quality: oneOf(o.quality, QUALITIES, base.quality),
  };
}

/** Привести что угодно к настройкам поверх `base`: годное берём, негодное — из `base`. */
export function normalizeSettings(v: unknown, base: PlayerSettings): PlayerSettings {
  const o: Loose = isObject(v) ? v : {};
  return {
    sound: soundFrom(o.sound, base.sound),
    juice: juiceFrom(o.juice, base.juice),
    buyMode: oneOf(o.buyMode, BUY_MODES, base.buyMode),
  };
}

/** Прочитать строку из хранилища. `null`, битый JSON, чужая версия — по умолчанию. */
export function parseSettings(raw: string | null, reducedMotion = false): PlayerSettings {
  const base = defaultSettings(reducedMotion);
  if (raw === null) return base;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return base;
  }
  // Версия новее нашей — значит, игру откатили. Поля читаем, как умеем: лучше, чем сбросить всё.
  return normalizeSettings(data, base);
}

export function serializeSettings(s: PlayerSettings): string {
  return JSON.stringify({ v: SETTINGS_VERSION, sound: s.sound, juice: s.juice, buyMode: s.buyMode });
}

/** Изменить часть настроек. Негодные значения в `patch` отбрасываются. */
export function patchSettings(s: PlayerSettings, patch: SettingsPatch): PlayerSettings {
  return normalizeSettings({ sound: { ...s.sound, ...patch.sound }, juice: { ...s.juice, ...patch.juice }, buyMode: patch.buyMode ?? s.buyMode }, s);
}

export type SettingsListener = (s: PlayerSettings, prev: PlayerSettings) => void;

/**
 * Настройки в хранилище: прочитать один раз, менять через `update`, слушать через `onChange`.
 * Запись — сразу при изменении: настройки меняют редко, а потерять их обиднее, чем 1 мс.
 * Если хранилище не пишет (приватный режим, переполнено), настройки живут до закрытия вкладки.
 */
export class SettingsStore {
  private current: PlayerSettings;
  private readonly storage: KeyValueStorage;
  private readonly listeners = new Set<SettingsListener>();
  /** Последняя запись удалась. */
  persisted = true;

  constructor(storage: KeyValueStorage, reducedMotion = false) {
    this.storage = storage;
    let raw: string | null = null;
    try {
      raw = storage.getItem(SETTINGS_KEY);
    } catch {
      this.persisted = false;
    }
    this.current = parseSettings(raw, reducedMotion);
  }

  get(): PlayerSettings {
    return this.current;
  }

  update(patch: SettingsPatch): PlayerSettings {
    const prev = this.current;
    const next = patchSettings(prev, patch);
    if (serializeSettings(next) === serializeSettings(prev)) return prev;
    this.current = next;
    try {
      this.storage.setItem(SETTINGS_KEY, serializeSettings(next));
      this.persisted = true;
    } catch {
      this.persisted = false;
    }
    for (const fn of this.listeners) fn(next, prev);
    return next;
  }

  /** Подписка; возвращает отписку. Сразу не зовётся: текущие настройки — `get()`. */
  onChange(fn: SettingsListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
