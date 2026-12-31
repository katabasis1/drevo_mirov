/**
 * Навигация с клавиатуры (S3.1): стрелки, Tab / Shift+Tab, Enter, Esc. На ПК в Яндекс Играх
 * многие играют мышью, но фокус обязан быть: по навыку game-ui-ux на каждом экране что-то
 * в фокусе, фокус не уходит из открытого окна и виден отдельно от наведения.
 *
 * Чистая функция над прямоугольниками: какой элемент следующий в направлении.
 */
import type { Rect } from '../layout.ts';

export type FocusDir = 'up' | 'down' | 'left' | 'right' | 'next' | 'prev';

export interface Focusable {
  readonly id: string;
  readonly rect: Rect;
  readonly disabled?: boolean;
}

/** Клавиша → направление, или null, если это не навигация. */
export function keyToDir(key: string, shift = false): FocusDir | null {
  switch (key) {
    case 'ArrowUp':
      return 'up';
    case 'ArrowDown':
      return 'down';
    case 'ArrowLeft':
      return 'left';
    case 'ArrowRight':
      return 'right';
    case 'Tab':
      return shift ? 'prev' : 'next';
    default:
      return null;
  }
}

/**
 * Следующий элемент. Tab идёт по порядку списка с переходом по кругу. Стрелки ищут ближайший
 * элемент в полуплоскости направления: расстояние по направлению плюс удвоенный сдвиг поперёк,
 * так что элемент прямо под текущим выигрывает у соседа по диагонали. На краю — остаёмся.
 * Без текущего фокуса — первый доступный элемент.
 */
export function nextFocus(items: readonly Focusable[], current: string | null, dir: FocusDir): string | null {
  const live = items.filter((i) => !i.disabled);
  if (live.length === 0) return null;
  const cur = live.find((i) => i.id === current);
  if (!cur) return (dir === 'prev' ? live[live.length - 1] : live[0])!.id;

  if (dir === 'next' || dir === 'prev') {
    const i = live.indexOf(cur);
    const n = live.length;
    return live[(i + (dir === 'next' ? 1 : n - 1)) % n]!.id;
  }

  const c = center(cur.rect);
  let best: Focusable | null = null;
  let bestScore = Infinity;
  for (const it of live) {
    if (it === cur) continue;
    const p = center(it.rect);
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    const along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx;
    const across = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
    if (along <= 1) continue;
    const score = along + 2 * across;
    if (score < bestScore) {
      bestScore = score;
      best = it;
    }
  }
  return best ? best.id : cur.id;
}

function center(r: Rect): { x: number; y: number } {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}
