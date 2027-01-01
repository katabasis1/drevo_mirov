import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TIER_BOX, computeLayout, fitScale, pickDpr, rectInside, rectsOverlap, type Layout, type Rect } from '../src/ui/layout.ts';
import { MAX_CANVAS_PIXELS, MAX_CANVAS_SIDE, MAX_DPR } from '../src/config.ts';

/** Окна из плана проверки скриншотами (CSS-пиксели) и крайние случаи. */
const WINDOWS: readonly [number, number][] = [
  [360, 640], [390, 844], [412, 915], [320, 480], [768, 1024], [600, 600],
  [640, 360], [844, 390], [1024, 768], [1280, 720], [1366, 768], [1920, 1080], [2560, 1080], [3440, 1440], [800, 1280],
];
const SAFE = { top: 47, right: 0, bottom: 34, left: 0 };
const SAFE_LAND = { top: 0, right: 47, bottom: 21, left: 47 };

function regions(l: Layout): Rect[] {
  return [l.topBar, l.tabs, l.panel, ...(l.sidePanel ? [l.sidePanel] : []), l.world];
}

test('короткая сторона = 720 логических единиц, плотность не выше 2', () => {
  for (const [w, h] of WINDOWS) {
    for (const dpr of [1, 1.5, 2, 3, 4]) {
      const l = computeLayout({ cssWidth: w, cssHeight: h, devicePixelRatio: dpr });
      assert.ok(Math.abs(Math.min(l.width, l.height) - 720) < 1e-9, `${w}×${h}`);
      assert.ok(l.dpr <= MAX_DPR);
      assert.ok(l.pxWidth * l.pxHeight <= MAX_CANVAS_PIXELS * 1.001, `${w}×${h}@${dpr}`);
      assert.ok(Math.max(l.pxWidth, l.pxHeight) <= MAX_CANVAS_SIDE + 1);
      if (h > w) assert.equal(l.orientation, 'portrait');
    }
  }
});

test('плотность: 3 → 2, 1.5 остаётся, мусор → 1, огромное окно — меньше 1', () => {
  assert.equal(pickDpr(400, 800, 3), 2);
  assert.equal(pickDpr(400, 800, 1.5), 1.5);
  assert.equal(pickDpr(400, 800, Number.NaN), 1);
  assert.equal(pickDpr(400, 800, 0), 1);
  assert.equal(pickDpr(1920, 1080, 2), 2, 'ровно 3840×2160 — ещё можно');
  assert.ok(pickDpr(2560, 1440, 2) < 2);
  assert.ok(pickDpr(5120, 2880, 1) < 1);
});

test('все области внутри безопасной зоны и не пересекаются', () => {
  for (const [w, h] of WINDOWS) {
    for (const safe of [undefined, SAFE, SAFE_LAND]) {
      const l = computeLayout({ cssWidth: w, cssHeight: h, devicePixelRatio: 2, ...(safe ? { safe } : {}) });
      const rs = regions(l);
      for (const r of rs) {
        assert.ok(r.w >= 0 && r.h >= 0, `${w}×${h}: отрицательный размер`);
        assert.ok(rectInside(r, l.safeRect), `${w}×${h}: ${JSON.stringify(r)} вне безопасной зоны`);
      }
      for (let i = 0; i < rs.length; i++) {
        for (let j = i + 1; j < rs.length; j++) {
          assert.ok(!rectsOverlap(rs[i]!, rs[j]!), `${w}×${h}: области ${i} и ${j} пересекаются`);
        }
      }
    }
  }
});

test('ярус 640×440 в коре (720×520) виден целиком с масштабом не меньше 0,5', () => {
  for (const [w, h] of WINDOWS) {
    // Вырезы бывают только у телефонов (вытянутые окна).
    const phone = Math.max(w, h) / Math.min(w, h) >= 1.6;
    const safe = phone ? (h > w ? SAFE : SAFE_LAND) : undefined;
    const l = computeLayout({ cssWidth: w, cssHeight: h, devicePixelRatio: 2, ...(safe ? { safe } : {}) });
    const k = fitScale(l.world, TIER_BOX.w, TIER_BOX.h);
    assert.ok(k >= 0.5, `${w}×${h}: масштаб яруса ${k.toFixed(2)}`);
  }
});

