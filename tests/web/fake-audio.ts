/**
 * Поддельный Web Audio для тестов движка звука (S3.3). Строже браузеров:
 *
 * - Ошибки, которые браузер бросает по спецификации, бросаются так же (DOMException с тем же
 *   именем): кривая поверх других событий, событие внутри кривой, повторный `start`, `stop`
 *   до `start`, кривая короче двух точек, нечисловые значения, отрицательное время.
 * - Строже спецификации: событие ровно в начале кривой тоже ошибка (Chrome так падал),
 *   и движок обязан это обходить (`CURVE_EPS`).
 * - Мягкие правила — не исключения, а записи в `violations`: событие в прошлом (браузер его
 *   молча сдвинет, а громкость прыгнет), запуск источника в закрытом контексте и т. п.
 *
 * Часы два: «стена» (таймеры `later`, ответы resume/suspend) и время контекста, которое,
 * как в браузере, стоит, пока контекст не `running`. Тест двигает их `advance(ms)`.
 */

export type ParamEvent =
  | { kind: 'set'; time: number; value: number; seq: number }
  | { kind: 'linear'; time: number; value: number; seq: number }
  | { kind: 'curve'; time: number; values: Float32Array; duration: number; cut: number | null; seq: number };

const EPS = 1e-9;

function domError(name: string, msg: string): DOMException {
  return new DOMException(msg, name);
}

function checkTime(t: number, what: string): void {
  if (!Number.isFinite(t)) throw new TypeError(`${what}: время не число (${t})`);
  if (t < 0) throw new RangeError(`${what}: отрицательное время (${t})`);
}

function checkValue(v: number, what: string): void {
  if (!Number.isFinite(v)) throw new TypeError(`${what}: значение не число (${v})`);
}

export class FakeParam {
  events: ParamEvent[] = [];
  private seq = 0;
  private initial: number;
  /** Все вызовы по порядку — для отладки упавшего теста. */
  readonly log: string[] = [];

  private readonly ctx: FakeAudioContext;
  readonly name: string;

  constructor(ctx: FakeAudioContext, name: string, value: number) {
    this.ctx = ctx;
    this.name = name;
    this.initial = value;
    // Как в Firefox: метода нет совсем, движок должен обойтись cancelScheduledValues.
    if (!ctx.hold) Object.defineProperty(this, 'cancelAndHoldAtTime', { value: undefined });
  }

  get value(): number {
    return this.valueAt(this.ctx.currentTime);
  }

  /** Как в спецификации: запись в value при расписании — это setValueAtTime(currentTime). */
  set value(v: number) {
    checkValue(v, `${this.name}.value`);
    if (this.events.length === 0) this.initial = v;
    else this.setValueAtTime(v, this.ctx.currentTime);
  }

  private soft(t: number, what: string): void {
    if (t < this.ctx.currentTime - EPS) this.ctx.violation(`${this.name}.${what} в прошлом: ${t} < ${this.ctx.currentTime}`);
  }

  private curveAt(t: number): (ParamEvent & { kind: 'curve' }) | undefined {
    for (const e of this.events) if (e.kind === 'curve' && t >= e.time - EPS && t < this.curveEnd(e) - EPS) return e;
    return undefined;
  }

  private curveEnd(e: ParamEvent & { kind: 'curve' }): number {
    return e.cut ?? e.time + e.duration;
  }

  private insert(e: ParamEvent): void {
    this.events.push(e);
    this.events.sort((a, b) => a.time - b.time || a.seq - b.seq);
  }

  setValueAtTime(v: number, t: number): this {
    checkValue(v, `${this.name}.setValueAtTime`);
    checkTime(t, `${this.name}.setValueAtTime`);
    this.log.push(`set ${v.toFixed(4)} @${t.toFixed(4)}`);
    const c = this.curveAt(t);
    if (c) throw domError('NotSupportedError', `${this.name}.setValueAtTime(${t}) внутри кривой ${c.time}…${this.curveEnd(c)}`);
    this.soft(t, 'setValueAtTime');
    this.insert({ kind: 'set', time: t, value: v, seq: this.seq++ });
    return this;
  }

  linearRampToValueAtTime(v: number, t: number): this {
    checkValue(v, `${this.name}.linearRampToValueAtTime`);
    checkTime(t, `${this.name}.linearRampToValueAtTime`);
    this.log.push(`linear ${v.toFixed(4)} @${t.toFixed(4)}`);
    const c = this.curveAt(t);
    if (c) throw domError('NotSupportedError', `${this.name}.linearRamp(${t}) внутри кривой`);
    this.soft(t, 'linearRampToValueAtTime');
    this.insert({ kind: 'linear', time: t, value: v, seq: this.seq++ });
    return this;
  }

