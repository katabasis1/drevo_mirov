"""Пересобрать шрифты игры (S2.9): урезать до латиницы, кириллицы и знаков, сохранить в WOFF.

    python3 tools/fonts/subset.py <папка с исходниками>

Исходники (Google Fonts, лицензия OFL):
  https://raw.githubusercontent.com/google/fonts/main/ofl/ruslandisplay/RuslanDisplay-Regular.ttf
  https://raw.githubusercontent.com/google/fonts/main/ofl/nunito/Nunito%5Bwght%5D.ttf  (сохранить как Nunito-wght.ttf)
WOFF, а не WOFF2: для WOFF2 fonttools нужен модуль brotli, а в Computer его нет. Разница ~25 %.
"""
import os
import sys
import unicodedata

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

RANGES = [(0x20, 0x7E), (0xA0, 0xFF), (0x400, 0x45F), (0x490, 0x491), (0x2010, 0x2027),
          (0x202F, 0x203A), (0x2116, 0x2116), (0x2122, 0x2122), (0x2212, 0x2212), (0x2190, 0x2193)]
UNI = [c for a, b in RANGES for c in range(a, b + 1)]
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'fonts')


def build(src, dst, axes=None):
    font = TTFont(src, lazy=False)
    opt = subset.Options()
    opt.layout_features = ['kern', 'liga', 'calt', 'locl', 'mark', 'mkmk']
    opt.name_IDs = ['*']
    opt.notdef_outline = True
    s = subset.Subsetter(opt)
    s.populate(unicodes=UNI)
    s.subset(font)
    if axes:
        font = instancer.instantiateVariableFont(font, axes)
    font.flavor = 'woff'
    font.save(dst)
    cmap = font.getBestCmap()
    miss = [f'U+{c:04X}' for c in UNI if c not in cmap and unicodedata.category(chr(c))[0] in 'LN']
    print(f'{os.path.basename(dst)}: {os.path.getsize(dst) // 1024} КБ, нет букв: {", ".join(miss) or "—"}')


if __name__ == '__main__':
    src = sys.argv[1] if len(sys.argv) > 1 else '.'
    build(os.path.join(src, 'RuslanDisplay-Regular.ttf'), os.path.join(OUT, 'ruslan-display.woff'))
    build(os.path.join(src, 'Nunito-wght.ttf'), os.path.join(OUT, 'nunito.woff'), {'wght': (400, 900)})
