/**
 * Музыкальный режиссёр (S3.3) без Web Audio: какая дорожка звучит и как сменяется.
 * Смена — по равной мощности (`Fade` из mix.ts): уходящая и входящая дорожки вместе дают
 * ровную громкость. Если смену прерывают, каждая дорожка продолжает со своего места:
 * вернулись к уходящей — она поднимается обратно, а не начинается сначала.
 *
 * Движок спрашивает `gain(id, now)` и `plan(now)`: что держать подключённым, что можно отпустить.
 */
import { FADE, Fade } from './mix.ts';

export interface MusicTrackState {
  readonly id: string;
  readonly gain: number;
  readonly rising: boolean;
}

export class MusicDirector {
  private readonly fades = new Map<string, Fade>();
  private currentId: string | null = null;

  /** Какая дорожка должна звучать (null — тишина). */
  get current(): string | null {
    return this.currentId;
  }

  /**
   * Сменить дорожку. Возвращает false, если она уже играет. ms — длительность полной смены.
   * Первая дорожка появляется медленнее (FADE.musicIn): музыка не врывается в тишину.
   */
  play(id: string, now: number, ms?: number): boolean {
    if (this.currentId === id) return false;
    const first = this.currentId === null && [...this.fades.values()].every((f) => f.gain(now) === 0);
    const dur = ms ?? (first ? FADE.musicIn : FADE.cross);
    for (const [other, f] of this.fades) if (other !== id && f.rising) f.to(false, now, dur);
    let f = this.fades.get(id);
    if (!f) this.fades.set(id, (f = new Fade(false)));
    f.to(true, now, dur);
    this.currentId = id;
    return true;
  }

  /** Плавно увести всё в тишину. */
  stop(now: number, ms: number = FADE.cross): void {
    for (const f of this.fades.values()) if (f.rising) f.to(false, now, ms);
    this.currentId = null;
  }

  gain(id: string, now: number): number {
    return this.fades.get(id)?.gain(now) ?? 0;
  }

  fade(id: string): Fade | undefined {
    return this.fades.get(id);
  }

  /** Дорожки, которые сейчас слышны или поднимаются. */
  plan(now: number): MusicTrackState[] {
    const out: MusicTrackState[] = [];
    for (const [id, f] of this.fades) {
      const gain = f.gain(now);
      if (gain > 0 || f.rising) out.push({ id, gain, rising: f.rising });
    }
    return out;
  }

  /** Дорожки, которые затихли полностью: движок может остановить их и освободить память. */
  collect(now: number): string[] {
    const gone: string[] = [];
    for (const [id, f] of this.fades) {
      if (!f.rising && f.done(now)) {
        gone.push(id);
        this.fades.delete(id);
      }
    }
    return gone;
  }
}