  setValueCurveAtTime(values: ArrayLike<number>, t: number, duration: number): this {
    checkTime(t, `${this.name}.setValueCurveAtTime`);
    if (!Number.isFinite(duration) || duration <= 0) throw new RangeError(`${this.name}: длительность кривой ${duration}`);
    if (values.length < 2) throw domError('InvalidStateError', `${this.name}: в кривой меньше двух точек`);
    for (let i = 0; i < values.length; i++) checkValue(values[i] ?? Number.NaN, `${this.name}.setValueCurveAtTime[${i}]`);
    this.log.push(`curve ${values[0]?.toFixed(4)}→${values[values.length - 1]?.toFixed(4)} @${t.toFixed(4)} +${duration.toFixed(4)}`);
    const end = t + duration;
    for (const e of this.events) {
      // Строже спецификации: событие ровно в начале кривой — тоже пересечение.
      if (e.time >= t - EPS && e.time < end - EPS) {
        throw domError('NotSupportedError', `${this.name}: кривая ${t}…${end} пересекает событие ${e.kind} @${e.time}`);
      }
    }
    const c = this.curveAt(t);
    if (c) throw domError('NotSupportedError', `${this.name}: кривая начинается внутри другой кривой`);
    this.soft(t, 'setValueCurveAtTime');
    this.insert({ kind: 'curve', time: t, values: Float32Array.from(values), duration, cut: null, seq: this.seq++ });
    return this;
  }

  /** Спецификация: убрать события с временем ≥ t и кривую, которая в момент t ещё идёт. */
  cancelScheduledValues(t: number): this {
    checkTime(t, `${this.name}.cancelScheduledValues`);
    this.log.push(`cancel @${t.toFixed(4)}`);
    this.events = this.events.filter((e) => {
      if (e.time >= t - EPS) return false;
      if (e.kind === 'curve' && this.curveEnd(e) > t + EPS) return false;
      return true;
    });
    return this;
  }

  /** Спецификация: как cancelScheduledValues, но значение в момент t удерживается. */
  cancelAndHoldAtTime(t: number): this {
    checkTime(t, `${this.name}.cancelAndHoldAtTime`);
    this.log.push(`hold @${t.toFixed(4)}`);
    const held = this.valueAt(t);
    const keep: ParamEvent[] = [];
    let first: ParamEvent | undefined;
    for (const e of this.events) {
      if (e.kind === 'curve' && e.time < t - EPS) {
        // Идущая кривая обрезается в t и держит значение, где её застали.
        keep.push(this.curveEnd(e) > t + EPS ? { ...e, cut: t } : e);
        continue;
      }
      if (e.time < t - EPS) keep.push(e);
      else first ??= e;
    }
    this.events = keep;
    // Рампа, которая шла через t, заменяется рампой до удержанного значения.
    if (first?.kind === 'linear') this.insert({ kind: 'linear', time: t, value: held, seq: this.seq++ });
    return this;
  }

  /** Значение параметра в момент t по расписанию (как его посчитал бы браузер). */
  valueAt(t: number): number {
    let v = this.initial;
    let prevTime = 0;
    for (const e of this.events) {
      if (e.kind === 'set') {
        if (e.time > t + EPS) break;
        v = e.value;
        prevTime = e.time;
      } else if (e.kind === 'linear') {
        if (e.time <= t + EPS) {
          v = e.value;
          prevTime = e.time;
          continue;
        }
        const span = e.time - prevTime;
        return span <= 0 ? e.value : v + ((e.value - v) * (t - prevTime)) / span;
      } else {
        if (e.time > t + EPS) break;
        const n = e.values.length;
        const end = this.curveEnd(e);
        const at = Math.min(t, end);
        const k = Math.min(n - 1, Math.max(0, ((at - e.time) / e.duration) * (n - 1)));
        const i = Math.floor(k);
        const a = e.values[i] ?? 0;
        const b = e.values[Math.min(n - 1, i + 1)] ?? a;
        v = a + (b - a) * (k - i);
        prevTime = end;
        if (t < end) return v;
      }
    }
    return v;
  }

  /** Конец последнего события, с. */
  get lastTime(): number {
    let last = 0;
    for (const e of this.events) last = Math.max(last, e.kind === 'curve' ? this.curveEnd(e) : e.time);
    return last;
  }
}

export class FakeNode extends EventTarget {
  readonly outputs = new Set<FakeNode>();
  disconnected = 0;

  readonly ctx: FakeAudioContext;
  readonly kind: string;

  constructor(ctx: FakeAudioContext, kind: string) {
    super();
    this.ctx = ctx;
    this.kind = kind;
    ctx.nodes.push(this);
  }

