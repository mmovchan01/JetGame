import { SIM_RATE } from "../sim/engine";
import type { ContainerId } from "../sim/specs";
import type { FailureKind } from "../sim/engine";

/**
 * Звук двигателя не сэмплирован: в worklet потоком идёт производная массового расхода
 * из физической модели (монопольное излучение отверстия) и шум струи ~u³.
 */
const WORKLET = `
class Feed extends AudioWorkletProcessor {
  constructor() {
    super();
    this.n = 1 << 16; this.b = new Float32Array(this.n);
    this.w = 0; this.r = 0; this.g = 0; this.on = false; this.x1 = 0; this.y1 = 0;
    this.port.onmessage = (e) => {
      const d = e.data;
      for (let i = 0; i < d.length; i++) { this.b[this.w % this.n] = d[i]; this.w++; }
      if (this.w - this.r > this.n * 0.5) this.r = this.w - ${Math.round(SIM_RATE * 0.07)};
    };
  }
  process(_, outs) {
    const o = outs[0][0]; const base = ${SIM_RATE} / sampleRate;
    const target = ${Math.round(SIM_RATE * 0.06)};
    let fill = this.w - this.r;
    if (!this.on && fill > target) this.on = true;
    if (this.on && fill < 400) this.on = false;
    const rate = base * (1 + Math.max(-0.04, Math.min(0.04, (fill - target) / target * 0.03)));
    for (let i = 0; i < o.length; i++) {
      this.g += ((this.on ? 1 : 0) - this.g) * 0.004;
      let s = 0;
      if (this.on && this.w - this.r > 2) {
        const k = Math.floor(this.r), f = this.r - k;
        s = this.b[k % this.n] * (1 - f) + this.b[(k + 1) % this.n] * f;
        this.r += rate;
      }
      const y = s - this.x1 + 0.9985 * this.y1; this.x1 = s; this.y1 = y;
      const v = y * 0.03 * this.g;
      o[i] = Math.tanh(v);
    }
    return true;
  }
}
registerProcessor('feed', Feed);
`;

export class EngineAudio {
  private ctx: AudioContext | null = null;
  private node: AudioNode | null = null;
  private feed: ((d: Float32Array<ArrayBuffer>) => void) | null = null;
  private master: GainNode | null = null;
  private body: BiquadFilterNode | null = null;
  private bus: GainNode | null = null;
  private starting = false;
  volume = 0.7;

