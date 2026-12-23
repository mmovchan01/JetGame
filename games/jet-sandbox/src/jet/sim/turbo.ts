/** Микротурбина класса 90–100 Н: одновальный центробежный компрессор и осевая турбина. */
export const TURBO = {
  rpmMax: 130000,
  rpmIdle: 38000,
  piMax: 2.7,
  flowMax: 0.24, // кг/с
  inertia: 3.2e-5, // кг·м²
  fuelMax: 0.0062, // кг/с керосина
};

const CPA = 1005;
const CPG = 1150;
const LHV = 43e6;

export type TurboEvent = "light" | "flameout" | "surge" | "destroyed" | "hotstart" | "ab";
export type EcuStage = "off" | "spool" | "gas" | "ramp" | "run" | "cool";

export class TurboSim {
  ambient = 288.15;
  rpm = 0;
  egt = 288.15;
  T4 = 288.15;
  pressure = 1; // степень повышения давления
  massFlow = 0;
  thrust = 0;
  fuelFlow = 0; // кг/с
  tankMl = 800;
  lit = false;
  wet = 0; // несгоревшее топливо в камере

  ecu = true;
  stage: EcuStage = "off";
  throttle = 0;
  starter = false;
  glow = false;
  valve = false;
  afterburner = false;
  abOn = false;

  surge = 0;
  damage = 0;
  destroyed = false;
  time = 0;
  metal = 288.15;
  events: TurboEvent[] = [];
  private stageT = 0;

  get n() {
    return this.rpm / TURBO.rpmMax;
  }

  autoStart() {
    if (this.destroyed || this.stage !== "off") return;
    this.ecu = true;
    this.stage = "spool";
    this.stageT = 0;
    this.throttle = 0;
  }

  shutdown() {
    this.valve = false;
    this.afterburner = false;
    this.throttle = 0;
    this.glow = false;
    this.starter = false;
    this.stage = this.rpm > 3000 ? "cool" : "off";
  }

  private control(dt: number) {
    const n = this.n;
    this.stageT += dt;
    let fuel = 0;
    if (!this.ecu) {
      this.stage = "off";
      return this.valve ? 0.0005 + this.throttle * (TURBO.fuelMax - 0.0005) : 0;
    }
    if (this.stage === "spool") {
      this.starter = true;
      this.glow = n > 0.035;
      if (n > 0.075) {
        this.stage = "gas";
        this.stageT = 0;
      }
    } else if (this.stage === "gas") {
      this.starter = n < 0.1;
      this.glow = true;
      this.valve = true;
      fuel = 0.00035;
      if (this.lit && this.stageT > 0.7) {
        this.stage = "ramp";
        this.stageT = 0;
      }
    } else if (this.stage === "ramp") {
      this.starter = n < 0.24;
      this.glow = n < 0.15;
      fuel = Math.min(0.00035 + this.stageT * 0.00028, this.massFlow * 0.022 + 0.00025);
      if (n > (TURBO.rpmIdle / TURBO.rpmMax) * 0.97) this.stage = "run";
      if (!this.lit && this.stageT > 1) this.shutdown();
    } else if (this.stage === "run") {
      this.starter = false;
      this.glow = false;
      const target = (TURBO.rpmIdle + this.throttle * (TURBO.rpmMax - TURBO.rpmIdle)) / TURBO.rpmMax;
      // установившийся расход плюс коррекция по оборотам, с ограничителями разгона
      const ss = 0.00085 + 0.0044 * Math.pow(target, 2.6);
      fuel = ss + (target - n) * 0.02;
      const max = this.massFlow * 0.0235 + 0.00035;
      const min = this.massFlow * 0.011 + 0.0003;
      fuel = Math.max(min, Math.min(max, fuel));
      if (this.egt > 1010) fuel *= 0.85;
      if (!this.lit) this.shutdown();
    } else if (this.stage === "cool") {
      this.starter = this.egt > 420 && n < 0.12;
      if (this.egt <= 420 && n < 0.02) {
        this.starter = false;
        this.stage = "off";
      }
    }
    return this.valve ? fuel : 0;
  }

