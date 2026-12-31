/**
 * Звук из консоли браузера — только в разработке (__DEV__).
 *
 *   drevoSound.status()            — контекст, причины тишины, громкости, голоса, музыка
 *   drevoSound.play('tier')        — сыграть эффект (вернёт номер голоса или null)
 *   drevoSound.music('dusk')       — сменить тему (null — тишина)
 *   drevoSound.mute('ad', true)    — включить/снять причину тишины
 *   drevoSound.set({ music: false, sfxVolume: 0.5 }) — настройки игрока
 *   drevoSound.level()             — громкость на выходе сейчас (RMS, 0…1)
 *   await drevoSound.listen(500)   — наибольшая громкость на выходе за 500 мс
 */
import type { SoundEngine, SoundStatus } from '../audio/engine.ts';
import type { MuteReason, SoundSettings } from '../audio/model/mix.ts';
import type { SfxId } from '../audio/model/sfx.ts';

export interface SoundConsole {
  status(): SoundStatus;
  play(id: SfxId, delayMs?: number): number | null;
  music(id: string | null): void;
  mute(reason: MuteReason, on: boolean): SoundStatus['reasons'];
  set(patch: Partial<SoundSettings>): SoundSettings;
  level(): number;
  listen(ms: number): Promise<number>;
}

export function installSoundConsole(engine: SoundEngine): SoundConsole {
  let meter: { analyser: AnalyserNode; buf: Float32Array<ArrayBuffer> } | null = null;

  const level = (): number => {
    const out = engine.output;
    if (!out) return 0;
    if (!meter) {
      const analyser = out.ctx.createAnalyser();
      // 1024 отсчёта ≈ 21 мс: окно короче паузы перед усыплением (SUSPEND_AFTER_MS), иначе
      // уснувший контекст оставляет в анализаторе хвост затухания и тишина не читается.
      analyser.fftSize = 1024;
      out.node.connect(analyser);
      meter = { analyser, buf: new Float32Array(analyser.fftSize) };
    }
    meter.analyser.getFloatTimeDomainData(meter.buf);
    let sum = 0;
    for (const x of meter.buf) sum += x * x;
    return Math.sqrt(sum / meter.buf.length);
  };

  const api: SoundConsole = {
    status: () => engine.status(),
    play: (id, delayMs = 0) => engine.play(id, { delayMs }),
    music: (id) => engine.music(id),
    mute: (reason, on) => {
      engine.setMuted(reason, on);
      return engine.status().reasons;
    },
    set: (patch) => {
      engine.configure(patch);
      return engine.status().settings;
    },
    level,
    listen: (ms) =>
      new Promise((resolve) => {
        let best = level();
        const until = performance.now() + ms;
        const tick = (): void => {
          best = Math.max(best, level());
          if (performance.now() >= until) resolve(best);
          else window.setTimeout(tick, 20);
        };
        tick();
      }),
  };
  (window as unknown as { drevoSound: SoundConsole }).drevoSound = api;
  return api;
}
