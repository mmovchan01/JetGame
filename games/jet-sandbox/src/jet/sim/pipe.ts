import { P_ATM, R } from "./data";

/** Бесклапанный пульсирующий двигатель (U-образная труба Локвуда–Хиллера) на пропане. */
export const PIPE = {
  V: 1.25e-3, // объём камеры сгорания, м³
  intake: { d: 0.046, L: 0.34 },
  tail: { d: 0.062, L: 1.15 },
};

const CV = 25;
const CP = CV + R;
const M = 0.029;
const STOICH = 0.0403;
const A_AIR = (1 - STOICH) / STOICH;
const LHV = 2044e3; // пропан, Дж/моль

/** Теплоотдача конвекцией и излучением, Вт. */
function loss(T: number, ambient: number, A: number) {
  return 16 * A * (T - ambient) + 5.67e-8 * 0.75 * A * (T ** 4 - ambient ** 4);
}

export class PipeSim {
  ambient = 293.15;
  nAir: number;
  nFuel = 0;
  nBurn = 0;
  T = 293.15;
  P = P_ATM;
  mIn = 0; // поток через впуск, плюс = наружу
  mTail = 0;
  vIn = 0;
  vTail = 0;
  metal = 293.15; // температура стенки камеры
  metalTail = 293.15;

  gas = 0; // положение вентиля 0..1
  blower = false;
  spark = false;
  running = false;
  private burnLeft = 0;
  burnRate = 0;
  private since = 1;
  private inflow = 0;
  private lastPulse = 0;
  private periods: number[] = [];
  private tailFill = 0;
  private prevP = P_ATM;
  time = 0;
  runTime = 0;
  thrust = 0;
  peakP = 0;
  fuelFlow = 0; // г/с
  heat = 0; // средняя тепловая мощность, Вт
  reason: "" | "lean" | "rich" | "gas" = "";
  events: ("ignite" | "start" | "out")[] = [];

  constructor() {
    this.nAir = (P_ATM * PIPE.V) / (R * this.ambient);
  }

  get frequency() {
    if (!this.running || this.periods.length < 4) return 0;
    return this.periods.length / this.periods.reduce((a, b) => a + b, 0);
  }
  get mixture() {
    const s = this.nAir + this.nFuel;
    return s > 0 ? this.nFuel / s : 0;
  }

  private port(m: number, dP: number, d: number, L: number, dt: number) {
    const A = (Math.PI * d * d) / 4;
    const rho = m >= 0 ? (this.P * M) / (R * this.T) : (P_ATM * M) / (R * this.ambient);
    const inertia = A / (L + 0.6 * d);
    const drag = 1.25 / (2 * rho * A * A);
    return (m + dt * inertia * dP) / (1 + dt * inertia * drag * Math.abs(m));
  }

  /** Обмен газом через один из каналов, возвращает новую внутреннюю энергию. */
  private exchange(m: number, isTail: boolean, n: number, U: number, dt: number) {
    const moles = (Math.abs(m) / M) * dt;
    if (m > 0) {
      const k = Math.min(0.3, moles / n);
      this.nAir -= this.nAir * k;
      this.nFuel -= this.nFuel * k;
      this.nBurn -= this.nBurn * k;
      if (isTail) this.tailFill = Math.min(0.02, this.tailFill + moles);
      return U - k * n * CP * this.T;
    }
    // из выхлопной трубы сначала возвращаются горячие продукты, потом свежий воздух
    const back = isTail ? Math.min(moles, this.tailFill) : 0;
    this.tailFill -= back;
    this.nBurn += back;
    this.nAir += moles - back;
    this.inflow += moles - back;
    return U + back * CP * 900 + (moles - back) * CP * this.ambient;
  }

