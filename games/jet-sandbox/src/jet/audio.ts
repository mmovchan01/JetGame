import type { JarSim } from "./sim/jar";
import type { PipeSim } from "./sim/pipe";
import { TURBO, type TurboSim } from "./sim/turbo";

/** Двухполюсный фильтр (biquad). */
class Filter {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  set(type: "lp" | "bp" | "hp", f: number, q: number, sr: number) {
    const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr;
    const al = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    const a0 = 1 + al;
    if (type === "lp") {
      this.b0 = (1 - c) / 2 / a0;
      this.b1 = (1 - c) / a0;
      this.b2 = this.b0;
    } else if (type === "hp") {
      this.b0 = (1 + c) / 2 / a0;
      this.b1 = -(1 + c) / a0;
      this.b2 = this.b0;
    } else {
      this.b0 = al / a0;
      this.b1 = 0;
      this.b2 = -al / a0;
    }
    this.a1 = (-2 * c) / a0;
    this.a2 = (1 - al) / a0;
    return this;
  }
  run(x: number) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Шум, который «замедляется» вместе со временем симуляции. */
class Noise {
  private hold = 0;
  private phase = 1;
  run(rate: number) {
    this.phase += rate;
    if (this.phase >= 1) {
      this.phase %= 1;
      this.hold = Math.random() * 2 - 1;
    }
    return this.hold;
  }
}

export class JarVoice {
  private prev = 0;
  private noise = new Noise();
  private jet = new Filter();
  private roar = new Filter();
  private body = new Filter();
  private dc = new Filter();
  private key = "";

  sample(s: JarSim, scale: number, sr: number) {
    const key = s.cfg.vessel + s.cfg.hole + scale + sr;
    if (key !== this.key) {
      this.key = key;
      const slow = Math.max(0.12, scale);
      // резонанс сосуда как бутылки: собственный «гудок» банки
      const helm = (460 / (2 * Math.PI)) * Math.sqrt((Math.PI * s.cfg.hole ** 2) / 4 / (s.vessel.volume * (s.cfg.hole + s.cfg.tube)));
      this.body.set("bp", helm * slow, s.vessel.metal ? 14 : 7, sr);
      this.jet.set("bp", 2100 * slow, 0.8, sr);
      this.roar.set("lp", 520 * slow, 0.7, sr);
      this.dc.set("hp", 22, 0.7, sr);
    }
    const dm = ((s.mdot - this.prev) * sr) / scale; // производная расхода по времени симуляции
    this.prev = s.mdot;
    const mono = Math.max(-1.5, Math.min(1.5, dm / 9));
    const n = this.noise.run(Math.max(0.12, scale));
    const v = Math.min(2, Math.abs(s.velocity) / 120);
    const jet = this.jet.run(n) * v * v;
    const burn = this.roar.run(n) * Math.min(1, s.burnRate / 0.03);
    const thump = s.mdot * 28;
    const ring = this.body.run(mono + burn * 0.6);
    return this.dc.run(mono * 0.22 + thump * 0.5 + jet * 0.32 + burn * 1.1 + ring * (s.vessel.metal ? 1.6 : 0.9));
  }
}

export class PipeVoice {
  private prev = 0;
  private noise = new Noise();
  private jet = new Filter();
  private tube = new Filter();
  private roar = new Filter();
  private dc = new Filter();
  private blow = new Filter();
  private key = "";

  sample(s: PipeSim, scale: number, sr: number) {
    const key = "" + scale + sr;
    if (key !== this.key) {
      this.key = key;
      const slow = Math.max(0.12, scale);
      this.jet.set("bp", 1500 * slow, 0.6, sr);
      this.tube.set("bp", 205 * slow, 5, sr);
      this.roar.set("lp", 900 * slow, 0.7, sr);
      this.blow.set("bp", 900, 0.5, sr);
      this.dc.set("hp", 30, 0.7, sr);
    }
    const q = s.mIn + s.mTail;
    const dm = ((q - this.prev) * sr) / scale;
    this.prev = q;
    const mono = Math.tanh(dm / 700);
    const n = this.noise.run(Math.max(0.12, scale));
    const v = Math.min(1.6, (Math.abs(s.vTail) + Math.abs(s.vIn)) / 500);
    const burn = Math.min(1, s.burnRate / 0.4);
    let y = mono * 0.7 + this.tube.run(mono) * 1.3 + this.jet.run(n) * v * v * 0.6 + this.roar.run(n) * burn * 1.1;
    if (s.blower) y += this.blow.run(Math.random() * 2 - 1) * 0.35;
    if (!s.running && s.gas > 0 && (s.blower || s.spark)) y += (Math.random() - 0.5) * 0.03 * s.gas;
    return this.dc.run(y * (s.running ? 1.15 : 0.8));
  }
}

export class TurboVoice {
  private p1 = 0;
  private p2 = 0;
  private p3 = 0;
  private noise = new Noise();
  private roar = new Filter();
  private hiss = new Filter();
  private ab = new Filter();
  private bang = 0;
  private lastSurge = 0;
  private count = 0;

