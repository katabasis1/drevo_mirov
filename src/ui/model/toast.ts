/**
 * Очередь всплывающих сообщений (S3.1): «Сохранено», «Не хватает Живы», «Новое задание».
 * Чистая модель со временем снаружи. Правила:
 * - на экране не больше maxVisible сообщений, остальные ждут в очереди;
 * - одинаковое сообщение (тот же key), пока оно на экране, не дублируется: растёт счётчик ×N
 *   и продлевается показ — так спам «не хватает» не засыпает экран;
 * - у сообщения три фазы для анимации: появление, показ, уход.
 */

export type ToastKind = 'info' | 'good' | 'warn';

export interface ToastInput {
  readonly text: string;
  readonly kind?: ToastKind;
  /** Ключ для склейки одинаковых сообщений. По умолчанию — сам текст. */
  readonly key?: string;
  /** Сколько показывать, мс. */
  readonly durationMs?: number;
}

export interface Toast {
  readonly id: number;
  readonly key: string;
  readonly text: string;
  readonly kind: ToastKind;
  /** Сколько раз пришло одно и то же сообщение. */
  count: number;
  shownAt: number;
  /** Когда начнёт уходить. */
  hideAt: number;
}

export type ToastPhase = 'enter' | 'show' | 'leave';

export interface ToastConfig {
  readonly maxVisible: number;
  readonly maxQueued: number;
  readonly durationMs: number;
  readonly enterMs: number;
  readonly leaveMs: number;
}

export const TOAST_DEFAULTS: ToastConfig = { maxVisible: 3, maxQueued: 8, durationMs: 2600, enterMs: 220, leaveMs: 260 };

export class ToastQueue {
  readonly cfg: ToastConfig;
  private shown: Toast[] = [];
  private queue: (ToastInput & { key: string })[] = [];
  private seq = 0;

  constructor(cfg: Partial<ToastConfig> = {}) {
    this.cfg = { ...TOAST_DEFAULTS, ...cfg };
  }

  push(input: ToastInput, now: number): void {
    const key = input.key ?? input.text;
    const same = this.shown.find((s) => s.key === key && now < s.hideAt);
    if (same) {
      same.count++;
      same.hideAt = Math.max(same.hideAt, now + (input.durationMs ?? this.cfg.durationMs));
      return;
    }
    if (this.queue.some((q) => q.key === key)) return;
    this.queue.push({ ...input, key });
    if (this.queue.length > this.cfg.maxQueued) this.queue.shift();
    this.update(now);
  }

  /** Убрать ушедшие и показать ожидающие. Зовётся каждый кадр. */
  update(now: number): void {
    this.shown = this.shown.filter((s) => now < s.hideAt + this.cfg.leaveMs);
    while (this.queue.length > 0 && this.shown.length < this.cfg.maxVisible) {
      const q = this.queue.shift()!;
      this.shown.push({
        id: ++this.seq,
        key: q.key,
        text: q.text,
        kind: q.kind ?? 'info',
        count: 1,
        shownAt: now,
        hideAt: now + (q.durationMs ?? this.cfg.durationMs),
      });
    }
  }

  /** Сообщения на экране, старые первыми. */
  visible(): readonly Toast[] {
    return this.shown;
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Фаза и её прогресс 0..1 — для анимации появления и ухода. */
  phase(t: Toast, now: number): { phase: ToastPhase; k: number } {
    const { enterMs, leaveMs } = this.cfg;
    if (now < t.shownAt + enterMs) return { phase: 'enter', k: clamp01((now - t.shownAt) / enterMs) };
    if (now < t.hideAt) return { phase: 'show', k: 1 };
    return { phase: 'leave', k: clamp01((now - t.hideAt) / leaveMs) };
  }

  /** Закрыть сообщение раньше времени (касание по нему). */
  dismiss(id: number, now: number): void {
    const t = this.shown.find((s) => s.id === id);
    if (t && t.hideAt > now) t.hideAt = now;
  }
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