  step(dt: number) {
    this.time += dt;
    let n = this.nAir + this.nFuel + this.nBurn;
    this.P = (n * R * this.T) / PIPE.V;
    const dP = this.P - P_ATM;
    this.mIn = this.port(this.mIn, dP, PIPE.intake.d, PIPE.intake.L, dt);
    this.mTail = this.port(this.mTail, dP, PIPE.tail.d, PIPE.tail.L, dt);
    const Ai = (Math.PI * PIPE.intake.d ** 2) / 4;
    const At = (Math.PI * PIPE.tail.d ** 2) / 4;
    const rhoCh = (this.P * M) / (R * this.T);
    this.vIn = this.mIn / ((this.mIn > 0 ? rhoCh : 1.2) * Ai);
    this.vTail = this.mTail / ((this.mTail > 0 ? rhoCh : 0.5) * At);

    let U = n * CV * this.T;
    U = this.exchange(this.mIn, false, n, U, dt);
    U = this.exchange(this.mTail, true, n, U, dt);
    if (this.blower) {
      const add = 2 * dt;
      this.nAir += add;
      if (!this.running) this.inflow += add;
      U += add * CP * this.ambient;
    }
    const fuelIn = this.gas * 0.2 * dt;
    this.nFuel += fuelIn;
    this.fuelFlow = this.gas * 0.2 * 44;

    n = this.nAir + this.nFuel + this.nBurn;
    this.T = U / (n * CV);

    // --- горение ---
    this.burnRate = 0;
    if (this.burnLeft > 0) {
      const burn = Math.max(0, Math.min((this.burnLeft / 0.0007) * dt + 0.2 * dt, this.burnLeft, this.nFuel, this.nAir / A_AIR));
      this.nFuel -= burn;
      this.nAir -= burn * A_AIR;
      this.nBurn += burn * (1 + A_AIR) * 1.03;
      this.burnLeft -= burn;
      this.burnRate = burn / dt;
      this.T += (burn * LHV * 0.62) / (this.nAir + this.nFuel + this.nBurn) / CV;
      if (burn <= 0 || this.burnLeft < 1e-6) {
        this.burnLeft = 0;
        this.since = 0;
        this.inflow = 0;
      }
    } else {
      this.since += dt;
    }

    const h = 40 + 0.5 * Math.min(300, Math.abs(this.vTail));
    this.T -= (this.T - this.metal) * Math.min(0.5, (h * 0.07 * dt) / (n * CV));
    this.T = Math.max(230, Math.min(2600, this.T));

    // порция у форсунки: весь пар топлива и часть только что вошедшего воздуха
    const pocket = Math.min(this.nAir, this.inflow * 0.52);
    const x = this.nFuel / Math.max(1e-9, this.nFuel + pocket);
    const flammable = x > 0.021 && x < 0.11;
    const rising = this.prevP < P_ATM && this.P >= P_ATM; // критерий Рэлея: тепло в такт давлению
    this.prevP = this.P;
    if (!this.running) {
      const all = this.mixture;
      if (this.spark && this.burnLeft === 0 && all > 0.021 && all < 0.11 && this.since > 0.05) {
        this.running = true;
        this.runTime = 0;
        this.periods = [];
        this.lastPulse = this.time;
        this.burnLeft = Math.min(this.nFuel, this.nAir / A_AIR) * 0.5;
        this.events.push("start");
      }
    } else {
      this.runTime += dt;
      const hot = this.T > 420 || this.metal > 900 || this.spark;
      if (this.burnLeft === 0 && this.since > 0.0016 && rising && flammable && hot) {
        this.burnLeft = Math.min(this.nFuel, pocket / A_AIR) * 0.9;
        const period = this.time - this.lastPulse;
        this.lastPulse = this.time;
        this.periods.push(period);
        if (this.periods.length > 24) this.periods.shift();
        this.events.push("ignite");
      } else if (this.since > 0.032) {
        if (this.blower) this.since = 0.01;
        else {
          this.running = false;
          this.reason = this.gas < 0.05 ? "gas" : x >= 0.11 ? "rich" : "lean";
          this.events.push("out");
        }
      }
    }

    // --- нагрев стали от тепловыделения, охлаждение конвекцией и излучением ---
    this.heat += ((this.burnRate * LHV) - this.heat) * Math.min(1, dt / 0.15);
    this.metal += (0.1 * this.heat - loss(this.metal, this.ambient, 0.14)) * (dt / 480);
    this.metalTail += (0.05 * this.heat - loss(this.metalTail, this.ambient, 0.24)) * (dt / 620);

    const F = this.running ? (Math.max(0, this.mIn * this.vIn) * (this.mIn > 0 ? 1 : 0) + Math.max(0, this.mTail * this.vTail) * (this.mTail > 0 ? 1 : 0)) * 0.3 : 0;
    this.thrust += (F - this.thrust) * Math.min(1, dt / 0.15);
    this.peakP = Math.max(dP, this.peakP * (1 - Math.min(1, dt / 0.2)));
  }
}
