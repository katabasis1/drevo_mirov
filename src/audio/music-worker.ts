/**
 * Отдельный поток для рендера музыки (S3.3): тема «Сердце» — ~0,6 с счёта на компьютере и
 * в разы дольше на телефоне. В основном потоке это рваные кадры, здесь — незаметно.
 *
 * Запрос — id темы, ответ — `{ ok: true, track }` (каналы передаются без копирования)
 * или `{ ok: false, id, message }`.
 */
import { TRACKS, renderTrack, type TrackId } from './model/compose.ts';

interface WorkerScope {
  addEventListener(type: 'message', fn: (e: MessageEvent<string>) => void): void;
  postMessage(message: unknown, transfer: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;

scope.addEventListener('message', (e) => {
  const id = e.data;
  try {
    const spec = (TRACKS as Partial<Record<string, (typeof TRACKS)[TrackId]>>)[id];
    if (!spec) throw new Error(`нет темы ${id}`);
    const track = renderTrack(spec);
    scope.postMessage({ ok: true, track }, [track.left.buffer as ArrayBuffer, track.right.buffer as ArrayBuffer]);
  } catch (err) {
    scope.postMessage({ ok: false, id, message: err instanceof Error ? err.message : String(err) }, []);
  }
});
