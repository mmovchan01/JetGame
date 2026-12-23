import { CONTAINERS, FUELS, type ContainerSpec, type EngineConfig, type FuelSpec } from "./configs";

/**
 * Нульмерная модель камеры с одним отверстием (горшок Рейнста).
 *
 * Состояние: массы воздуха (перемешанного и ещё нет), паров топлива и продуктов,
 * температура газа, скорость газовой пробки в горле, жидкость на дне, три узла стенки.
 * Частота нигде не задаётся: она получается из цикла
 * «сгорание -> выхлоп -> остывание и разрежение -> впуск -> повторное воспламенение».
 */

export const PA = 101325;
export const T0 = 293;
const R = 287;
const CP = 1300;
const CV = CP - R;
const GAMMA = CP / CV;
const RHO0 = PA / (R * T0);
const RU = 8.314;
const SIGMA = 5.67e-8;
/** критическое отношение давлений: выше него истечение звуковое */
export const NPR_CRIT = Math.pow((GAMMA + 1) / 2, GAMMA / (GAMMA - 1));
const CHOKE = Math.sqrt(GAMMA / R) * Math.pow(2 / (GAMMA + 1), (GAMMA + 1) / (2 * (GAMMA - 1)));

/** Полуэмпирические коэффициенты, подобранные под опыт Рейнста (банка 370 мл, отверстие 13 мм, около 20 Гц). */
export const CAL = {
  evapHeat: 48,
  evapSkin: 0.74,
  wetGain: 0.73,
  extinct: 0.48,
  locCold: 0.525,
  locSlope: 0.29,
  turbGain: 5.3,
  mixTurb: 736,
  coolTurb: 54,
  flameTurb: 11.3,
  emberTau: 0.09,
  seedEmber: 30,
};

export const JET_N = 64;
export const JET_LEN = 0.42;
const JET_DY = JET_LEN / JET_N;

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

export type Failure = null | "overpressure" | "thermal" | "melt";
export type IgnitionResult =
  | "none"
  | "ok"
  | "nofuel"
  | "lean"
  | "rich"
  | "stratified"
  | "quench"
  | "no-oxygen";

/** То, что видит глаз (или стробоскоп) в данный момент. */
export interface VisualFrame {
  flame: number;
  heat: number;
  T: number;
  P: number;
  u: number;
  phi: number;
  npr: number;
  ext: number;
}

export class PulsejetSim {
  cfg!: EngineConfig;
  spec!: ContainerSpec;
  fuel!: FuelSpec;

  // геометрия
  r = 0;
  h = 0;
  Vch = 0;
  D = 0;
  A = 0;
  Leff = 0;
  neckL = 0;
  sLid = 0;
  sWall = 0;
  sBot = 0;
  lc = 0;

  // газ
  mA = 0;
  mU = 0;
  mF = 0;
  mP = 0;
  T = T0;
  Tu = T0;
  P = PA;
  u = 0;
  mdot = 0;
  // жидкость
  mL = 0;
  TL = T0;
  // стенка: низ, верх, крышка
  Tw: [number, number, number] = [T0, T0, T0];
  Tmax: [number, number, number] = [T0, T0, T0];
  soot = 0;
  gradT = 0;
  /** смоченность стенок после взбалтывания 0..1 */
  wet = 0;
  damage = 0;
  failure: Failure = null;

  // горение
  fl = 0;
  ember = 0;
  strat = 0;
  heatRate = 0;
  ext = 0;
  turb = 0;
  plugM = 0;
  plugT = T0;

  // управление
  gasFeed = 0; // кг/с
  airFeed = 0; // кг/с
  dosing = 0; // кг газа, осталось впустить
  shaking = false;
  torch = false;
  spark = 0;
  cooling = false;
  lastIgnition: IgnitionResult = "none";

  // тяга
  thrust = 0;
  thrustAvg = 0;
  thrustPeak = 0;
  pPeak = 0;
  pMin = 0;
  loadCell = 0;

  // измерение цикла
  time = 0;
  period = 0;
  freq = 0;
  jitter = 0;
  pulses = 0;
  lastPulseT = -1;
  private armed = true;
  private periods: number[] = [];
  private pLP = 0;
  pRms = 0;
  heatAvg = 0;
  airIn = 0;
  fuelIn = 0;
  burnT = 0;
  private outFuel = 0;