  step(dt: number) {
    this.time += dt;
    let fuel = this.destroyed ? 0 : this.control(dt);
    if (this.tankMl <= 0) fuel = 0;
    const T1 = this.ambient;
    const n = Math.max(0, this.n);
    this.surge = Math.max(0, this.surge - dt);
    const stall = this.surge > 0 ? 0.35 + 0.25 * Math.sin(this.time * 90) : 1;

    this.pressure = 1 + (TURBO.piMax - 1) * n * n * stall;
    this.massFlow = this.destroyed ? 0 : TURBO.flowMax * Math.pow(n, 1.1) * stall;
    const m = Math.max(this.massFlow, 0.0012);
    const T2 = T1 * (1 + (Math.pow(this.pressure, 0.2857) - 1) / 0.74);

    this.fuelFlow = fuel;
    this.tankMl = Math.max(0, this.tankMl - (fuel / 800) * 1e6 * dt);

    // --- воспламенение и срыв пламени ---
    const far = fuel / m;
    if (!this.lit && fuel > 0 && this.glow) {
      this.lit = true;
      this.events.push(n < 0.05 ? "hotstart" : "light");
    }
    if (!this.lit && fuel > 0) this.wet = Math.min(1, this.wet + fuel * dt * 120);
    if (this.lit && (fuel <= 0 || (far < 0.006 && n > 0.2))) {
      this.lit = false;
      this.events.push("flameout");
    }
    let heat = this.lit ? fuel * LHV * 0.92 : 0;
    if (this.lit && this.wet > 0) {
      heat += this.wet * 30000;
      this.wet = Math.max(0, this.wet - dt * 2);
    }
    const target4 = this.lit ? Math.min(2300, T2 + heat / (m * CPG)) : this.ambient + (this.T4 - this.ambient) * (n > 0.02 ? 0.3 : 0.92);
    this.T4 += (target4 - this.T4) * Math.min(1, dt * (this.lit ? 14 : 2 + n * 10));

    if (this.lit && this.surge <= 0 && n > 0.2 && this.T4 > 1380 + 160 * n) {
      this.surge = 0.55;
      this.events.push("surge");
    }

    // --- баланс вала ---
    const Wc = this.massFlow * CPA * (T2 - T1);
    const piT = 1 + (this.pressure - 1) * (0.55 + 0.2 * (1 - n));
    const drop = 1 - Math.pow(1 / piT, 0.25);
    const Wt = this.destroyed ? 0 : 0.7 * this.massFlow * CPG * this.T4 * drop;
    const friction = (900 * n * n + 260 * n) * (this.destroyed ? 8 : 1) + (n > 0 ? 6 : 0);
    const starter = this.starter && n < 0.3 ? 420 * (1 - n / 0.3) : 0;
    const w = (this.rpm * Math.PI) / 30;
    const torque = (Wt - Wc - friction + starter) / Math.max(w, 260);
    this.rpm = Math.max(0, this.rpm + (torque / TURBO.inertia) * dt * (30 / Math.PI));

    const exhaust = this.massFlow > 0 ? this.T4 - (this.lit || n > 0.02 ? Wt / (m * CPG) : 0) : this.T4;
    this.egt += (Math.max(this.ambient, exhaust) - this.egt) * Math.min(1, dt * 3);
    this.metal += (this.egt - this.metal) * Math.min(1, dt * (this.lit ? 0.5 : 0.08 + n));

    // --- сопло и форсаж ---
    const P5 = (this.pressure * 0.97) / piT;
    const expand = P5 > 1.002 ? 1 - Math.pow(1 / P5, 0.25) : 0;
    this.abOn = this.afterburner && this.lit && n > 0.55 && this.tankMl > 0;
    let T7 = this.egt;
    let flow = this.massFlow;
    if (this.abOn) {
      T7 += (0.0075 * LHV * 0.75) / (m * CPG);
      flow += 0.0075;
      this.tankMl = Math.max(0, this.tankMl - (0.0075 / 800) * 1e6 * dt);
    }
    const F = flow * Math.sqrt(2 * CPG * T7 * expand) + (this.massFlow > 0 ? (P5 - 1) * 800 * 0.0022 : 0);
    this.thrust += (F - this.thrust) * Math.min(1, dt * 12);

    // --- перегрев ---
    if (this.egt > 1085) this.damage += Math.min(0.4, (this.egt - 1085) / 600) * dt;
    if (n > 1.06) this.damage += (n - 1.06) * 8 * dt;
    if (this.damage >= 1 && !this.destroyed) {
      this.destroyed = true;
      this.lit = false;
      this.stage = "off";
      this.valve = this.starter = false;
      this.events.push("destroyed");
    }
  }
}
