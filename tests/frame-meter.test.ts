import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FrameMeter } from '../src/debug/frame-meter.ts';

test('FrameMeter: FPS по последней секунде, худший кадр, старые кадры забываются', () => {
  const m = new FrameMeter(1000);
  assert.equal(m.read(), null);
  for (let t = 0; t <= 2000; t += 100) m.frame(t);
  let r = m.read()!;
  assert.equal(Math.round(r.fps), 10);
  assert.equal(r.maxMs, 100);
  m.frame(2400);
  r = m.read()!;
  assert.equal(r.maxMs, 400);
  // 5 кадров по 300 мс — окно сдвигается, остаются только они.
  for (let t = 2700; t <= 3900; t += 300) m.frame(t);
  r = m.read()!;
  assert.ok(Math.abs(r.avgMs - 300) < 1e-9, String(r.avgMs));
});