  // струя: тепло, топливо, скорость вдоль оси
  jetH = new Float32Array(JET_N);
  jetF = new Float32Array(JET_N);
  jetV = new Float32Array(JET_N);
  private jetTick = 0;

  private seed = 1234567;
  private noise = 0;

  constructor(cfg: EngineConfig) {
    this.configure(cfg);
  }

  private rand() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  configure(cfg: EngineConfig) {
    this.cfg = { ...cfg };
    this.spec = CONTAINERS[cfg.container];
    this.fuel = FUELS[cfg.fuel];
    const s = this.spec.sizes[cfg.size];
    this.r = s.r;
    this.h = s.h;
    this.Vch = Math.PI * s.r * s.r * s.h;
    this.sBot = Math.PI * s.r * s.r;
    this.setNeck(cfg.holeMm, cfg.neckMm);
    this.sWall = 2 * Math.PI * s.r * s.h;
    this.lc = Math.cbrt(this.Vch) / 2;
    this.reset();
  }

  /** Горло можно менять на ходу (крышка-диафрагма): состояние газа сохраняется. */
  setNeck(holeMm: number, neckMm: number) {
    this.cfg.holeMm = holeMm;
    this.cfg.neckMm = neckMm;
    this.D = holeMm / 1000;
    this.A = (Math.PI * this.D * this.D) / 4;
    this.neckL = neckMm / 1000;
    // длина горла + присоединённая масса с двух сторон (0.85R фланец + 0.61R свободный край)
    this.Leff = 0.0006 + this.neckL + (0.85 + (neckMm > 2 ? 0.61 : 0.85)) * (this.D / 2);
    this.sLid = Math.max(this.sBot - this.A, 1e-5);
  }

  /** Новая чистая банка с воздухом при выбранной начальной температуре. */
  reset() {
    const Ts = 273 + this.cfg.startC;
    this.mA = (PA * this.Vch) / (R * Ts);
    this.mU = this.mF = this.mP = 0;
    this.T = this.Tu = Ts;
    this.P = PA;
    this.u = this.mdot = 0;
    this.mL = 0;
    this.TL = Ts;
    this.Tw = [Ts, Ts, Ts];
    this.Tmax = [Ts, Ts, Ts];
    this.soot = this.gradT = this.damage = 0;
    this.failure = null;
    this.fl = this.wet = this.ember = this.strat = this.heatRate = this.ext = this.turb = 0;
    this.plugM = 0;
    this.plugT = T0;
    this.dosing = this.spark = 0;
    this.shaking = this.torch = false;
    this.lastIgnition = "none";
    this.thrust = this.thrustAvg = this.thrustPeak = this.pPeak = this.pMin = this.loadCell = 0;
    this.period = this.freq = this.jitter = this.pulses = 0;
    this.lastPulseT = -1;
    this.periods = [];
    this.armed = true;
    this.pLP = this.pRms = this.heatAvg = this.airIn = this.fuelIn = this.burnT = this.outFuel = 0;
    this.jetH.fill(0);
    this.jetF.fill(0);
    this.jetV.fill(0);
  }

  addDose(ml: number) {
    if (this.fuel.liquid) {
      this.mL += ml * 1e-6 * this.fuel.rho;
      this.mL = Math.min(this.mL, this.Vch * 0.4 * this.fuel.rho);
    } else {
      this.dosing += ml * 1e-6 * this.fuel.rho;
    }
    this.strat *= 0.5;
  }

  /** продуть банку воздухом: пары и продукты уходят, жидкость остаётся */
  purge() {
    this.mA = (PA * this.Vch) / (R * this.T);
    this.mU = this.mF = this.mP = 0;
    this.dosing = 0;
    this.fl = this.ember = this.ext = 0;
    this.strat = 0;
    this.lastIgnition = "none";
  }

  /** φ всей несгоревшей смеси */
  get phi() {
    const a = this.mA + this.mU;
    return a > 1e-9 ? (this.mF * this.fuel.afr) / a : 99;
  }

  /** φ у горла, где подносят искру */
  get phiNeck() {
    return this.phi * (0.12 + 0.88 * this.strat);
  }

  get soundSpeed() {
    return Math.sqrt(GAMMA * R * this.T);
  }

  /** Классический резонанс Гельмгольца для текущей температуры газа */
  helmholtz(T = this.T) {
    return (Math.sqrt(GAMMA * R * T) / (2 * Math.PI)) * Math.sqrt(this.A / (this.Vch * this.Leff));
  }

