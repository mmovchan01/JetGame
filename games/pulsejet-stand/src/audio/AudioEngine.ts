import type { ContainerId } from "../sim/configs";

/**
 * Звук двигателя не записан и не зациклен: в воспроизведение идёт само решение модели.
 * Устье банки излучает как монополь, поэтому звуковое давление ~ d(расход)/dt.
 */
export const SIM_RATE = 24000;

const WORKLET = `
class Feed extends AudioWorkletProcessor {
  constructor(){
    super();
    this.N = 65536; this.b = new Float32Array(this.N);
    this.w = 0; this.r = 0; this.last = 0; this.on = false;
    this.port.onmessage = e => { const d = e.data; for (let i=0;i<d.length;i++){ this.b[this.w % this.N] = d[i]; this.w++; } };
  }
  process(_, out){
    const o = out[0][0];
    const base = ${SIM_RATE} / sampleRate;
    const target = ${SIM_RATE} * 0.075;
    let fill = this.w - this.r;
    if (fill > ${SIM_RATE} * 0.3) { this.r = this.w - target; fill = target; }
    if (!this.on && fill > target) this.on = true;
    const step = base * (1 + Math.max(-0.02, Math.min(0.02, (fill - target) / target * 0.03)));
    for (let i=0;i<o.length;i++){
      if (this.on && this.w - this.r > 2) {
        const k = Math.floor(this.r), f = this.r - k;
        const a = this.b[k % this.N], c = this.b[(k+1) % this.N];
        this.last = a + (c - a) * f; this.r += step;
      } else { this.on = false; this.last *= 0.995; }
      o[i] = this.last;
    }
    return true;
  }
}
registerProcessor('jet-feed', Feed);
`;

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus!: GainNode;
  private body!: BiquadFilterNode;
  private cavity!: BiquadFilterNode;
  private noiseBuf!: AudioBuffer;
  private post: ((d: Float32Array) => void) | null = null;
  private loops: Record<string, { g: GainNode; f: BiquadFilterNode }> = {};
  private volume = 0.8;
  private starting = false;

  /** вызывать из обработчика клика — иначе браузер не даст включить звук */
  async start() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    if (this.starting) return;
    this.starting = true;
    try {
      const ctx = new AudioContext({ latencyHint: "interactive" });
      this.master = ctx.createGain();
      this.master.gain.value = this.volume;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 5;
      comp.attack.value = 0.002;
      comp.release.value = 0.12;
      this.master.connect(comp).connect(ctx.destination);

      this.bus = ctx.createGain();
      this.bus.connect(this.master);
      const reverb = ctx.createConvolver();
      reverb.buffer = this.garageIR(ctx);
      const wet = ctx.createGain();
      wet.gain.value = 0.22;
      this.bus.connect(reverb).connect(wet).connect(this.master);

      // тракт двигателя: резонанс полости -> призвук стенки -> мягкое ограничение
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 28;
      this.cavity = ctx.createBiquadFilter();
      this.cavity.type = "peaking";
      this.cavity.Q.value = 3;
      this.cavity.gain.value = 7;
      this.body = ctx.createBiquadFilter();
      this.body.type = "peaking";
      this.body.Q.value = 6;
      const low = ctx.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 160;
      low.gain.value = 9;
      const shape = ctx.createWaveShaper();
      const curve = new Float32Array(1025);
      for (let i = 0; i < 1025; i++) curve[i] = Math.tanh(((i - 512) / 512) * 2.6);
      shape.curve = curve;
      hp.connect(this.cavity).connect(this.body).connect(low).connect(shape).connect(this.bus);

      this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const nd = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

      for (const [name, freq, q] of [
        ["gas", 5200, 0.8],
        ["air", 1700, 0.5],
        ["torch", 900, 0.6],
        ["fan", 260, 0.7],
      ] as const) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        src.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = "bandpass";
        f.frequency.value = freq;
        f.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(f).connect(g).connect(this.bus);
        src.start(0, Math.random());
        this.loops[name] = { g, f };
      }

      this.ctx = ctx;
      await this.connectFeed(ctx, hp);
      void ctx.resume();
    } catch (e) {
      console.info("Web Audio недоступен:", e);
    }
    this.starting = false;
  }

  private async connectFeed(ctx: AudioContext, dest: AudioNode) {
    try {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const node = new AudioWorkletNode(ctx, "jet-feed", { numberOfInputs: 0, outputChannelCount: [1] });
      node.connect(dest);
      this.post = (d) => node.port.postMessage(d, [d.buffer]);
    } catch {
      // запасной путь: очередь коротких буферов
      let t = 0;
      this.post = (d) => {
        const b = ctx.createBuffer(1, d.length, SIM_RATE);
        b.getChannelData(0).set(d);
        const s = ctx.createBufferSource();
        s.buffer = b;
        s.connect(dest);
        if (t < ctx.currentTime + 0.02 || t > ctx.currentTime + 0.3) t = ctx.currentTime + 0.07;
        s.start(t);
        t += b.duration;
      };
    }
  }

  private garageIR(ctx: AudioContext) {
    const n = Math.floor(ctx.sampleRate * 0.7);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        lp += (Math.random() * 2 - 1 - lp) * 0.45;
        d[i] = lp * Math.exp((-7 * i) / n);
      }
    }
    return b;
  }

  feed(samples: Float32Array) {
    if (this.ctx && this.post && this.ctx.state === "running") this.post(samples);
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
  }

  /** тембр: полость звучит на своём резонансе, стенка — на своём */
  setBody(id: ContainerId, height: number, helmholtz: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = id === "glass" ? 210 / height : id === "alu" ? 92 / height : 125 / height;
    this.body.frequency.setTargetAtTime(Math.min(6000, f), t, 0.05);
    this.body.gain.setTargetAtTime(id === "glass" ? 4 : id === "alu" ? 11 : 9, t, 0.05);
    this.cavity.frequency.setTargetAtTime(Math.min(2500, Math.max(60, helmholtz)), t, 0.05);
  }

  loop(name: "gas" | "air" | "torch" | "fan", level: number) {
    const l = this.loops[name];
    if (this.ctx && l) l.g.gain.setTargetAtTime(level, this.ctx.currentTime, 0.06);
  }

  private burst(dur: number, freq: number, q: number, gain: number, type: BiquadFilterType = "bandpass", delay = 0, sweep = 1) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, freq * sweep), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.bus);
    s.start(t, Math.random());
    s.stop(t + dur + 0.02);
  }

  private tone(freq: number, dur: number, gain: number, delay = 0, to = freq) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  piezo() {
    this.burst(0.012, 4200, 2, 0.9);
    this.burst(0.03, 7000, 1, 0.5, "highpass", 0.012);
  }
  pour(liquid: boolean) {
    if (!liquid) return this.burst(0.7, 5200, 0.8, 0.18);
    for (let i = 0; i < 7; i++) this.tone(420 + Math.random() * 500, 0.07, 0.07, i * 0.09, 900 + Math.random() * 400);
  }
  slosh() {
    this.burst(0.16, 700, 1.4, 0.22, "bandpass", 0, 1.8);
  }
  puff() {
    this.burst(0.8, 1500, 0.5, 0.4, "bandpass", 0, 0.5);
  }
  crack() {
    this.burst(0.03, 6000, 3, 0.5);
    this.tone(3100, 0.05, 0.1);
  }
  explode(id: ContainerId, energy: number) {
    const g = 0.6 + energy * 0.9;
    this.burst(0.05, 3000, 0.5, g, "lowpass");
    this.burst(0.9, 900, 0.4, g, "lowpass", 0, 0.08);
    this.tone(95, 0.5, g, 0, 28);
    if (id === "glass") {
      for (let i = 0; i < 16; i++) this.tone(2200 + Math.random() * 5200, 0.12 + Math.random() * 0.2, 0.09, 0.06 + Math.random() * 0.9);
    } else {
      for (let i = 0; i < 5; i++) this.tone(420 + Math.random() * 900, 0.3, 0.12, 0.05 + i * 0.17 * Math.random() * 2);
    }
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
    this.post = null;
  }
}
