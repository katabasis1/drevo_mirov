/**
 * Страж темпа (S2.4.c): «обычный» бот проходит ярусы 1–3 в коридорах из плана.
 * Если тест упал после правки чисел — прогнать `node tools/balance/pace.ts normal -v` и подогнать.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PACE_TARGETS, PROFILES, runPace } from '../tools/balance/bot.ts';
import { cloneState, createState, gain, getRes } from '../src/core/state.ts';

test('cloneState: копия независима от оригинала', () => {
  const a = createState(0);
  a.levels.svetlyachok = 3;
  a.plots.push({ crop: 'zemlyanika', plantedAt: 5 });
  const b = cloneState(a);
  gain(b, 'zhiva', 100);
  b.levels.svetlyachok = 7;
  b.plots[0]!.crop = null;
  b.assign.scribe = 2;
  assert.equal(getRes(a, 'zhiva').toNumber(), 0);
  assert.equal(a.levels.svetlyachok, 3);
  assert.equal(a.plots[0]!.crop, 'zemlyanika');
  assert.equal(a.assign.scribe, undefined);
});

test('темп: обычный игрок укладывается в цели плана до яруса 3', () => {
  const r = runPace(PROFILES.normal, { stopAt: 'tier3', maxSeconds: 30 * 60 });
  for (const tgt of PACE_TARGETS) {
    if (tgt.id === 'tier4_ready') continue; // прогноз: ярус 4 появится в S6, проверяет CLI
    const t = r.milestones[tgt.id];
    assert.ok(t !== undefined, `${tgt.title}: не наступило`);
    assert.ok(t >= tgt.min && t <= tgt.max, `${tgt.title}: ${t} с, цель ${tgt.min}–${tgt.max} с`);
  }
});

test('темп: активный игрок быстрее ленивого, но не в разы', () => {
  const fast = runPace(PROFILES.active, { stopAt: 'tier3', maxSeconds: 30 * 60 }).milestones.tier3!;
  const slow = runPace(PROFILES.lazy, { stopAt: 'tier3', maxSeconds: 40 * 60 }).milestones.tier3!;
  assert.ok(fast < slow, `активный ${fast} с, ленивый ${slow} с`);
  assert.ok(slow / fast < 1.6, `разрыв ${(slow / fast).toFixed(2)}× — касания решают слишком много`);
});