  get burstNow() {
    const s = this.spec;
    const hot = Math.max(this.Tw[1], this.Tw[2] * 0.96);
    const k = 1 - clamp((hot - s.softStart) / (s.softEnd - s.softStart), 0, 0.97);
    return s.burst * k;
  }

  /** доля исчерпанной прочности 0..1+ */
  get load() {
    const p = Math.abs(this.P - PA) / this.burstNow;
    const th = this.spec.id === "glass" ? this.gradT / 105 : 0;
    return p + th;
  }

  get running() {
    return this.time - this.lastPulseT < 0.35 && this.pulses > 3 && this.heatAvg > 60 && this.pRms > 3600;
  }

  get burning() {
    return this.heatAvg > 40 || this.ext > 0.03;
  }

  sparkNow() {
    this.spark = 0.012;
    this.lastIgnition = this.diagnose();
    return this.lastIgnition;
  }

  /** Почему искра (не) поджигает смесь прямо сейчас */
  diagnose(): IgnitionResult {
    const f = this.fuel;
    if (this.mF < 1e-8 && this.mL < 1e-7 && this.gasFeed <= 0) return "nofuel";
    if (this.D < 0.003) return "quench";
    const ya = (this.mA + this.mU) / (this.mA + this.mU + this.mP + this.mF);
    if (ya < this.airLimit()) return "no-oxygen";
    const [lo, hi] = this.limits();
    if (this.phi > hi) return "rich";
    if (this.phiNeck < lo) return this.phi >= f.phiL ? "stratified" : "lean";
    return "ok";
  }

  limits(): [number, number] {
    // закон Бёрджесса — Уилера: пределы расширяются с нагревом
    const k = clamp((this.T - 300) / 1300, 0, 0.75);
    return [this.fuel.phiL * (1 - k), this.fuel.phiU * (1 + 0.9 * k)];
  }

  private airLimit() {
    // предельная концентрация кислорода: ~11 % на холоде, ниже для горячей смеси
    return clamp(CAL.locCold - CAL.locSlope * ((this.T - 300) / 900), 0.2, CAL.locCold);
  }