  sample(s: TurboSim, scale: number, sr: number) {
    const n = Math.max(0, s.n);
    const slow = Math.max(0.12, scale);
    if (this.count++ % 256 === 0) {
      this.roar.set("lp", (180 + 1700 * n * n) * slow, 0.6, sr);
      this.hiss.set("bp", (1800 + 3600 * n) * slow, 0.7, sr);
      this.ab.set("lp", 170 * slow, 1.4, sr);
    }
    const f = (s.rpm / 60) * scale;
    this.p1 = (this.p1 + f / sr) % 1;
    this.p2 = (this.p2 + (f * 6) / sr) % 1;
    this.p3 = (this.p3 + (f * 3.01) / sr) % 1;
    const spin = Math.min(1, s.rpm / 9000);
    const blade = f * 6 < sr * 0.4 ? Math.sin(this.p2 * 2 * Math.PI) * 0.06 : 0;
    const whine = (Math.sin(this.p1 * 2 * Math.PI) * 0.09 + Math.sin(this.p3 * 2 * Math.PI) * 0.035 + blade) * spin * (0.45 + 0.55 * n);
    const w = this.noise.run(slow);
    const thrust = Math.max(0, s.thrust) / 100;
    let y = whine + this.roar.run(w) * (Math.pow(thrust, 0.8) * 1.5 + (s.lit ? 0.16 : 0)) + this.hiss.run(w) * n * n * 0.35;
    if (s.abOn) y += this.ab.run(w) * 4.5;
    if (s.surge > this.lastSurge + 0.2) this.bang = 1;
    this.lastSurge = s.surge;
    if (this.bang > 0.001) {
      y += w * this.bang * 1.4;
      this.bang *= 1 - 9 / sr;
    }
    if (s.starter) y += Math.sin(this.p1 * 2 * Math.PI * 11) * 0.018 * (1 - s.rpm / TURBO.rpmMax);
    return y;
  }
}

export class Sound {
  ctx: AudioContext | null = null;
  muted = false;
  private master: GainNode | null = null;
  private bus: GainNode | null = null;
  private nextTime = 0;
  private noiseBuf: AudioBuffer | null = null;
  private hissNodes: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  unlock() {
    if (!this.ctx) {
      try {
        const ctx = new AudioContext();
        this.ctx = ctx;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.ratio.value = 8;
        this.master = ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.85;
        this.master.connect(comp).connect(ctx.destination);
        this.bus = ctx.createGain();
        this.bus.connect(this.master);
        // отзвук гаража
        const len = Math.floor(ctx.sampleRate * 0.9);
        const ir = ctx.createBuffer(2, len, ctx.sampleRate);
        for (let ch = 0; ch < 2; ch++) {
          const d = ir.getChannelData(ch);
          for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2) * (i < 300 ? i / 300 : 1);
        }
        const verb = ctx.createConvolver();
        verb.buffer = ir;
        const wet = ctx.createGain();
        wet.gain.value = 0.2;
        this.bus.connect(verb).connect(wet).connect(this.master);
        this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch {
        this.ctx = null;
        return;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.85;
  }

  get sampleRate() {
    return this.ctx?.sampleRate ?? 48000;
  }

  /** Сколько отсчётов (и шагов физики) нужно сделать в этом кадре. */
  frames(dt: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return Math.round(Math.min(dt, 0.05) * this.sampleRate);
    const now = ctx.currentTime;
    if (this.nextTime < now + 0.005 || this.nextTime > now + 0.4) this.nextTime = now + 0.035;
    return Math.max(0, Math.min(Math.round(this.sampleRate * 0.09), Math.round((now + 0.09 - this.nextTime) * this.sampleRate)));
  }

  push(data: Float32Array) {
    const ctx = this.ctx;
    if (!ctx || !this.bus || ctx.state !== "running" || data.length === 0) return;
    const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
    const out = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) out[i] = Math.tanh(data[i] * 0.9) * 0.8;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.bus);
    src.start(this.nextTime);
    this.nextTime += data.length / ctx.sampleRate;
  }

