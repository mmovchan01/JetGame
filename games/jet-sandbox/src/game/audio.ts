import type { Sfx } from "./engine";

type Note = [freq: number, at: number, dur: number, vol?: number, wave?: OscillatorType, slide?: number];

const SOUNDS: Record<Sfx, Note[]> = {
  pick: [[520, 0, 0.05], [780, 0.05, 0.06]],
  drop: [[520, 0, 0.05], [390, 0.05, 0.06]],
  wash: [[900, 0, 0.05, 0.03, "triangle", 1300]],
  washed: [[784, 0, 0.06], [988, 0.06, 0.06], [1175, 0.12, 0.1]],
  train: [[196, 0, 0.08], [262, 0.07, 0.08], [330, 0.14, 0.1]],
  ready: [[1047, 0, 0.07], [1319, 0.08, 0.14]],
  warn: [[1480, 0, 0.05, 0.05], [1480, 0.09, 0.05, 0.05]],
  overfit: [[440, 0, 0.35, 0.08, "sawtooth", 90]],
  deploy: [[523, 0, 0.07], [659, 0.07, 0.07], [784, 0.14, 0.07], [1047, 0.21, 0.18]],
  bad: [[392, 0, 0.1], [330, 0.1, 0.1], [262, 0.2, 0.18]],
  nope: [[150, 0, 0.09, 0.05]],
  bug: [[300, 0, 0.05, 0.04, "sawtooth", 500], [300, 0.07, 0.05, 0.04, "sawtooth", 500]],
  squash: [[240, 0, 0.1, 0.09, "square", 60]],
  hit: [[330, 0, 0.18, 0.09, "sawtooth", 110]],
  oom: [[220, 0, 0.12, 0.08, "sawtooth"], [165, 0.13, 0.2, 0.08, "sawtooth"]],
  fixed: [[392, 0, 0.06], [587, 0.06, 0.06], [784, 0.12, 0.1]],
  coffee: [[440, 0, 0.3, 0.06, "square", 1400]],
  ticket: [[660, 0, 0.05, 0.045], [660, 0.08, 0.05, 0.045]],
  fail: [[294, 0, 0.14, 0.09], [220, 0.14, 0.14, 0.09], [147, 0.28, 0.3, 0.09]],
  trash: [[180, 0, 0.12, 0.07, "sawtooth", 70]],
};

const hz = (semi: number) => 220 * Math.pow(2, semi / 12);

// Четыре такта: Am F C G. Бас и арпеджио, 0 = ля малой октавы.
const CHORDS = [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]];
const ARP = [0, 1, 2, 1, 0, 2, 1, 2];
const LEAD = [12, null, 15, 12, null, 19, null, 17, 15, null, 12, null, 10, 12, null, null, 15, null, 19, 15, null, 22, null, 19, 17, null, 14, null, 10, null, 14, null];

class Chip {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private step = 0;
  private next = 0;
  muted = false;

  unlock() {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
        this.out = this.ctx.createGain();
        this.out.gain.value = this.muted ? 0 : 1;
        this.out.connect(this.ctx.destination);
      } catch {
        return;
      }
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.out) this.out.gain.value = m ? 0 : 1;
  }

  private note(f: number, at: number, dur: number, vol: number, wave: OscillatorType, slide?: number) {
    if (!this.ctx || !this.out) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(f, at);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, at + dur);
    g.gain.setValueAtTime(vol, at);
    g.gain.setValueAtTime(vol, at + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, at + dur);
    o.connect(g).connect(this.out);
    o.start(at);
    o.stop(at + dur + 0.01);
  }

  play(name: Sfx) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    for (const [f, at, dur, vol = 0.07, wave = "square", slide] of SOUNDS[name]) this.note(f, now + at, dur, vol, wave, slide);
  }

  jingle(win: boolean) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime + 0.1;
    const seq = win ? [3, 7, 10, 15, 10, 15, 19] : [12, 10, 7, 3, 0];
    seq.forEach((s, i) => this.note(hz(s + 12), now + i * 0.11, 0.1, 0.07, "square"));
  }

  /** Вызывается каждый кадр, пока идёт уровень. */
  music(level: number) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const sixteenth = 60 / Math.min(176, 116 + level * 6) / 2;
    if (this.next < now) this.next = now + 0.05;
    while (this.next < now + 0.12) {
      const i = this.step % 32;
      const chord = CHORDS[Math.floor(i / 8)];
      if (i % 2 === 0) this.note(hz(chord[0] - 12), this.next, sixteenth * 1.6, 0.06, "triangle");
      this.note(hz(chord[ARP[i % 8]] + 12), this.next, sixteenth * 0.5, 0.012, "square");
      const lead = LEAD[i];
      if (lead !== null && Math.floor(this.step / 32) % 2 === 1) this.note(hz(lead), this.next, sixteenth * 0.9, 0.022, "square");
      this.step++;
      this.next += sixteenth;
    }
  }
}

export const chip = new Chip();