  step(dt: number) {
    this.time += dt;
    if (this.failure) {
      this.stepFailed(dt);
      return;
    }
    const f = this.fuel;
    const Rf = RU / f.M;
    const V = this.Vch - this.mL / f.rho;

    if ((this.jetTick & 63) === 0) this.noise += (this.rand() - 0.5 - this.noise) * 0.35;

    // ---------- подача ----------
    let feed = this.gasFeed;
    if (this.dosing > 0) {
      const q = Math.min(this.dosing / dt, 4e-5);
      this.dosing = Math.max(0, this.dosing - q * dt);
      feed += q;
    }

    // ---------- испарение ----------
    let evap = 0;
    if (this.mL > 0) {
      const pf = (this.mF * Rf * this.T) / V;
      const psat = PA * Math.exp(-f.B * (1 / this.TL - 1 / f.Tb));
      const active = Math.min(1, this.fl + this.turb * 2 + this.ember * 0.6);
      const film = Math.min(1, this.mL / (f.rho * this.sBot * 0.00006)); // тонкая плёнка смачивает не всё дно
      const area = this.sBot * film * (1 + CAL.wetGain * this.wet) * (this.shaking ? 1.6 : 1);
      const km = this.shaking ? 0.03 : 0.0009 + 0.006 * active;
      evap = (km * area * (psat - pf)) / (Rf * this.TL);
      if (evap < 0) evap *= 0.3;
      const qGas = (3 + CAL.evapHeat * active) * area * (this.T - this.TL);
      // поверхность плёнки прогревается раньше объёма: часть потока сразу идёт на испарение
      if (qGas > 0) evap += (CAL.evapSkin * qGas) / f.lv;
      const qWall = 90 * this.sBot * film * (this.Tw[0] - this.TL);
      // кипение: всё подведённое тепло уходит в пар
      if (this.TL >= f.Tb - 1) evap = Math.max(evap, (qGas + qWall) / f.lv);
      evap = Math.min(evap, this.mL / dt);
      this.wet += this.shaking ? (1 - this.wet) * 4 * dt : -this.wet * (0.01 + 0.05 * active) * dt;
      const cl = this.mL * 2400 + 0.4; // жидкость + прилегающий слой стенки
      this.TL += ((qGas + qWall - evap * f.lv) * dt) / cl;
      this.TL = clamp(this.TL, 245, f.Tb + 3);
      this.mL = Math.max(0, this.mL - evap * dt);
    }

    // ---------- перемешивание ----------
    const uin = this.u < 0 ? -this.u : 0;
    this.turb += dt * (uin * CAL.turbGain + (this.airFeed > 0 ? 14 : 0) + (this.shaking ? 20 : 0) - this.turb * 22);
    this.turb = clamp(this.turb, 0, 1.6);
    const kMix = (9 + CAL.mixTurb * this.turb) * (1 + 0.8 * this.noise);
    const dMix = Math.min(this.mU, this.mU * kMix * dt);
    this.mU -= dMix;
    this.mA += dMix;
    const kStrat = this.shaking ? 4 : 0.03 + 12 * Math.min(1, this.fl + this.turb);
    this.strat += (1 - this.strat) * Math.min(1, kStrat * dt);

    // ---------- воспламенение и горение ----------
    const mt = this.mA + this.mU + this.mF + this.mP;
    const phi = (this.mF * f.afr) / Math.max(1e-9, this.mA + this.mU * 0.5);
    const ya = this.mA / mt;
    const [lo, hi] = this.limits();
    const flammable = phi > lo && phi < hi;
    const loc = this.airLimit();
    // температура свежей смеси перед фронтом: во время горения «заморожена»
    if (this.fl < 0.12) this.Tu += (this.T - this.Tu) * Math.min(1, dt * 900);
    // нормальная скорость пламени: колокол по φ, степенная зависимость от T, разбавление продуктами
    const x = (Math.min(phi, 3) - 1.08) / 0.85;
    const dil = clamp((ya - 0.12) / 0.6, 0.12, 1);
    const sl = f.sl * Math.max(0.12, Math.exp(-x * x)) * Math.pow(this.Tu / 300, 1.35) * dil;
    const kb = (sl * 3.1 * (1 + CAL.flameTurb * this.turb)) / this.lc;

    let seed = 0;
    if (this.D >= 0.003) {
      if (this.spark > 0) {
        this.spark -= dt;
        if (this.phiNeck > lo) seed += 14;
        if (phi >= hi) this.ext = Math.max(this.ext, 0.25);
      }
      if (this.torch) {
        if (this.phiNeck > lo * 0.8) seed += 25;
        if (this.mF > 1e-7) this.ext = Math.max(this.ext, 0.12);
      }
      if (this.ext > 0.05) seed += 6 * this.ext;
    }
    seed += CAL.seedEmber * this.ember;
    const Tai = f.id === "petrol" ? 780 : 860;
    if (this.T > Tai) seed += Math.min(60, (this.T - Tai) * 0.12);
    if (Math.max(this.Tw[1], this.Tw[2]) > 780) seed += 20;

    if (flammable && ya > (this.fl > 0.08 ? loc * CAL.extinct : loc)) {
      this.fl += dt * (3.6 * kb * this.fl * (1 - this.fl) + seed * (1 - this.fl));
    } else {
      this.fl -= dt * 320 * this.fl;
    }
    this.fl = clamp(this.fl, 0, 1);

    const lim = Math.min(this.mA, this.mF * f.afr);
    let dAir = lim * Math.min(0.5, 2.2 * kb * this.fl * dt);
    if (!(dAir > 0)) dAir = 0;
    const dFuel = dAir / f.afr;
    this.mA -= dAir;
    this.mF -= dFuel;
    this.mP += dAir + dFuel;
    const etaC = 0.93 - 0.16 * clamp(phi - 1.2, 0, 1.5) * f.soot;
    const Q = (dFuel / dt) * f.lhv * etaC;
    this.heatRate = Q;
    this.ember += dt * (Q > 200 ? 160 * (1 - this.ember) : -this.ember / (0.018 + CAL.emberTau * clamp((this.T - 600) / 900, 0, 1)));
    this.ember = clamp(this.ember, 0, 1);

    // ---------- течение через горло ----------
    const Rmix = (R * (mt - this.mF) + Rf * this.mF) / mt;
    this.P = (mt * Rmix * this.T) / V;
    const dP = this.P - PA;
    const rhoIn = this.P / (Rmix * this.T);
    let mOut = 0;
    let mIn = 0;
    if (this.shaking) {
      this.u = 0;
    } else {
      const out = this.u > 0 || (this.u === 0 && dP > 0);
      const rho = out ? rhoIn : RHO0;
      const K = 1.55 + (0.03 * this.neckL) / this.D;
      const lossK = (0.5 * K * Math.abs(this.u) + (this.D < 0.006 ? (6e-5 * 16) / (rho * this.D) : 0)) / this.Leff;
      this.u = (this.u + (dt * dP) / (rho * this.Leff)) / (1 + dt * lossK);
      if (this.u > 0) {
        const cStar = Math.sqrt((2 * GAMMA * R * this.T) / (GAMMA + 1));
        const cap = Math.min(cStar * rhoIn * this.A, CHOKE * this.P * this.A / Math.sqrt(this.T)) * 0.86;
        mOut = Math.min(rhoIn * this.u * this.A * 0.86, cap);
        this.u = Math.min(this.u, cStar);
      } else {
        this.u = Math.max(this.u, -300);
        mIn = -RHO0 * this.u * this.A * 0.8;
      }
    }
    this.mdot = mOut - mIn;

    // встречный обмен через широкое горло (плавучесть + турбулентность устья)
    const drho = Math.max(0, 1 - rhoIn / RHO0);
    let mEx = 0;
    if (!this.shaking) {
      const cEx = 0.13 * smooth(this.D, 0.012, 0.034) + 0.004;
      mEx = cEx * this.A * RHO0 * (Math.sqrt(9.81 * this.D * drho) + 0.06 * Math.abs(this.u) + 0.5 * Math.min(1, this.fl * 2) * smooth(this.D, 0.018, 0.034));
    }

    // унос из камеры
    const outTot = Math.min((mOut + mEx * (rhoIn / RHO0)) * dt, mt * 0.4);
    const fr = outTot / mt;
    const fuelOut = this.mF * fr;
    const Tout = this.T;
    this.mA -= this.mA * fr;
    this.mU -= this.mU * fr;
    this.mF -= fuelOut;
    this.mP -= this.mP * fr;

    // «пробка» выхлопа у среза: часть её засасывается обратно
    const plugMax = RHO0 * 0.25 * (this.A * (this.neckL + 1.1 * this.D));
    this.plugM += mOut * dt;
    if (this.plugM > plugMax) this.plugM = plugMax;
    this.plugT += (this.T - this.plugT) * Math.min(1, (mOut * dt) / (plugMax + 1e-12));
    this.plugM -= this.plugM * dt * 28;
    let back = 0;
    if (mIn > 0) {
      back = Math.min(this.plugM, mIn * dt * (this.plugM / (this.plugM + plugMax * 0.25)));
      this.plugM -= back;
    }
    const fresh = mIn * dt - back + mEx * dt;
    this.mP += back;
    this.mU += Math.max(0, fresh) + this.airFeed * dt;

    // энергия
    const inE = back * (CP * this.plugT - CV * this.T) + (Math.max(0, fresh) + this.airFeed * dt) * (CP * T0 - CV * this.T);
    const vapE = (feed + evap) * dt * ((CV + Rf) * (evap > 0 ? this.TL : 288) - CV * this.T);
    this.mF = Math.max(0, this.mF + (feed + evap) * dt);
    const hg = 9 + CAL.coolTurb * Math.min(1.2, this.fl * 0.8 + this.turb * 0.9 + this.ember * 0.4) + 1.1e-8 * this.T * this.T * this.T * 0.55;
    const wallArea = this.sWall / 2;
    const q0 = hg * wallArea * (this.T - this.Tw[0]) * 0.92;
    const q1 = hg * wallArea * (this.T - this.Tw[1]);
    const q2 = hg * this.sLid * (this.T - this.Tw[2]) + 0.02 * mOut * CP * (this.T - this.Tw[2]) + (this.torch ? 45 : 0);
    const qLiq = this.mL > 0 ? hg * 0.4 * this.sBot * (this.T - this.TL) : hg * this.sBot * (this.T - this.Tw[0]) * 0.6;
    const m2 = this.mA + this.mU + this.mF + this.mP;
    const dU = (Q - q0 - q1 - q2 - qLiq) * dt - outTot * Rmix * Tout + inE + vapE;
    this.T = clamp(this.T + dU / (m2 * CV), 240, 3000);

    // ---------- стенки ----------
    const s = this.spec;
    const mass = s.sizes[this.cfg.size].mass;
    const Cw = (mass * s.c * wallArea) / (this.sWall + this.sBot * 2);
    const Cl = (mass * s.c * this.sBot) / (this.sWall + this.sBot * 2) + (s.id === "glass" ? 5 : 1.5);
    const hx = this.cooling ? 95 : 13;
    const loss = (T: number, a: number) => a * (hx * (T - T0) + s.emissivity * SIGMA * (T * T * T * T - T0 * T0 * T0 * T0));
    const kc = (s.k * s.t * 2 * Math.PI * this.r) / (this.h / 2);
    const c01 = kc * (this.Tw[0] - this.Tw[1]);
    const c12 = kc * (this.Tw[1] - this.Tw[2]);
    const cool = this.mL > 0 ? 90 * this.sBot * Math.min(1, this.mL / 5e-4) * (this.Tw[0] - this.TL) : 0;
    this.Tw[0] += (dt * (q0 + (this.mL > 0 ? 0 : qLiq) - loss(this.Tw[0], wallArea + this.sBot * 0.3) - c01 - cool)) / (Cw + Cl * 0.5);
    this.Tw[1] += (dt * (q1 - loss(this.Tw[1], wallArea) + c01 - c12)) / Cw;
    this.Tw[2] += (dt * (q2 - loss(this.Tw[2], this.sLid) + c12)) / Cl;
    for (let i = 0; i < 3; i++) if (this.Tw[i] > this.Tmax[i]) this.Tmax[i] = this.Tw[i];
    this.soot = clamp(this.soot + dt * ((Q / 9000) * f.soot * clamp(phi - 1.15, 0, 2) * 0.11), 0, 1);
    // перепад температуры по толщине стекла: q·t/(3k) с инерцией прогрева
    const flux = q1 / wallArea + (this.cooling ? hx * (this.Tw[1] - T0) : 0);
    this.gradT += dt * ((flux * s.t) / (3 * s.k) - this.gradT) * 0.16;

    // ---------- тяга ----------
    const npr = this.P / PA;
    let F = 0;
    if (mOut > 0) {
      const ue = Math.min(this.u, this.soundSpeed);
      F = mOut * ue + (npr > NPR_CRIT ? (this.P / NPR_CRIT - PA) * this.A : 0);
    }
    this.thrust = F;
    this.thrustAvg += (F - this.thrustAvg) * Math.min(1, dt / 0.35);
    // балка тензодатчика: собственная частота около 60 Гц, видна рябь пульсаций
    this.loadCell += (F - this.loadCell) * Math.min(1, dt / 0.012);

    // ---------- статистика цикла ----------
    this.heatAvg += (Q - this.heatAvg) * Math.min(1, dt / 0.12);
    this.pLP += (dP - this.pLP) * Math.min(1, dt / 0.0012);
    this.pRms += (dP * dP - this.pRms) * Math.min(1, dt / 0.15);
    this.pPeak = Math.max(dP, this.pPeak * (1 - dt / 0.4));
    this.pMin = Math.min(dP, this.pMin * (1 - dt / 0.4));
    this.thrustPeak = Math.max(F, this.thrustPeak * (1 - dt / 0.4));
    const kA = Math.min(1, dt / 0.4);
    this.airIn += (Math.max(0, fresh) / dt + this.airFeed - this.airIn) * kA;
    this.fuelIn += (feed + evap - this.fuelIn) * kA;
    // импульс = всплеск тепловыделения; порог плавает относительно среднего, поэтому звон горла не считается
    if (this.armed && Q > this.heatAvg * 1.35 + 120 && this.pLP > 25) {
      this.armed = false;
      if (this.lastPulseT >= 0) {
        const p = this.time - this.lastPulseT;
        if (p < 0.4) {
          this.periods.push(p);
          if (this.periods.length > 12) this.periods.shift();
          const n = this.periods.length;
          const mean = this.periods.reduce((a, b) => a + b, 0) / n;
          const v = this.periods.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n;
          this.period = mean;
          this.freq = 1 / mean;
          this.jitter = Math.sqrt(v) / mean;
        } else this.periods = [];
      }
      this.pulses++;
      this.lastPulseT = this.time;
    } else if (!this.armed && Q < this.heatAvg * 0.6) this.armed = true;
    if (this.time - this.lastPulseT > 0.4) {
      this.freq = 0;
      this.jitter = 0;
      this.pulses = 0;
      this.periods.length = 0;
      this.lastPulseT = -1;
    }
    if (this.heatAvg > 60) this.burnT += dt;
    else if (this.heatAvg < 5) this.burnT = 0;

    // ---------- наружное пламя паров ----------
    this.outFuel += (fuelOut / dt - this.outFuel) * Math.min(1, dt / 0.03);
    const extWant = clamp((this.outFuel * f.lhv) / 2600, 0, 1);
    if (this.ext > 0.02 || this.fl > 0.3) this.ext += (extWant - this.ext) * Math.min(1, dt / 0.06);
    if (extWant < 0.004 && this.fl < 0.01) this.ext *= 1 - Math.min(1, dt * 12);

    this.stepJet(dt, fuelOut / dt, mOut);
    this.checkFailure(dt);
  }