  // --- разовые звуки мастерской ---

  private burst(at: number, dur: number, type: BiquadFilterType, freq: number, q: number, vol: number, sweep?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.bus || !this.noiseBuf || this.muted) return;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.01, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.bus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  private tone(at: number, freq: number, dur: number, vol: number, wave: OscillatorType = "sine", to?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.bus || this.muted) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  flint() {
    this.burst(0, 0.05, "highpass", 3500, 0.7, 0.5);
    this.burst(0.07, 0.06, "highpass", 2800, 0.7, 0.35);
    this.burst(0.1, 0.5, "bandpass", 900, 0.8, 0.07);
  }
  pour(dur: number) {
    this.burst(0, dur, "bandpass", 700, 2.5, 0.18, 1900);
    for (let t = 0.1; t < dur - 0.1; t += 0.07 + Math.random() * 0.08) this.tone(t, 380 + Math.random() * 500, 0.05, 0.07, "sine", 900 + Math.random() * 600);
  }
  screw() {
    for (let i = 0; i < 5; i++) this.burst(i * 0.07, 0.04, "bandpass", 2600 + i * 120, 9, 0.35);
  }
  clink() {
    this.tone(0, 2300, 0.25, 0.09);
    this.tone(0, 3710, 0.16, 0.05);
    this.burst(0, 0.02, "highpass", 4000, 0.7, 0.2);
  }
  slosh() {
    for (let i = 0; i < 9; i++) {
      this.burst(i * 0.11, 0.1, "bandpass", 500 + Math.random() * 700, 2, 0.22);
      this.tone(i * 0.11 + 0.03, 180 + Math.random() * 200, 0.07, 0.06, "sine", 520);
    }
  }
  crack() {
    this.burst(0, 0.09, "highpass", 2500, 0.7, 0.9);
    this.tone(0, 4200, 0.3, 0.1);
    this.tone(0.02, 3100, 0.2, 0.08);
  }
  shatter() {
    this.burst(0, 0.35, "highpass", 1800, 0.7, 1);
    for (let i = 0; i < 26; i++) this.tone(Math.random() * 0.6, 1800 + Math.random() * 5000, 0.05 + Math.random() * 0.2, 0.05);
  }
  pop() {
    this.burst(0, 0.3, "lowpass", 900, 0.7, 1.2, 120);
    this.tone(0, 160, 0.25, 0.5, "sine", 45);
    this.tone(0.55, 1500, 0.2, 0.08);
    this.tone(0.8, 1900, 0.15, 0.05);
  }
  splash() {
    this.burst(0, 0.7, "bandpass", 2600, 0.7, 0.55, 700);
    this.burst(0.15, 1.4, "highpass", 4500, 0.7, 0.16);
  }
  whoosh() {
    this.burst(0, 0.45, "lowpass", 1400, 0.8, 0.55, 200);
  }
  bang() {
    this.burst(0, 0.5, "lowpass", 1600, 0.7, 1.4, 90);
    this.tone(0, 110, 0.4, 0.7, "sine", 35);
  }
  chime() {
    [784, 988, 1175, 1568].forEach((f, i) => this.tone(i * 0.08, f, 0.35, 0.09, "triangle"));
  }
  ui() {
    this.burst(0, 0.025, "bandpass", 2400, 4, 0.22);
  }
  motor(dur: number) {
    this.tone(0, 90, dur, 0.04, "sawtooth", 140);
  }

  /** Непрерывное шипение (огнетушитель, газ из баллона). */
  setHiss(level: number, freq = 3000) {
    const ctx = this.ctx;
    if (!ctx || !this.bus || !this.noiseBuf) return;
    if (!this.hissNodes) {
      if (level <= 0) return;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(f).connect(gain).connect(this.bus);
      src.start();
      this.hissNodes = { src, gain };
    }
    this.hissNodes.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.05);
  }
}
