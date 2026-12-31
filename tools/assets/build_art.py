"""
Нарезка рисованных листов в ассеты игры (S3.2).

  python3 tools/assets/build_art.py [папка_исходников]

Исходники — сгенерированные листы в поде: /files/pod/art/raw (по умолчанию). Результат:
  public/assets/ui/*.png     — интерфейс (ключи совпадают с TEX/iconTex в src/ui/kit/textures.ts)
  public/assets/world/*      — фон, кора ярусов, интерьеры, крона, корни
  src/art/manifest.ts        — список файлов и размеры нарезки (генерируется, не править руками)

Пурпурный фон листов становится прозрачностью (tools/assets/keying.py). Рамки собираются так,
чтобы орнамент углов не растягивался: середины кромок без ромбов, лента обрезана по повтору узора.
"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageFilter
sys.path.insert(0, os.path.dirname(__file__))
from keying import key_magenta, components, trim

RAW = sys.argv[1] if len(sys.argv) > 1 else '/files/pod/art/raw'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
UI = os.path.join(ROOT, 'public', 'assets', 'ui')
WORLD = os.path.join(ROOT, 'public', 'assets', 'world')
os.makedirs(UI, exist_ok=True)
os.makedirs(WORLD, exist_ok=True)

manifest = {'ui': {}, 'world': {}, 'slice': {}, 'geom': {}}
_cache = {}

def keyed(name):
    if name not in _cache:
        im = Image.open(os.path.join(RAW, name))
        _cache[name] = im.convert('RGBA') if (im.mode == 'RGBA' and np.asarray(im)[..., 3].min() < 250) else key_magenta(im)
    return _cache[name]

def save_ui(key, im):
    # WebP с прозрачностью: в 3–5 раз меньше PNG при той же картинке.
    path = os.path.join(UI, key + '.webp')
    im.save(path, quality=92, method=6, alpha_quality=100)
    manifest['ui'][key] = 'assets/ui/' + key + '.webp'
    return im

def save_world(key, im, fmt='webp', q=88):
    path = os.path.join(WORLD, f'{key}.{fmt}')
    if fmt == 'jpg':
        im.convert('RGB').save(path, quality=q, optimize=True, progressive=True)
    else:
        im.save(path, quality=q, method=6)
    manifest['world'][key] = f'assets/world/{key}.{fmt}'
    return im

def fit(im, w, h, pad=0):
    """Вписать в квадрат/прямоугольник w×h по центру, сохраняя пропорции."""
    im = trim(im, 0)
    k = min((w - 2 * pad) / im.width, (h - 2 * pad) / im.height)
    im2 = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    out.alpha_composite(im2, ((w - im2.width) // 2, (h - im2.height) // 2))
    return out, k

def scale(im, k):
    return im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)

def by_grid(sheet, cols, rows):
    """Спрайты листа, разложенные по сетке cols×rows: {(row, col): картинка}."""
    out = {}
    cw, ch = sheet.width / cols, sheet.height / rows
    for b in components(sheet):
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        out[(int(cy // ch), int(cx // cw))] = trim(sheet.crop(b), 2)
    return out

def desaturate(im, amount=0.85, dark=0.92):
    a = np.asarray(im).astype(np.float32)
    rgb = a[..., :3]
    lum = (rgb * [0.3, 0.59, 0.11]).sum(axis=2, keepdims=True)
    rgb = (rgb * (1 - amount) + lum * amount) * dark
    a[..., :3] = np.clip(rgb, 0, 255)
    return Image.fromarray(a.astype(np.uint8), 'RGBA')

# ——— Панель: рамка с розетками ———
panel = trim(keyed('ui_panel_raw.png'), 0)
pa = np.asarray(panel).copy()
H, W = pa.shape[:2]
cx, cy = W // 2, H // 2
band = 150  # толщина зоны кромки в исходнике (с запасом)
# Ромбы на серединах кромок закрываем чистым куском той же кромки.
pa[:band, cx - 70:cx + 70] = pa[:band, cx - 330:cx - 190]
pa[H - band:, cx - 70:cx + 70] = pa[H - band:, cx - 330:cx - 190]
pa[cy - 70:cy + 70, :band] = pa[cy - 330:cy - 190, :band]
pa[cy - 70:cy + 70, W - band:] = pa[cy - 330:cy - 190, W - band:]
panel = scale(Image.fromarray(pa, 'RGBA'), 0.5)
save_ui('ui-panel', panel)
manifest['slice']['panel'] = [96, 96, 96, 96]
manifest['geom']['panelInset'] = round(48)  # где начинается пергамент, px текстуры

# ——— Карточки строк ———
cards = keyed('ui_cards_mag.png')
cb = components(cards)
cb.sort(key=lambda b: b[1])
save_ui('ui-card', trim(cards.crop(cb[0]), 1))
save_ui('ui-card-hi', trim(cards.crop(cb[1]), 1))
manifest['slice']['card'] = [44, 44, 44, 44]

# ——— Кнопки и полосы ———
btn = keyed('ui_buttons_mag.png')
bb = sorted(components(btn), key=lambda b: b[1])
names = ['buy', 'primary', 'secondary', 'teal']
bimg = {}
for n, b in zip(names, bb[:4]):
    im = trim(btn.crop(b), 1)
    bimg[n] = scale(im, 176 / im.height)
for n in ['buy', 'primary', 'secondary']:
    save_ui('ui-btn-' + n, bimg[n])
save_ui('ui-btn-disabled', desaturate(bimg['buy']))
save_ui('ui-btn-teal', bimg['teal'])
manifest['slice']['button'] = [78, 78, 62, 62]
track = trim(btn.crop(bb[4]), 1)
fill = trim(btn.crop(bb[5]), 1)
save_ui('ui-bar-track', scale(track, 52 / track.height))
save_ui('ui-bar-fill', scale(fill, 52 / fill.height))
manifest['slice']['bar'] = [28, 28, 0, 0]

# ——— Лента и плашка ———
strips = keyed('ui_strips_raw.png')
sb = sorted(components(strips), key=lambda b: b[1])
plate = trim(strips.crop(sb[0]), 1)
plate = scale(plate, 144 / plate.height)
save_ui('ui-plate', plate)
manifest['slice']['plate'] = [108, 108, 40, 40]
rib = trim(strips.crop(sb[1]), 0)
ra = np.asarray(rib)[:, :, :3].astype(np.float32)
x0 = 30
best = max(range(1100, 1150), key=lambda L: -np.abs(ra[:, x0:x0 + 60] - ra[:, x0 + L:x0 + L + 60]).mean() if x0 + L + 60 < ra.shape[1] else -1e9)
rib = rib.crop((x0, 0, x0 + best, rib.height))
rib = rib.resize((round(rib.width * 128 / rib.height), 128), Image.LANCZOS)
save_ui('ui-ribbon', rib)
manifest['slice']['ribbon'] = [0, 0, 0, 0]

# ——— Медальоны, значок ———
med = keyed('ui_medals_mag.png')
mb = sorted(components(med), key=lambda b: b[0])
m0 = trim(med.crop(mb[0]), 0)
m1 = trim(med.crop(mb[1]), 0)
m2 = trim(med.crop(mb[2]), 0)
m3 = trim(med.crop(mb[3]), 0)
medal, _ = fit(m0, 176, 176, 2)
save_ui('ui-medal', medal)
act, k1 = fit(m1, 176, 176, 0)
save_ui('ui-medal-active', act)
# Доля кольца в активном медальоне: кольцо простого медальона ≈ его ширина (232 из исходника).
ring_src = m0.width * 0.98
manifest['geom']['activeRing'] = round(min(1.0, (ring_src * (m1.width / m1.width)) * k1 / 176 * (m1.width / m1.width)), 3)
badge, _ = fit(m3, 64, 64, 1)
save_ui('ui-badge', badge)
wreath, _ = fit(m2, 256, 256, 2)
save_ui('ui-wreath', wreath)

# ——— Иконки 4×3 ———
ico = by_grid(keyed('ui_icons_mag.png'), 4, 3)
order = {(0, 0): 'zhiva', (0, 1): 'skazy', (0, 2): 'dary', (0, 3): 'gems',
         (1, 0): 'tree', (1, 1): 'tasks', (1, 2): 'upgrades', (1, 3): 'roots',
         (2, 0): 'settings', (2, 1): 'lock', (2, 2): 'plus', (2, 3): 'close'}
for pos, n in order.items():
    im, _ = fit(ico[pos], 128, 128, 3)
    save_ui('ui-ico-' + n, im)

# ——— Медальоны улучшений 3×2 ———
upg = by_grid(keyed('ui_upgrades_mag.png'), 3, 2)
uorder = {(0, 0): 'heart', (0, 1): 'scroll', (0, 2): 'acorn', (1, 0): 'firefly', (1, 1): 'lamp', (1, 2): 'fern'}
for pos, n in uorder.items():
    im, _ = fit(upg[pos], 256, 256, 2)
    save_ui('ui-upg-' + n, im)

# ——— Мир: фон ———
bgp = Image.open(os.path.join(RAW, 'bg_valley_portrait.png')).convert('RGB')
# Красная рамка по краю портретного фона: срезаем до картины.
inset = 104
bgp = bgp.crop((inset, inset, bgp.width - inset, bgp.height - inset))
save_world('bg-portrait', bgp, 'jpg', 84)
bgl = Image.open(os.path.join(RAW, 'bg_valley_land.png')).convert('RGB')
save_world('bg-land', bgl, 'jpg', 84)

# ——— Ствол: ярус с дуплом ———
seg = keyed('tree_segment_raw.png')
TOP_CUT = 54  # верхняя полоса-рушник срезается: её закрывает нижняя полоса яруса выше
seg = seg.crop((0, TOP_CUT, seg.width, seg.height))
SEG_W = 1280
k = SEG_W / seg.width
seg = scale(seg, k)
sa = np.asarray(seg).astype(np.float32)
h, w = sa.shape[:2]
yy = np.arange(h)
# Неровный край коры слева и справа с тёмным контуром; период — высота яруса (стыкуется).
def edge_profile(phase):
    t = 2 * math.pi * yy / h
    return 10 + 6 * np.sin(3 * t + phase) + 3 * np.sin(7 * t + 2 * phase) + 2 * np.sin(13 * t + phase * 3)
xs = np.arange(w)[None, :]
for side, phase in (('l', 0.7), ('r', 2.1)):
    e = edge_profile(phase)[:, None]
    d = xs if side == 'l' else (w - 1 - xs)
    alpha_mul = np.clip(d - e + 1, 0, 1)
    sa[..., 3] *= alpha_mul
    outline = (d >= e) & (d < e + 6)
    sa[..., :3][outline] = sa[..., :3][outline] * 0.25 + np.array([38, 20, 10]) * 0.75
    shade = np.clip((d - e) / 110, 0, 1)
    sa[..., :3] *= (0.62 + 0.38 * shade)[..., None] ** 0.8
seg = Image.fromarray(np.clip(sa, 0, 255).astype(np.uint8), 'RGBA')
save_world('trunk', seg, 'webp', 90)
hol = np.asarray(seg)[..., 3] < 128
hy, hx = np.where(hol[:, 40:w - 40])
manifest['geom']['trunk'] = {
    'w': w, 'h': h,
    'hollow': [int(hx.min()) + 40, int(hy.min()), int(hx.max()) + 40, int(hy.max())],
}

# ——— Интерьеры ярусов ———
for no, name in ((1, 'tier1_heart_raw.png'), (2, 'tier2_svetlica_raw.png'), (3, 'tier3_polyana_raw.png')):
    im = Image.open(os.path.join(RAW, name)).convert('RGB')
    im = im.resize((1024, 768), Image.LANCZOS)
    save_world(f'tier-{no}', im, 'jpg', 85)

# ——— Крона и корни ———
crown = trim(keyed('tree_crown_raw2.png'), 2)
crown = scale(crown, 1400 / crown.width)
save_world('crown', crown, 'webp', 88)
manifest['geom']['crown'] = {'w': crown.width, 'h': crown.height}
roots = trim(keyed('tree_roots_mag.png'), 2)
ra = np.asarray(roots)[..., 3] > 128
row = ra[6]
xs_ = np.where(row)[0]
manifest['geom']['roots'] = {'w': roots.width, 'h': roots.height, 'trunkL': int(xs_.min()), 'trunkR': int(xs_.max())}
save_world('roots', roots, 'webp', 88)

# ——— Манифест для кода ———
ts = os.path.join(ROOT, 'src', 'art', 'manifest.ts')
os.makedirs(os.path.dirname(ts), exist_ok=True)
with open(ts, 'w', encoding='utf-8') as f:
    f.write('/**\n * Рисованные ассеты: сгенерировано tools/assets/build_art.py, руками не править.\n */\n')
    f.write('export const ART = ' + json.dumps(manifest, ensure_ascii=False, indent=2) + ' as const;\n')
print(json.dumps(manifest['geom'], indent=1))
total = sum(os.path.getsize(os.path.join(d, f)) for d in (UI, WORLD) for f in os.listdir(d))
print('files', len(os.listdir(UI)) + len(os.listdir(WORLD)), 'size %.2f MB' % (total / 1e6))
