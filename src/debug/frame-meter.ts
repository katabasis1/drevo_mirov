/**
 * Честный счётчик кадров: по меткам времени отрисованных кадров за последнюю секунду.
 * game.loop.actualFps и delta Phaser сглаживает и обрезает, на медленном устройстве они врут.
 */
export class FrameMeter {
  private readonly stamps: number[] = [];
  private readonly windowMs: number;

  constructor(windowMs = 1000) {
    this.windowMs = windowMs;
  }

  frame(t: number): void {
    this.stamps.push(t);
    while (this.stamps.length > 2 && this.stamps[0]! < t - this.windowMs) this.stamps.shift();
  }

  /** Кадров в секунду, средний и худший кадр, мс (null, пока кадров меньше двух). */
  read(): { fps: number; avgMs: number; maxMs: number } | null {
    const st = this.stamps;
    if (st.length < 2) return null;
    let max = 0;
    for (let i = 1; i < st.length; i++) max = Math.max(max, st[i]! - st[i - 1]!);
    const avg = (st[st.length - 1]! - st[0]!) / (st.length - 1);
    return { fps: 1000 / avg, avgMs: avg, maxMs: max };
  }
}