  private stepJet(dt: number, fuelRate: number, mOut: number) {
    this.jetTick++;
    if (this.jetTick & 3) return;
    const h = dt * 4;
    const v0 = Math.max(this.u, 0) * 0.8;
    const lit = this.fl > 0.02 || this.ext > 0.02 || this.T > 900;
    const h0 = mOut > 0 && lit ? clamp((this.T - 500) / 1700, 0, 1) : 0;
    const f0 = lit ? clamp((fuelRate * this.fuel.lhv) / 9000, 0, 1.5) : 0;
    const { jetH: H, jetF: Fu, jetV: Ve } = this;
    const core = 5 * this.D;
    for (let i = JET_N - 1; i >= 0; i--) {
      const y = (i + 0.5) * JET_DY;
      const v = Ve[i] + 0.9;
      const c = Math.min(0.9, (v * h) / JET_DY);
      const hu = i ? H[i - 1] : h0;
      const fu = i ? Fu[i - 1] : f0;
      const vu = i ? Ve[i - 1] : v0;
      H[i] += (hu - H[i]) * c;
      Fu[i] += (fu - Fu[i]) * c;
      Ve[i] += (vu - Ve[i]) * c;
      const spread = y > core ? v / y : 0;
      const burn = Fu[i] * Math.min(1, h * 70);
      Fu[i] -= burn;
      H[i] = Math.max(0, H[i] + burn * 0.9 - H[i] * Math.min(1, h * (14 + 0.9 * spread)));
      Ve[i] -= Ve[i] * Math.min(1, h * (4 + 0.95 * spread));
    }
  }

