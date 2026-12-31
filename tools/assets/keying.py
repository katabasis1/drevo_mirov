"""Общие функции нарезки рисованных листов: удаление пурпурного фона и поиск спрайтов."""
import numpy as np
from PIL import Image
from scipy import ndimage

def key_magenta(im: Image.Image, lo: float = 55, hi: float = 165) -> Image.Image:
    """Пурпурный фон → прозрачность. Полупрозрачные края очищаются от пурпурного ореола."""
    a = np.asarray(im.convert('RGBA')).astype(np.float32)
    rgb, a0 = a[..., :3], a[..., 3] / 255.0
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    m = (r + b) / 2 - g - np.abs(r - b) * 0.5
    alpha = np.clip((hi - m) / (hi - lo), 0, 1) * a0
    # Цвет фона по углам листа.
    bg = np.median(np.concatenate([rgb[:8, :8].reshape(-1, 3), rgb[-8:, -8:].reshape(-1, 3), rgb[:8, -8:].reshape(-1, 3), rgb[-8:, :8].reshape(-1, 3)]), axis=0)
    if not ((bg[0] + bg[2]) / 2 - bg[1] > 150):
        bg = np.array([248, 5, 250], np.float32)
    k = np.clip(alpha, 1e-3, 1)[..., None]
    clean = (rgb - (1 - k) * bg) / k
    clean = np.clip(clean, 0, 255)
    # Остаточный пурпур на краях: не даём R и B уйти выше G сильнее, чем было у соседей.
    edge = (alpha > 0) & (alpha < 0.98)
    mm = (clean[..., 0] + clean[..., 2]) / 2 - clean[..., 1]
    fix = edge & (mm > 40)
    clean[fix, 0] = np.minimum(clean[fix, 0], clean[fix, 1] + 40)
    clean[fix, 2] = np.minimum(clean[fix, 2], clean[fix, 1] + 40)
    out = np.dstack([clean, alpha * 255]).astype(np.uint8)
    out[alpha < 0.02] = 0
    return Image.fromarray(out, 'RGBA')

def components(im: Image.Image, grow: int = 6, min_area: int = 400):
    """Рамки спрайтов на прозрачном листе: (x0, y0, x1, y1), сверху вниз и слева направо."""
    a = np.asarray(im)[..., 3] > 40
    if grow:
        a2 = ndimage.binary_dilation(a, iterations=grow)
    else:
        a2 = a
    lab, n = ndimage.label(a2)
    boxes = []
    for i, sl in enumerate(ndimage.find_objects(lab), 1):
        if sl is None:
            continue
        ys, xs = sl
        area = int((lab[sl] == i).sum())
        if area < min_area:
            continue
        boxes.append((xs.start, ys.start, xs.stop, ys.stop))
    boxes.sort(key=lambda b: (round(((b[1] + b[3]) / 2) / 60), b[0]))
    return boxes

def trim(im: Image.Image, pad: int = 2) -> Image.Image:
    bb = im.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
    if not bb:
        return im
    x0, y0, x1, y1 = bb
    return im.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))
