/**
 * Переключатель из нескольких плашек (×1 / ×10 / МАКС, S3.2, доводка).
 *
 * Как на обоих макетах главного экрана: три отдельные резные плашки в ряд с небольшим
 * зазором. Выбранная — зелёная с золотой каймой, остальные — пергаментные.
 *
 * Прошлые попытки и почему от них ушли:
 * - три кнопки высотой 52 без уменьшения рисунка: резные концы сминались в ромбы;
 * - одна общая плашка с сегментами без своих плашек: правый резной конец общей плашки
 *   закрывал последнюю букву «МАКС», а место под надпись не учитывало концы.
 * Теперь каждый сегмент — обычная Button со своей плашкой: рисунок уменьшается по высоте
 * (plateScale), место под надпись считается без резных концов (plateTextRoom), длинная
 * надпись ужимается, а не обрезается.
 *
 * Касание, фокус с клавиатуры и долгое нажатие — как у любой кнопки. Позиция — центр ряда.
 */
import { GameObjects, type Scene } from 'phaser';
import type { ButtonVariant } from '../theme.ts';
import { TOUCH_MIN } from '../theme.ts';
import { Button } from './Button.ts';
import { segmentCenter, segmentWidth } from '../model/segments.ts';

export { SEGMENT_GAP, segmentCenter, segmentWidth } from '../model/segments.ts';

export interface SegmentSpec<T> {
  readonly value: T;
  readonly label: string;
}

/** Вид выбранной и остальных плашек: как на макетах — зелёная и пергаментные. */
const ON: ButtonVariant = 'buy';
const OFF: ButtonVariant = 'secondary';

export class Segmented<T> extends GameObjects.Container {
  private buttons: Button[] = [];
  private current: T;
  private readonly specs: readonly SegmentSpec<T>[];
  private readonly onChange: (v: T) => void;

  constructor(
    scene: Scene,
    x: number,
    y: number,
    w: number,
    h: number,
    specs: readonly SegmentSpec<T>[],
    value: T,
    onChange: (v: T) => void,
    layer: string | null = null,
  ) {
    super(scene, x, y);
    this.specs = specs;
    this.onChange = onChange;
    this.current = value;
    const n = specs.length;
    const sw = segmentWidth(w, n);
    specs.forEach((s, i) => {
      const b = new Button(scene, segmentCenter(i, w, n), 0, {
        w: sw,
        h,
        label: s.label,
        variant: s.value === value ? ON : OFF,
        touchMin: TOUCH_MIN,
        layer,
        onTap: () => this.choose(s.value),
      });
      this.buttons.push(b);
      this.add(b);
    });
    // Надписи одного кегля: по самой ужатой.
    const k = Math.min(...this.buttons.map((b) => b.labelScale));
    for (const b of this.buttons) b.capLabelScale(k);
    this.apply();
    this.setSize(w, h);
    scene.add.existing(this);
  }

  get value(): T {
    return this.current;
  }

  /** Выбрать плашку (без вызова onChange). */
  select(v: T): this {
    this.current = v;
    this.apply();
    return this;
  }

  private choose(v: T): void {
    if (v === this.current) return;
    this.select(v);
    this.onChange(v);
  }

  private apply(): void {
    const i = Math.max(0, this.specs.findIndex((s) => s.value === this.current));
    this.buttons.forEach((b, j) => b.setVariant(j === i ? ON : OFF));
  }
}