  /** вызывать из обработчика жеста: политика автозапуска браузеров */
  async unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") await this.ctx.resume().catch(() => undefined);
      return;
    }
    if (this.starting || typeof AudioContext === "undefined") return;
    this.starting = true;
    const ctx = new AudioContext({ latencyHint: "interactive" });
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    const bus = ctx.createGain();
    const room = ctx.createConvolver();
    room.buffer = this.impulse(ctx);
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    bus.connect(comp);
    bus.connect(room).connect(wet).connect(comp);
    comp.connect(master).connect(ctx.destination);
    this.master = master;
    this.bus = bus;
    const low = ctx.createBiquadFilter();
    low.type = "lowshelf";
    low.frequency.value = 220;
    low.gain.value = 7;
    const body = ctx.createBiquadFilter();
    body.type = "peaking";
    body.Q.value = 5;
    body.gain.value = 8;
    const top = ctx.createBiquadFilter();
    top.type = "lowpass";
    top.frequency.value = 7000;
    low.connect(body).connect(top).connect(bus);
    this.body = body;
    try {
      if (!ctx.audioWorklet) throw new Error("нет AudioWorklet");
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      if (this.ctx !== ctx) return;
      const node = new AudioWorkletNode(ctx, "feed", { numberOfInputs: 0, outputChannelCount: [1] });
      node.connect(low);
      this.node = node;
      this.feed = (d) => node.port.postMessage(d, [d.buffer]);
    } catch {
      if (this.ctx === ctx) this.legacyFeed(ctx, low);
    }
    if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
  }

  /** http без TLS и file://: AudioWorklet недоступен, тот же поток читает ScriptProcessor */
  private legacyFeed(ctx: AudioContext, out: AudioNode) {
    const N = 1 << 16;
    const ring = new Float32Array(N);
    const target = SIM_RATE * 0.09;
    let w = 0, r = 0, g = 0, on = false, x1 = 0, y1 = 0;
    const node = ctx.createScriptProcessor(1024, 0, 1);
    node.onaudioprocess = (e) => {
      const o = e.outputBuffer.getChannelData(0);
      const fill = w - r;
      if (fill > target) on = true;
      if (fill < 1200) on = false;
      const rate = (SIM_RATE / ctx.sampleRate) * (1 + Math.max(-0.03, Math.min(0.03, ((fill - target) / target) * 0.03)));
      for (let i = 0; i < o.length; i++) {
        g += ((on ? 1 : 0) - g) * 0.004;
        let s = 0;
        if (on && w - r > 2) {
          const k = Math.floor(r);
          s = ring[k % N] + (ring[(k + 1) % N] - ring[k % N]) * (r - k);
          r += rate;
        }
        y1 = s - x1 + 0.9985 * y1;
        x1 = s;
        o[i] = Math.tanh(y1 * 0.03 * g);
      }
    };
    node.connect(out);
    this.node = node;
    this.feed = (d) => {
      for (let i = 0; i < d.length; i++) ring[w++ % N] = d[i];
      if (w - r > N / 2) r = w - target;
    };
  }

  private impulse(ctx: AudioContext) {
    const n = Math.floor(ctx.sampleRate * 0.7);
    const buf = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp((-6.5 * i) / n) * (i < 200 ? i / 200 : 1);
    }
    return buf;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  /** стенка банки подзванивает на своей частоте */
  setBody(c: ContainerId, volume: number) {
    if (!this.body || !this.ctx) return;
    const f = (c === "glass" ? 2300 : c === "alu" ? 1250 : 820) * Math.cbrt(0.45 / volume);
    this.body.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.05);
  }

  push(data: Float32Array, len: number) {
    if (!this.feed || !len || this.ctx?.state !== "running") return;
    this.feed(data.slice(0, len) as Float32Array<ArrayBuffer>);
  }

  private burst(dur: number, type: BiquadFilterType, f0: number, f1: number, gain: number, delay = 0, q = 0.8) {
    const ctx = this.ctx;
    if (!ctx || !this.bus) return;
    const n = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const flt = ctx.createBiquadFilter();
    flt.type = type;
    flt.Q.value = q;
    const t = ctx.currentTime + delay;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.008, dur * 0.1));
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(flt).connect(g).connect(this.bus);
    src.start(t);
  }
  private ping(f: number, dur: number, gain: number, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.bus) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime + delay;
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0003, t + dur);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  spark() {
    this.burst(0.03, "highpass", 2500, 4000, 0.5);
    this.ping(3100, 0.03, 0.15);
  }
  fill() {
    for (let i = 0; i < 7; i++) this.ping(320 + i * 38 + Math.random() * 60, 0.07, 0.05, 0.5 + i * 0.1);
  }
  shake() {
    for (let i = 0; i < 12; i++) this.burst(0.11, "bandpass", 700 + Math.random() * 500, 400, 0.16, i * 0.15, 2);
  }
  purge() {
    this.burst(1.2, "bandpass", 1400, 900, 0.22, 0, 0.6);
  }
  fail(kind: FailureKind) {
    const big = kind === "melt" ? 0.35 : 1;
    this.burst(0.7, "lowpass", 2400 * big, 60, 1.6 * big);
    this.ping(58, 0.4, 0.9 * big);
    if (kind === "shatter")
      for (let i = 0; i < 26; i++) this.ping(2400 + Math.random() * 6200, 0.08 + Math.random() * 0.22, 0.05 + Math.random() * 0.06, 0.02 + Math.random() ** 2 * 1.1);
    if (kind === "lid" || kind === "rupture")
      [0.95, 1.25, 1.42, 1.52].forEach((d, i) => {
        for (const m of [1, 2.32, 3.87, 5.1]) this.ping(640 * m, 0.35 / m, (0.16 / (i + 1)) / m, d);
      });
  }

  dispose() {
    this.node?.disconnect();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.node = this.feed = null;
  }
}
