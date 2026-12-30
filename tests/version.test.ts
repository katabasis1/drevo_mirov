import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAME_VERSION, SAVE_VERSION } from '../src/core/version.ts';

test('версия игры в формате x.y.z, версия сохранения — целое ≥ 1', () => {
  assert.match(GAME_VERSION, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isInteger(SAVE_VERSION) && SAVE_VERSION >= 1);
});