test('портрет: сверху плашка, снизу вкладки, панель над вкладками', () => {
  const l = computeLayout({ cssWidth: 390, cssHeight: 844, devicePixelRatio: 3, safe: SAFE });
  assert.equal(l.width, 720);
  assert.ok(l.topBar.y >= l.safe.top);
  assert.ok(Math.abs(l.tabs.y + l.tabs.h - (l.height - l.safe.bottom)) < 1e-9);
  assert.ok(Math.abs(l.panel.y + l.panel.h - l.tabs.y) < 1e-9);
  assert.equal(l.sidePanel, null);
});

test('ландшафт: широкий — две панели, почти квадратный — одна', () => {
  const wide = computeLayout({ cssWidth: 1920, cssHeight: 1080, devicePixelRatio: 1, sidePanel: true });
  assert.equal(wide.height, 720);
  assert.ok(wide.sidePanel !== null);
  assert.ok(wide.panel.x < wide.world.x && wide.world.x + wide.world.w <= wide.sidePanel.x);
  const narrow = computeLayout({ cssWidth: 1024, cssHeight: 768, devicePixelRatio: 2, sidePanel: true });
  assert.equal(narrow.sidePanel, null);
});

test('ландшафт без второй панели: место справа не держим, мир до правого края', () => {
  for (const [w, h] of [[1366, 768], [1920, 1080], [2560, 1080]] as const) {
    const l = computeLayout({ cssWidth: w, cssHeight: h, devicePixelRatio: 1 });
    assert.equal(l.sidePanel, null, `${w}×${h}`);
    assert.ok(l.world.x > l.panel.x + l.panel.w, `${w}×${h}: мир правее панели`);
    assert.ok(Math.abs(l.world.x + l.world.w - (l.width - 16)) < 1e-6, `${w}×${h}: мир до правого края`);
    // На ноутбуке мир раньше был 576 единиц из 1280.
    assert.ok(l.world.w > l.width * 0.6, `${w}×${h}: мир ${Math.round(l.world.w)} из ${Math.round(l.width)}`);
  }
});

test('ландшафт: панель кончается над лентой вкладок, а не уходит под неё', () => {
  for (const [w, h] of [[1366, 768], [844, 390], [1024, 768], [2560, 1080]] as const) {
    const l = computeLayout({ cssWidth: w, cssHeight: h, devicePixelRatio: 1 });
    if (l.orientation !== 'landscape') continue;
    const ribbonTop = l.tabs.y + (l.tabs.h - 84) / 2;
    assert.ok(l.panel.y + l.panel.h <= ribbonTop, `${w}×${h}`);
  }
});

test('пиксели холста = CSS × плотность, unit переводит логические единицы в пиксели', () => {
  const l = computeLayout({ cssWidth: 360, cssHeight: 640, devicePixelRatio: 2 });
  assert.equal(l.pxWidth, 720);
  assert.equal(l.pxHeight, 1280);
  assert.equal(l.unit, 1);
  const pc = computeLayout({ cssWidth: 1280, cssHeight: 720, devicePixelRatio: 1 });
  assert.equal(pc.unit, 1);
  assert.equal(pc.width, 1280);
});

test('мусорные размеры и отступы не ломают раскладку', () => {
  const l = computeLayout({
    cssWidth: 0,
    cssHeight: Number.NaN,
    devicePixelRatio: -1,
    safe: { top: 9999, right: -5, bottom: Number.NaN, left: 0 },
  });
  assert.ok(l.pxWidth >= 1 && l.pxHeight >= 1);
  assert.ok(l.safe.top <= l.height / 3);
  assert.equal(l.safe.right, 0);
  assert.equal(l.safe.bottom, 0);
});

test('квадратное окно: раскладка, где ярус крупнее', () => {
  const sq = computeLayout({ cssWidth: 700, cssHeight: 700, devicePixelRatio: 1 });
  assert.equal(sq.orientation, 'portrait');
  const pc = computeLayout({ cssWidth: 1280, cssHeight: 800, devicePixelRatio: 1 });
  assert.equal(pc.orientation, 'landscape');
});
