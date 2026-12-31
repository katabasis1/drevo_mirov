/**
 * Браузерная обвязка звука (S3.3): создаёт `SoundEngine` и подключает его к странице.
 *
 * - Разблокировка: касание, отпускание или клавиша — `unlock()`. Подписка постоянная: iPhone
 *   может остановить звук сам (звонок), и следующее касание его вернёт.
 * - Тишина по требованиям Яндекс Игр: вкладка скрыта (`visibilitychange`, `pagehide`) —
 *   причина `hidden`; окно потеряло фокус (`blur`) — `blur`. Паузу платформы (`pause`) и
 *   рекламу (`ad`) включает main.ts и модуль рекламы (S8.3) через `setMuted`.
 * - Музыка рендерится в отдельном потоке (`music-worker.ts`). Если поток не создался —
 *   тем же кодом в основном потоке, кусками по несколько мс между кадрами.
 */
import { MUSIC_SAMPLE_RATE, TRACKS, TrackRenderer, type RenderedTrack, type TrackId } from './model/compose.ts';
import { SoundEngine } from './engine.ts';

/** Сколько мс за раз рендерить музыку в основном потоке, если отдельного нет. */
const MAIN_THREAD_SLICE_MS = 4;

type WorkerReply = { ok: true; track: RenderedTrack } | { ok: false; id: string; message: string };

export interface SoundOptions {
  /** Писать ошибки звука в консоль (в разработке). */
  verbose?: boolean;
}

export function createSound(o: SoundOptions = {}): SoundEngine {
  const warn = o.verbose ? (msg: string, err?: unknown) => console.warn(`[drevo] звук: ${msg}`, err ?? '') : undefined;
  const engine = new SoundEngine({
    createContext,
    loadTrack: trackLoader(warn),
    later: (fn, ms) => {
      window.setTimeout(fn, ms);
    },
    ...(warn ? { warn } : {}),
  });
  bindPage(engine);
  return engine;
}

function createContext(): AudioContext {
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) throw new Error('нет AudioContext');
  return new Ctor({ latencyHint: 'interactive' });
}

/** События страницы → причины тишины и разблокировка. */
function bindPage(engine: SoundEngine): void {
  const gesture = (): void => {
    // Касание внутри игры значит, что фокус у нас (в iframe событие focus бывает позже).
    engine.setMuted('blur', false);
    engine.unlock();
  };
  const opts: AddEventListenerOptions = { capture: true, passive: true };
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'keydown']) document.addEventListener(type, gesture, opts);
  const visibility = (): void => engine.setMuted('hidden', document.visibilityState === 'hidden');
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', () => engine.setMuted('hidden', true));
  window.addEventListener('pageshow', visibility);
  window.addEventListener('blur', () => engine.setMuted('blur', true));
  window.addEventListener('focus', () => engine.setMuted('blur', false));
  visibility();
  if (!document.hasFocus()) engine.setMuted('blur', true);
}

/** Загрузчик тем: отдельный поток, а если его нет — основной поток по кусочкам. */
function trackLoader(warn?: (msg: string, err?: unknown) => void): (id: string) => Promise<RenderedTrack> {
  let worker: Worker | null | undefined;
  const waiting = new Map<string, { resolve: (t: RenderedTrack) => void; reject: (e: Error) => void }>();

  const dropWorker = (why: unknown): void => {
    warn?.('поток для музыки не работает, рендер в основном потоке', why);
    worker?.terminate();
    worker = null;
    for (const [id, w] of waiting) renderOnMainThread(id).then(w.resolve, w.reject);
    waiting.clear();
  };

  const startWorker = (): Worker | null => {
    if (typeof Worker === 'undefined') return null;
    try {
      const w = new Worker(new URL('./music-worker.ts', import.meta.url), { type: 'module' });
      w.addEventListener('message', (e: MessageEvent<WorkerReply>) => {
        const r = e.data;
        const id = r.ok ? r.track.id : r.id;
        const job = waiting.get(id);
        if (!job) return;
        waiting.delete(id);
        if (r.ok) job.resolve(r.track);
        else job.reject(new Error(r.message));
      });
      w.addEventListener('error', (e) => {
        e.preventDefault();
        dropWorker(e.message);
      });
      return w;
    } catch (e) {
      warn?.('поток для музыки не создался', e);
      return null;
    }
  };

  return (id) => {
    if (!(id in TRACKS)) return Promise.reject(new Error(`нет темы ${id}`));
    if (worker === undefined) worker = startWorker();
    const w = worker;
    if (!w) return renderOnMainThread(id);
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      // Это Worker, а не окно: targetOrigin здесь не бывает.
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      w.postMessage(id);
    });
  };
}

function renderOnMainThread(id: string): Promise<RenderedTrack> {
  const spec = TRACKS[id as TrackId];
  if (!spec) return Promise.reject(new Error(`нет темы ${id}`));
  const r = new TrackRenderer(spec, MUSIC_SAMPLE_RATE);
  return new Promise((resolve, reject) => {
    const slice = (): void => {
      const until = performance.now() + MAIN_THREAD_SLICE_MS;
      try {
        while (performance.now() < until) {
          if (r.step()) {
            const out = r.result;
            if (out) resolve(out);
            else reject(new Error(`тема ${id} не отрендерилась`));
            return;
          }
        }
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
        return;
      }
      window.setTimeout(slice, 0);
    };
    window.setTimeout(slice, 0);
  });
}