  private checkFailure(dt: number) {
    const dp = this.P - PA;
    if (dp > this.burstNow) {
      this.fail(this.spec.id === "alu" && this.Tw[1] > 700 ? "melt" : "overpressure");
      return;
    }
    const L = this.load;
    // усталость: трещина растёт, когда нагрузка выше ~60 % предела
    if (L > 0.6) this.damage += dt * Math.pow((L - 0.6) / 0.4, 2) * 1.4;
    if (this.damage >= 1) this.fail(this.spec.id === "glass" ? "thermal" : "overpressure");
    else if (this.spec.id === "alu" && Math.max(this.Tw[0], this.Tw[1], this.Tw[2]) > 905) this.fail("melt");
    else if (this.spec.id === "tin" && this.Tw[1] > 1330) this.fail("melt");
  }

  failEnergy = 0;
  private fail(kind: Failure) {
    this.failure = kind;
    this.failEnergy = clamp(((this.P - PA) * this.Vch) / 60 + (this.mF * this.fuel.lhv + this.mL * 2e6) / 60000, 0.08, 1);
    this.gasFeed = 0;
    this.airFeed = 0;
    this.torch = false;
  }

  private stepFailed(dt: number) {
    this.P = PA;
    this.u = this.mdot = this.thrust = 0;
    this.heatRate = 0;
    this.fl *= 1 - Math.min(1, dt * 30);
    this.ext *= 1 - Math.min(1, dt * 8);
    this.heatAvg *= 1 - Math.min(1, dt * 8);
    this.thrustAvg *= 1 - Math.min(1, dt * 6);
    this.loadCell *= 1 - Math.min(1, dt * 6);
    this.pRms *= 1 - Math.min(1, dt * 10);
    this.pPeak *= 1 - Math.min(1, dt * 3);
    this.freq = 0;
    this.T += (T0 - this.T) * Math.min(1, dt * 4);
    for (let i = 0; i < 3; i++) this.Tw[i] += (T0 - this.Tw[i]) * dt * 0.15;
    this.stepJet(dt, 0, 0);
  }
}

function smooth(x: number, a: number, b: number) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