  connect<T extends FakeNode>(dest: T): T {
    if (dest.ctx !== this.ctx) throw domError('InvalidAccessError', 'узел другого контекста');
    this.outputs.add(dest);
    return dest;
  }

  disconnect(): void {
    this.outputs.clear();
    this.disconnected++;
  }

  /** Доходит ли сигнал от узла до выхода контекста. */
  reaches(target: FakeNode = this.ctx.destination): boolean {
    if (this === target) return true;
    for (const o of this.outputs) if (o.reaches(target)) return true;
    return false;
  }
}

export class FakeGain extends FakeNode {
  readonly gain: FakeParam;
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'gain');
    this.gain = new FakeParam(ctx, `gain#${ctx.nodes.length}`, 1);
  }
}

export class FakeCompressor extends FakeNode {
  readonly threshold: FakeParam;
  readonly knee: FakeParam;
  readonly ratio: FakeParam;
  readonly attack: FakeParam;
  readonly release: FakeParam;
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'compressor');
    this.threshold = new FakeParam(ctx, 'threshold', -24);
    this.knee = new FakeParam(ctx, 'knee', 30);
    this.ratio = new FakeParam(ctx, 'ratio', 12);
    this.attack = new FakeParam(ctx, 'attack', 0.003);
    this.release = new FakeParam(ctx, 'release', 0.25);
  }
}

export class FakeBuffer {
  private readonly data: Float32Array[];
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    if (numberOfChannels < 1 || numberOfChannels > 32) throw domError('NotSupportedError', `каналов: ${numberOfChannels}`);
    if (!(length >= 1)) throw domError('NotSupportedError', `длина буфера: ${length}`);
    if (!(sampleRate >= 3000 && sampleRate <= 768000)) throw domError('NotSupportedError', `частота: ${sampleRate}`);
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }

  get duration(): number {
    return this.length / this.sampleRate;
  }

  getChannelData(i: number): Float32Array {
    const d = this.data[i];
    if (!d) throw domError('IndexSizeError', `нет канала ${i}`);
    return d;
  }
}

export class FakeSource extends FakeNode {
  readonly playbackRate: FakeParam;
  loop = false;
  private buf: FakeBuffer | null = null;
  startAt: number | null = null;
  stopAt: number | null = null;
  ended = false;

  constructor(ctx: FakeAudioContext) {
    super(ctx, 'source');
    this.playbackRate = new FakeParam(ctx, 'playbackRate', 1);
  }

  get buffer(): FakeBuffer | null {
    return this.buf;
  }

  set buffer(b: FakeBuffer | null) {
    if (this.buf && b) throw domError('InvalidStateError', 'буфер источника уже задан');
    this.buf = b;
  }

  start(when = 0): void {
    checkTime(when, 'source.start');
    if (this.startAt !== null) throw domError('InvalidStateError', 'start вызван второй раз');
    if (this.ctx.state === 'closed') this.ctx.violation('source.start в закрытом контексте');
    this.startAt = Math.max(when, this.ctx.currentTime);
  }

  stop(when = 0): void {
    checkTime(when, 'source.stop');
    if (this.startAt === null) throw domError('InvalidStateError', 'stop до start');
    this.stopAt = Math.max(when, this.ctx.currentTime);
  }

  /** Когда источник замолкнет сам (null — никогда: петля без stop). */
  get endTime(): number | null {
    if (this.startAt === null) return null;
    const natural = this.loop || !this.buf ? Infinity : this.startAt + this.buf.duration / Math.max(1e-6, this.playbackRate.valueAt(this.startAt));
    const end = Math.min(natural, this.stopAt ?? Infinity);
    return Number.isFinite(end) ? end : null;
  }

  /** Звучит ли в момент t. */
  playingAt(t: number): boolean {
    if (this.startAt === null || t < this.startAt) return false;
    const end = this.endTime;
    return end === null || t < end;
  }
}

interface Timer {
  at: number;
  seq: number;
  fn: () => void;
}

export interface FakeOptions {
  /** Состояние нового контекста: в касании браузер обычно даёт `running`. */
  initialState?: 'running' | 'suspended';
  /** Через сколько мс «стены» resume/suspend меняют состояние. */
  opDelayMs?: number;
  /** Есть ли cancelAndHoldAtTime (в Firefox нет). */
  cancelAndHold?: boolean;
  sampleRate?: number;
  /** Скорость звукового потока относительно часов страницы (слабый телефон — меньше 1). */
  rate?: number;
}

/** Что делает resume(): пускает, отказывает или зависает (iPhone после звонка). */
export type ResumePolicy = 'allow' | 'reject' | 'hang';

