/**
 * Синтез звука из состояния симуляции.
 * Всё генерируется: шум, осцилляторы, фильтры — никаких сэмплов.
 */

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  // пульсоджет
  private pjOsc: OscillatorNode | null = null;
  private pjOsc2: OscillatorNode | null = null;
  private pjGain: GainNode | null = null;
  private pjNoise: AudioBufferSourceNode | null = null;
  private pjNoiseGain: GainNode | null = null;
  private pjFilter: BiquadFilterNode | null = null;

  // турбина
  private whine: OscillatorNode | null = null;
  private whineGain: GainNode | null = null;
  private roar: AudioBufferSourceNode | null = null;
  private roarGain: GainNode | null = null;
  private roarFilter: BiquadFilterNode | null = null;

  private started = false;

  init() {
    if (this.ctx) return;
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);

    // белый шум
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // фон цеха: тихий гул трансформатора
    const hum = this.ctx.createOscillator();
    hum.type = 'sine';
    hum.frequency.value = 50;
    const humG = this.ctx.createGain();
    humG.gain.value = 0.012;
    hum.connect(humG).connect(this.master);
    hum.start();

    const airNoise = this.ctx.createBufferSource();
    airNoise.buffer = buf;
    airNoise.loop = true;
    const airF = this.ctx.createBiquadFilter();
    airF.type = 'lowpass';
    airF.frequency.value = 420;
    const airG = this.ctx.createGain();
    airG.gain.value = 0.02;
    airNoise.connect(airF).connect(airG).connect(this.master);
    airNoise.start();
  }

  resume() {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  private ensurePulse() {
    if (this.pjOsc || !this.ctx || !this.noiseBuf) return;
    const c = this.ctx;
    const g = c.createGain();
    g.gain.value = 0;
    const o1 = c.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 120;
    const o2 = c.createOscillator();
    o2.type = 'square';
    o2.frequency.value = 240;
    const g2 = c.createGain();
    g2.gain.value = 0.35;
    const filt = c.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 700;
    filt.Q.value = 0.9;
    o1.connect(filt);
    o2.connect(g2).connect(filt);
    filt.connect(g).connect(this.master!);
    o1.start(); o2.start();

    const noise = c.createBufferSource();
    noise.buffer = this.noiseBuf;
    noise.loop = true;
    const ng = c.createGain();
    ng.gain.value = 0;
    const nf = c.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 900;
    nf.Q.value = 0.6;
    noise.connect(nf).connect(ng).connect(this.master!);
    noise.start();

    this.pjOsc = o1; this.pjOsc2 = o2; this.pjGain = g;
    this.pjNoise = noise; this.pjNoiseGain = ng; this.pjFilter = nf;
  }

  private ensureTurbine() {
    if (this.whine || !this.ctx || !this.noiseBuf) return;
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.value = 300;
    const g = c.createGain();
    g.gain.value = 0;
    o.connect(g).connect(this.master!);
    o.start();
    const noise = c.createBufferSource();
    noise.buffer = this.noiseBuf;
    noise.loop = true;
    const ng = c.createGain();
    ng.gain.value = 0;
    const nf = c.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 500;
    nf.Q.value = 0.5;
    noise.connect(nf).connect(ng).connect(this.master!);
    noise.start();
    this.whine = o; this.whineGain = g;
    this.roar = noise; this.roarGain = ng; this.roarFilter = nf;
  }

  /** Обновление звука пульсоджета */
  updatePulse(freq: number, intensity: number, running: boolean, rough: number) {
    this.ensurePulse();
    if (!this.ctx || !this.pjOsc || !this.pjGain) return;
    const t = this.ctx.currentTime;
    const f = Math.max(20, freq);
    this.pjOsc.frequency.setTargetAtTime(f, t, 0.02);
    this.pjOsc2!.frequency.setTargetAtTime(f * 2, t, 0.02);
    this.pjFilter!.frequency.setTargetAtTime(Math.min(4000, 300 + f * 4), t, 0.05);
    const target = running ? 0.055 + 0.09 * intensity : 0;
    this.pjGain.gain.setTargetAtTime(target, t, 0.04);
    this.pjNoiseGain!.gain.setTargetAtTime(running ? 0.02 + 0.05 * rough : 0, t, 0.05);
  }

  /** Обновление звука турбины: обороты, температура, режим */
  updateTurbine(nRpm: number, running: boolean, starter: boolean, egt: number, surge: boolean) {
    this.ensureTurbine();
    if (!this.ctx || !this.whine || !this.whineGain) return;
    const t = this.ctx.currentTime;
    // частота вращения вала в Гц + гармоники турбины
    const shaft = (nRpm / 60) * 3;
    this.whine.frequency.setTargetAtTime(Math.max(20, shaft), t, 0.05);
    const g = running || starter ? 0.02 + Math.min(0.05, nRpm / 400000) : 0;
    this.whineGain.gain.setTargetAtTime(g, t, 0.08);
    this.roarGain!.gain.setTargetAtTime(running ? 0.05 + 0.05 * Math.min(1, egt / 700) : 0, t, 0.1);
    this.roarFilter!.frequency.setTargetAtTime(surge ? 180 : 400 + Math.min(1800, nRpm * 0.09), t, 0.1);
    this.roarFilter!.Q.value = surge ? 3 : 0.6;
  }

  /** Одиночный щелчок/хлопок */
  click(kind: 'pick' | 'place' | 'switch' | 'crack' | 'spark') {
    if (!this.ctx || !this.master) return;
    const c = this.ctx;
    const t = c.currentTime;
    const dur = kind === 'crack' ? 0.35 : 0.09;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf!;
    const f = c.createBiquadFilter();
    f.type = kind === 'spark' ? 'highpass' : 'bandpass';
    f.frequency.value = kind === 'crack' ? 2600 : kind === 'pick' ? 1800 : kind === 'place' ? 900 : 2400;
    f.Q.value = kind === 'crack' ? 0.7 : 2.2;
    const g = c.createGain();
    g.gain.setValueAtTime(kind === 'crack' ? 0.5 : 0.22, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
    if (kind === 'place') {
      // металлический «прищелк» зажима
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(320, t);
      o.frequency.exponentialRampToValueAtTime(160, t + 0.12);
      const og = c.createGain();
      og.gain.setValueAtTime(0.12, t);
      og.gain.exponentialRampToValueAtTime(0.0005, t + 0.14);
      o.connect(og).connect(this.master);
      o.start(t); o.stop(t + 0.16);
    }
  }

  /** Шаг */
  footstep() {
    if (!this.ctx || !this.master) return;
    const c = this.ctx;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf!;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const g = c.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.1);
    src.connect(f).connect(g).connect(this.master);
    src.start(t); src.stop(t + 0.12);
  }

  stopAll() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.pjGain?.gain.setTargetAtTime(0, t, 0.05);
    this.whineGain?.gain.setTargetAtTime(0, t, 0.05);
    this.roarGain?.gain.setTargetAtTime(0, t, 0.05);
  }
}

export const audio = new AudioEngine();