export class FakeAudioContext extends EventTarget {
  readonly nodes: FakeNode[] = [];
  readonly destination: FakeNode;
  readonly sampleRate: number;
  readonly violations: string[] = [];
  state: 'running' | 'suspended' | 'closed' | 'interrupted';
  currentTime = 0;
  resumePolicy: ResumePolicy = 'allow';
  calls = { resume: 0, suspend: 0 };
  readonly world: FakeWorld;
  readonly hold: boolean;
  private readonly o: FakeOptions;

  constructor(world: FakeWorld, o: FakeOptions = {}) {
    super();
    this.world = world;
    this.o = o;
    this.hold = o.cancelAndHold !== false;
    this.sampleRate = o.sampleRate ?? 48000;
    this.state = o.initialState ?? 'running';
    this.destination = new FakeNode(this, 'destination');
  }

  violation(msg: string): void {
    this.violations.push(msg);
  }

  private setState(s: FakeAudioContext['state']): void {
    if (this.state === s || this.state === 'closed') return;
    this.state = s;
    this.dispatchEvent(new Event('statechange'));
  }

  resume(): Promise<void> {
    this.calls.resume++;
    if (this.state === 'closed') return Promise.reject(domError('InvalidStateError', 'контекст закрыт'));
    const policy = this.resumePolicy;
    if (policy === 'hang') return new Promise(() => undefined);
    return new Promise((resolve, reject) => {
      this.world.later(() => {
        if (policy === 'reject') {
          reject(domError('NotAllowedError', 'нет касания'));
          return;
        }
        this.setState('running');
        resolve();
      }, this.o.opDelayMs ?? 0);
    });
  }

  suspend(): Promise<void> {
    this.calls.suspend++;
    if (this.state === 'closed') return Promise.reject(domError('InvalidStateError', 'контекст закрыт'));
    return new Promise((resolve) => {
      this.world.later(() => {
        this.setState('suspended');
        resolve();
      }, this.o.opDelayMs ?? 0);
    });
  }

  /** Система сама остановила звук (звонок на iPhone). */
  interrupt(state: 'suspended' | 'interrupted' = 'interrupted'): void {
    this.setState(state);
  }

  createGain(): FakeGain {
    return new FakeGain(this);
  }

  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor(this);
  }

  createBufferSource(): FakeSource {
    return new FakeSource(this);
  }

  createBuffer(channels: number, length: number, rate: number): FakeBuffer {
    return new FakeBuffer(channels, length, rate);
  }

  /** Время контекста идёт только в `running`; источники, дошедшие до конца, шлют `ended`. */
  tick(dtSec: number): void {
    if (this.state === 'running') this.currentTime += dtSec * (this.o.rate ?? 1);
    for (const n of this.nodes) {
      if (!(n instanceof FakeSource) || n.ended) continue;
      const end = n.endTime;
      if (end !== null && this.currentTime >= end - EPS) {
        n.ended = true;
        n.dispatchEvent(new Event('ended'));
      }
    }
  }

  sources(): FakeSource[] {
    return this.nodes.filter((n): n is FakeSource => n instanceof FakeSource);
  }

  /** Источники, которые звучат сейчас и слышны на выходе. */
  live(): FakeSource[] {
    return this.sources().filter((s) => s.playingAt(this.currentTime) && s.reaches());
  }
}

/** Часы «стены» и таймеры. Один на тест. */
export class FakeWorld {
  wall = 0;
  private timers: Timer[] = [];
  private seq = 0;
  readonly contexts: FakeAudioContext[] = [];

  later(fn: () => void, ms: number): void {
    this.timers.push({ at: this.wall + Math.max(0, ms), seq: this.seq++, fn });
    this.timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
  }

  context(o: FakeOptions = {}): FakeAudioContext {
    const c = new FakeAudioContext(this, o);
    this.contexts.push(c);
    return c;
  }

  /** Сдвинуть часы на ms шагами не больше stepMs, по пути отработать таймеры и обещания. */
  async advance(ms: number, stepMs = 1): Promise<void> {
    const until = this.wall + ms;
    await flush();
    while (true) {
      const next = this.timers[0];
      const target = Math.min(until, next && next.at <= until ? next.at : until, this.wall + stepMs);
      const dt = target - this.wall;
      if (dt > 0) {
        this.wall = target;
        for (const c of this.contexts) c.tick(dt / 1000);
      }
      while (this.timers[0] && this.timers[0].at <= this.wall) {
        const t = this.timers.shift();
        t?.fn();
        await flush();
      }
      await flush();
      if (this.wall >= until) break;
    }
  }

  pending(): number {
    return this.timers.length;
  }
}

/** Дать отработать всем готовым обещаниям. */
export function flush(): Promise<void> {
  return new Promise((r) => setImmediate(r));
}
