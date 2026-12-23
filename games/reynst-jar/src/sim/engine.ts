import {
  CONTAINERS,
  FUELS,
  geometryOf,
  type ContainerSpec,
  type EngineConfig,
  type FuelSpec,
  type Geometry,
} from "./specs";

/**
 * Нульмерная модель резонатора Рейнста («банка-ПуВРД») с одним отверстием.
 *
 * Состояние: масса воздуха / паров топлива / продуктов и внутренняя энергия в камере,
 * скорость газовой пробки в горловине (инерция + потери = резонатор Гельмгольца),
 * содержимое горловины, турбулентность, ядро пламени, температура стенок и топлива.
 *
 * Частота, тяга и срывы нигде не заданы: они получаются интегрированием.
 */

export const SIM_RATE = 44100;
const DT = 1 / SIM_RATE;
const RG = 287;
export const PA = 101325;
export const TA = 293;
const SIGMA = 5.67e-8;
export const WALL_NODES = 12;

export const HIST = 256;
export const HIST_DT = 4 * DT;
export const SCOPE = 1024;

export type FailureKind = "lid" | "shatter" | "rupture" | "melt";
export interface Failure {
  kind: FailureKind;
  pressure: number;
  wallK: number;
  /** энергия расширения газа, Дж: масштаб разлёта */
  energy: number;
  reason: string;
}

/** внутренняя энергия, Дж/кг: cv растёт с температурой, что заменяет учёт диссоциации */
function uOf(T: number) {
  const x = T > 300 ? T - 300 : 0;
  return 718 * T + 0.17 * x * x;
}
function tOf(u: number) {
  if (u <= 215400) return Math.max(150, u / 718);
  return 300 + (-718 + Math.sqrt(515524 + 0.68 * (u - 215400))) / 0.34;
}

export interface VisualState {
  /** избыточное давление, Па */
  p: number;
  u: number;
  T: number;
  /** тепловыделение внутри, Вт */
  q: number;
  /** доля свежего воздуха в камере */
  air: number;
  /** нормированная глубина проникновения струи всасывания 0..1 */
  jet: number;
  burned: number;
  flame: number;
  npr: number;
  /** объёмная доля сгоревшего: радиус фронта при первом хлопке */
  front: number;
  strat: number;
  /** возрастная история выхлопа: [скорость, доля топлива, T/3000, q] */
  hist: Float32Array;
}

function makeVisual(): VisualState {
  return {
    p: 0, u: 0, T: TA, q: 0, air: 1, jet: 0, burned: 0, flame: 0, npr: 1, front: 0, strat: 0,
    hist: new Float32Array(HIST * 4),
  };
}

export class PulseEngine {
  cfg: EngineConfig;
  geo: Geometry;
  fuel: FuelSpec;
  box: ContainerSpec;

  // --- газ в камере
  mA = 0;
  mF = 0;
  mP = 0;
  U = 0;
  T = TA;
  p = PA;
  // --- горловина
  u = 0;
  tN = TA;
  plug = 0;
  // --- горение
  turb = 0;
  flame = 0;
  q = 0;
  private spark = 0;
  /** 1: послойное горение от отверстия (первый хлопок), 0: перемешанная камера */
  strat = 0;
  torch = false;
  // --- топливо
  liquid = 0;
  film = 0;
  Tl = TA;
  shake = 0;
  gasFlow = 0;
  boost = 0;
  boostSet = 0;
  autoMix = false;
  purge = 0;
  fan = false;
  // --- стенки
  walls = new Float64Array(WALL_NODES).fill(TA);
  wallsMax = new Float64Array(WALL_NODES).fill(TA);
  lidT = TA;
  lidMax = TA;
  baseT = TA;
  gradT = 0;
  soot = 0;
  damage = 0;
  strength = 1;
  failed: Failure | null = null;

  // --- измерения
  time = 0;
  thrustInst = 0;
  thrust = 0;
  thrustPeak = 0;
  private cellV = 0;
  cell = 0;
  freq = 0;
  ampl = 0;
  pMaxCycle = 0;
  pMinCycle = 0;
  airIn = 0;
  fuelIn = 0;
  fuelOut = 0;
  power = 0;
  phiRun = 0;
  uPeak = 0;
  npr = 1;
  running = false;
  runTime = 0;
  cycles = 0;
  /** сколько подряд рабочих циклов прошло после последнего поджига */
  private runCycles = 0;
  private lastCross = -1;
  private armed = false;
  private cyMax = 0;
  private cyMin = 0;
  private cyU = 0;
  private uAcc = 0;
  private periodF = 0;
  private lastUpdateCycle = 0;

  // --- буферы
  scopeP = new Float32Array(SCOPE);
  scopeF = new Float32Array(SCOPE);
  scopeHead = 0;
  private histRing = new Float32Array(HIST * 4);
  private histHead = 0;
  private sub = 0;
  private slow = 0;
  private hcAvg = 0;
  private tAvg = 0;
  private radAvg = 0;
  audio = new Float32Array(8192);
  audioLen = 0;
  private lastFlow = 0;
  private lp = 0;
  private seed = 1234567;
  private noise = 0;
  private jet = 0;

  // --- стробоскоп
  strobeHz = 0;
  private strobePhase = 0;
  strobeTicks = 0;
  vis = makeVisual();
  private acc = { p: 0, u: 0, T: 0, q: 0, air: 0, jet: 0, burned: 0, flame: 0, n: 0 };

  constructor(cfg: EngineConfig) {
    this.cfg = { ...cfg };
    this.geo = geometryOf(cfg);
    this.fuel = FUELS[cfg.fuel];
    this.box = CONTAINERS[cfg.container];
    this.rebuild(cfg);
  }

  /** Новая банка: чистая, холодная, наполнена воздухом. */
  rebuild(cfg: EngineConfig) {
    this.cfg = { ...cfg };
    this.geo = geometryOf(cfg);
    this.fuel = FUELS[cfg.fuel];
    this.box = CONTAINERS[cfg.container];
    this.walls.fill(TA);
    this.wallsMax.fill(TA);
    this.lidT = this.lidMax = this.baseT = TA;
    this.gradT = 0;
    this.soot = 0;
    this.damage = 0;
    this.strength = 0.9 + 0.2 * this.rnd();
    this.failed = null;
    this.gasFlow = 0;
    this.boost = this.boostSet = 0;
    this.liquid = 0;
    this.film = 0;
    this.resetGas();
  }

  /** Перенастройка отверстия/объёма без замены банки: состояние стенок сохраняется. */
  retune(cfg: EngineConfig) {
    const same = cfg.container === this.cfg.container;
    if (!same || cfg.fuel !== this.cfg.fuel) {
      this.rebuild(cfg);
      return;
    }
    const oldV = this.geo.V;
    this.cfg = { ...cfg };
    this.geo = geometryOf(cfg);
    const k = this.geo.V / oldV;
    this.mA *= k;
    this.mF *= k;
    this.mP *= k;
    this.U *= k;
  }

  resetGas() {
    const { V } = this.geo;
    this.mA = (PA * V) / (RG * TA);
    this.mF = 0;
    this.mP = 0;
    this.U = this.mA * uOf(TA);
    this.T = TA;
    this.p = PA;
    this.u = 0;
    this.tN = TA;
    this.plug = 1;
    this.turb = this.jetU = this.jet = 0;
    this.flame = 0;
    this.Tl = this.Tb = this.Tf = TA;
    this.q = 0;
    this.power = this.airIn = this.fuelIn = this.fuelOut = 0;
    this.phiRun = 0;
    this.freq = this.ampl = this.uPeak = 0;
    this.running = false;
    this.runCycles = 0;
    this.runTime = 0;
    this.thrust = this.thrustInst = this.cell = this.cellV = 0;
  }

  /** доза: мл для жидкостей, мг для газа */
  addFuel(amount: number) {
    if (this.fuel.liquid) {
      this.liquid += amount * 1e-6 * this.fuel.rho;
    } else {
      const m = amount * 1e-6;
      this.mF += m;
      this.U += m * uOf(TA);
      // тот же объём газа вытесняется наружу
    }
  }
  drain() {
    this.liquid = 0;
    this.film = 0;
  }
  ignite(ms = 60) {
    this.spark = Math.max(this.spark, ms / 1000);
  }
  get sparking() {
    return this.spark > 0;
  }
  get liquidMl() {
    return this.fuel.liquid ? ((this.liquid + this.film) / this.fuel.rho) * 1e6 : 0;
  }
  /** φ неподвижной смеси в камере */
  get phiStatic() {
    return this.mA > 1e-9 ? (this.mF * this.fuel.afr) / this.mA : 99;
  }
  get airFraction() {
    return this.mA / (this.mA + this.mF + this.mP);
  }
  get helmholtz() {
    const { V, A, Leff } = this.geo;
    return (Math.sqrt(1.4 * RG * TA) / (2 * Math.PI)) * Math.sqrt(A / (V * Leff));
  }
  /** текущий предел избыточного давления с учётом нагрева, Па */
  get burstLimit() {
    const b = this.box;
    const hot = this.maxWall();
    let k = 1;
    if (b.id === "glass") k = 1 - 0.6 * smooth(480, 720, this.lidT);
    if (b.id === "alu") k = 1 - 0.93 * smooth(420, 830, hot);
    if (b.id === "tin") k = 1 - 0.85 * smooth(700, 1250, hot);
    return b.burst * k * this.strength;
  }
  maxWall() {
    let m = this.lidT;
    for (let i = 0; i < WALL_NODES; i++) if (this.walls[i] > m) m = this.walls[i];
    return m;
  }
  /** температура стенки на относительной высоте 0..1 */
  wallAt(h: number) {
    const x = Math.max(0, Math.min(1, h)) * (WALL_NODES - 1);
    const i = Math.min(WALL_NODES - 2, Math.floor(x));
    return this.walls[i] + (this.walls[i + 1] - this.walls[i]) * (x - i);
  }

  private rnd() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** Продвинуть модель на seconds реального времени. */
  advance(seconds: number) {
    const n = Math.min(this.audio.length, Math.round(seconds * SIM_RATE));
    this.audioLen = 0;
    const a = this.acc;
    a.p = a.u = a.T = a.q = a.air = a.jet = a.burned = a.flame = 0;
    a.n = 0;
    for (let i = 0; i < n; i++) this.step();
    if (this.strobeHz <= 0) this.captureAverage();
    if (this.failed) {
      // обломки остывают на воздухе
      const k = Math.exp(-seconds / 9);
      for (let i = 0; i < WALL_NODES; i++) this.walls[i] = TA + (this.walls[i] - TA) * k;
      this.lidT = TA + (this.lidT - TA) * k;
      this.baseT = TA + (this.baseT - TA) * k;
    }
  }

  private step() {
    const dt = DT;
    const { V, A, L, Leff, d } = this.geo;
    const f = this.fuel;
    this.time += dt;

    let m = this.mA + this.mF + this.mP;
    let T = tOf(this.U / m);
    const p = (m * RG * T) / V;
    this.T = T;
    this.p = p;
    const dp = p - PA;

    if (this.failed) {
      this.pushBuffers(0, dt);
      return;
    }

    // --- шум турбулентного перемешивания (разброс от цикла к циклу)
    this.noise += (this.rnd() - 0.5 - this.noise * 0.012) * 0.16;

    // ================= горловина =================
    // Поршневая модель: plug — доля канала, занятая холодным воздухом снаружи.
    const lN = L + 0.2 * d;
    const plug = this.plug;
    const rhoHot = PA / (RG * this.tN);
    const rhoN = rhoHot + (PA / (RG * TA) - rhoHot) * plug;
    const K = 1.4 + (0.035 * L) / d;
    const au = Math.abs(this.u);
    // излучение звука + вязкость: линейное демпфирование
    const lin = 18 + 6e4 * A;
    let u = (this.u + (dt * dp) / (rhoN * Leff)) / (1 + dt * ((K * au) / (2 * Leff) + lin));
    const cv = 718 + 0.34 * Math.max(0, T - 300);
    const gam = 1 + RG / cv;
    let pe = PA;
    let rhoE = rhoHot + (PA / (RG * TA) - rhoHot) * smooth(0.2, 0.8, plug);
    let choked = false;
    const crit = Math.pow((gam + 1) / 2, gam / (gam - 1));
    this.npr = p / PA;
    if (u > 0) {
      const uc = Math.sqrt(((2 * gam) / (gam + 1)) * RG * T);
      if (this.npr > crit && u > uc * 0.8) {
        pe = p / crit;
        rhoE = pe / (RG * T * (2 / (gam + 1)));
        choked = true;
        u = Math.min(u, uc);
      } else if (u > uc) u = uc;
    } else {
      const ua = 313;
      if (u < -ua) u = -ua;
    }
    this.u = u;
    const Cd = 0.8;
    // массовый поток на срезе; на стороне камеры плотность своя (см. ниже)
    let flow = rhoE * u * A * Cd;
    this.plug = Math.max(0, Math.min(1.4, plug - (u * dt) / lN));

    let fuelOutRate = 0;
    let airRate = 0;
    if (u >= 0) {
      // Две зоны: поджиг идёт от отверстия, поэтому наружу сначала уходят горячие продукты,
      // а свежая смесь остаётся на дне. strat -> 0, когда струя всасывания всё перемешает.
      let Tx = T;
      let yp = this.mP / m;
      if (this.strat > 0.01 && this.mP > 1e-9) {
        const Tu = TA * Math.pow(Math.max(0.5, p / PA), 0.25);
        const Tb = Math.min(2700, tOf((this.U - (m - this.mP) * uOf(Tu)) / this.mP));
        const near = this.strat * smooth(0.02, 0.2, yp);
        if (Tb > T) Tx = T + (Tb - T) * near;
        yp += (1 - yp) * near;
      }
      const dm = Math.min((choked ? flow : (PA / (RG * Tx)) * u * A * Cd) * dt, 0.25 * m);
      const rest = 1 - this.mP / m;
      const kFresh = rest > 1e-6 ? (dm * (1 - yp)) / (m * rest) : 0;
      const kProd = Math.min(0.9, this.mP > 1e-12 ? (dm * yp) / this.mP : 0);
      fuelOutRate = (this.mF * kFresh) / dt;
      this.U -= dm * (uOf(Tx) + RG * Tx);
      this.tN += (Tx - this.tN) * Math.min(1, (u * dt) / lN);
      this.mA -= this.mA * kFresh;
      this.mF -= this.mF * kFresh;
      this.mP -= this.mP * kProd;
      this.thrustInst = flow * u + (pe - PA) * A;
    } else {
      // сначала возвращается собственный выхлоп из канала, и только потом свежий воздух
      const fresh = smooth(0.25, 0.95, this.plug);
      const vol = -u * A * Cd * dt;
      const back = vol * (1 - fresh) * rhoHot;
      const air = vol * fresh * (PA / (RG * TA));
      flow = (PA / (RG * TA)) * u * A * Cd;
      this.U += air * (uOf(TA) + RG * TA) + back * (uOf(this.tN) + RG * this.tN);
      this.mA += air + (back * this.mA) / m;
      this.mF += (back * this.mF) / m;
      this.mP += (back * this.mP) / m;
      airRate = air / dt;
      // всасывание со всех сторон не даёт осевого импульса: в этом и состоит выпрямление тяги
      this.thrustInst = 0;
    }

    // ================= подвод воздуха и топлива =================
    let fuelRate = 0;
    if (this.gasFlow > 0 && !f.liquid) {
      const dm = this.gasFlow * dt;
      this.mF += dm;
      this.U += dm * (uOf(TA) + RG * TA) - dm * 1700 * (T - TA) * 0.6;
      fuelRate += this.gasFlow;
    }
    // вентиль компрессора и газовый кран открываются с конечной скоростью
    const bs = this.boostSet;
    this.boost += Math.max(-0.02 * dt, Math.min(0.0045 * dt, bs - this.boost));
    if (this.autoMix && !f.liquid) {
      const want = this.flame > 0.3 ? (1.05 * this.airIn) / f.afr : 0;
      this.gasFlow += (Math.min(0.0013, Math.max(want, this.flame > 0.3 ? 2e-5 : 0)) - this.gasFlow) * dt * 6;
    }
    if (this.boost > 1e-6) {
      const eff = this.boost * Math.max(0, 1 - dp / 7e5);
      const dm = eff * dt;
      this.mA += dm;
      this.U += dm * (uOf(TA) + RG * TA);
      this.airIn += (eff - 0) * dt * 12;
      this.turb += (Math.min(9, 1.5 + this.boost * 500) - this.turb) * dt * 200;
    }
    if (this.purge > 0) {
      // продувка: вытеснение содержимого свежим воздухом
      const k = Math.min(0.5, this.purge * dt * 3.2);
      const dm = m * k;
      const dmFresh = (dm * T) / TA;
      this.mA += dmFresh - this.mA * k;
      this.mF -= this.mF * k;
      this.mP -= this.mP * k;
      this.U += dmFresh * uOf(TA) - this.U * k;
      this.flame *= 1 - Math.min(1, dt * 60);
    }
    // естественный обмен через отверстие
    {
      const k = ((0.06 * A * Math.sqrt(9.81 * d)) / V) * dt;
      const dm = m * k;
      this.mA += dm * (1 - this.mA / m);
      this.mF -= this.mF * k;
      this.mP -= this.mP * k;
    }
    if (f.liquid && this.liquid + this.film > 1e-9) fuelRate += this.evaporate(dt, T, V);

    // ================= турбулентность =================
    const ell = 0.13 * Math.cbrt(V);
    let k = 1.5 * this.turb * this.turb;
    if (u < 0) k += (0.32 * -flow * u * u * dt) / m;
    else k += (0.0006 * (1 - this.strat) * flow * u * u * dt) / m;
    k -= (dt * k * Math.sqrt(k)) / ell;
    if (this.shake > 0) k += dt * 3 * this.shake;
    this.turb = Math.sqrt(Math.max(0, k) / 1.5);
    this.jetU += ((u < 0 ? -u : 0) - this.jetU) * dt * (u < 0 ? 4000 : 700);
    this.jet += ((u < 0 ? Math.min(1, -u / 24) : 0) - this.jet) * dt * (u < 0 ? 1400 : 500);

    // ================= горение =================
    m = this.mA + this.mF + this.mP;
    const phi = (this.mF * f.afr) / Math.max(1e-10, this.mA);
    const yA = this.mA / m;
    const yP = this.mP / m;
    // Полная φ камеры по происхождению атомов: сгоревшая часть считается стехиометрической.
    const burnt = this.mP / (1 + f.afr);
    const phiCh = Math.min(9, (f.afr * (this.mF + burnt)) / (this.mA + burnt * f.afr));
    this.phiRun += (phiCh - this.phiRun) * Math.min(1, dt * 400);
    const wide = Math.min(0.55, Math.max(0, (T - 300) * 0.0005));
    const tb = this.torch ? 0.12 : 0;
    const premixOk = phi > f.phiLean * (1 - wide - tb) && phi < f.phiRich * (1 + wide + tb) && yA > 0.42;
    const hotOk = T > 880 && this.phiRun < f.phiRunRich;
    if (this.spark > 0 || this.torch) {
      if (this.spark > 0) this.spark -= dt;
      if (premixOk && this.flame < 0.05) {
        this.flame = 0.05;
        if (T < 600) this.strat = 1;
      }
    }
    if (premixOk || hotOk) {
      if (this.flame > 1e-4) this.flame += this.flame * (1.0001 - this.flame) * dt * 900;
      if (T > 1020 && this.strat < 0.5 && this.mA > 0 && this.mF > 0) this.flame += (1 - this.flame) * dt * 400;
    } else {
      this.flame -= this.flame * dt * (T > 880 ? 45 : 260);
      if (this.flame < 1e-4) this.flame = 0;
    }
    this.strat -= this.strat * dt * (this.turb / (0.35 * Math.cbrt(V)));
    let q = 0;
    if (this.flame > 0 && this.mA > 0 && this.mF > 0) {
      const sPhi = premixOk ? f.sl * Math.exp(-(((Math.min(phi, 6) - 1.08) / 0.62) ** 2)) : 0;
      const xb = Math.max(0.012, (6 * yP) / (6 * yP + (1 - yP)));
      const sigma = (2.4 * Math.pow(xb, 0.667)) / Math.cbrt(V);
      // при φ, близком к богатому пределу, реакция вялая
      const richK = 1 - 0.75 * smooth(f.phiRunRich * 0.55, f.phiRunRich, this.phiRun);
      const mixed = 1 - 0.95 * this.strat;
      // в горячих продуктах свежая смесь горит быстрее: S_L ~ T^1.6, далее решает турбулентность струи
      const sHot = 0.3 * f.sl * Math.pow(T / 300, 1.6) + this.kMix * this.turb;
      const s = 1.35 * sPhi + sHot * mixed * richK * smooth(650, 1100, T) * (1 + 0.55 * this.noise);
      const avail = Math.min(this.mA, this.mF * f.afr);
      // вихревое кольцо всасывания сгорает на масштабе отверстия: 1/τ ~ u/d
      const ring = (this.kRing * this.jetU / d) * mixed * richK * smooth(650, 1100, T) * (1 + 0.45 * this.noise);
      let da = avail * this.flame * (sigma * Math.max(0, s) + Math.max(0, ring)) * dt;
      if (da > avail * 0.3) da = avail * 0.3;
      const df = da / f.afr;
      this.mA -= da;
      this.mF -= df;
      this.mP += da + df;
      const e = df * f.lhv * 0.93;
      this.U += e;
      q = e / dt;
    }
    this.q = q;

    // ================= потери в стенки =================
    const hc = 3 + 4.2 * Math.pow(this.turb, 0.8);
    const epsG = 0.01 + 0.07 * f.soot * smooth(1.1, 2.4, this.phiRun);
    const Aw = this.geo.sideArea + 2 * Math.PI * this.geo.R * this.geo.R;
    const wm = this.wallMean;
    const loss = Aw * (hc * (T - wm) + epsG * SIGMA * (T * T * T * T - wm * wm * wm * wm));
    this.U -= loss * dt;
    this.hcAvg += hc;
    this.tAvg += T;
    this.radAvg += epsG;
    if (++this.slow >= 44) {
      this.stepWalls(this.slow * dt, this.hcAvg / this.slow, this.tAvg / this.slow, this.radAvg / this.slow);
      this.slow = 0;
      this.hcAvg = this.tAvg = this.radAvg = 0;
    }

    // ================= измерения =================
    this.airIn += (airRate - this.airIn) * dt * 12;
    this.fuelIn += (fuelRate - this.fuelIn) * dt * 12;
    this.fuelOut += (fuelOutRate - this.fuelOut) * dt * 12;
    this.power += (q - this.power) * dt * 8;
    this.thrust += (this.thrustInst - this.thrust) * dt * 6;
    // тензобалка: колебательная система 18 Гц, ζ=0.6
    const w0 = 113;
    this.cellV += (w0 * w0 * (this.thrustInst - this.cell) - 2 * 0.6 * w0 * this.cellV) * dt;
    this.cell += this.cellV * dt;

    this.trackCycle(dp, u);
    this.checkFailure(dp, dt);
    this.pushBuffers(flow, dt);
  }

  private wallMean = TA;

  /**
   * Испарение из двух резервуаров: лужа на донце и тонкая плёнка, которую встряхивание
   * размазывает по стенкам. Диффузия идёт по давлению насыщения, кипение по тепловому потоку факела.
   */
  private evaporate(dt: number, T: number, V: number) {
    const f = this.fuel;
    const R = this.geo.R;
    const area = Math.PI * R * R;
    if (this.shake > 0 && this.liquid > 0) {
      const dm = Math.max(0, Math.min(this.liquid, 0.00022 - this.film)) * dt * 4 * this.shake;
      this.liquid -= dm;
      this.film += dm;
    }
    const rhoI = this.mF / V;
    const hm = 0.0022 + 0.016 * this.shake + 0.0035 * this.turb;
    const hc = 3 + this.kEv * Math.pow(this.turb, 0.8);
    const rad = 0.03 * SIGMA * T ** 4;
    let out = 0;

    if (this.liquid > 1e-9) {
      const a = area * Math.min(1, this.liquid / (area * f.rho * 0.0007));
      const layer = Math.max(1e-6, Math.min(this.liquid, a * f.rho * 0.00006));
      const qg = a * (hc * (T - this.Tl) + rad - 420);
      const qb = a * 160 * (this.Tb - this.Tl);
      this.Tl = this.boilOff(dt, a, layer, this.Tl, rhoI, hm, qg, qb);
      // объём лужи прогревается медленно, поэтому со временем смесь богатеет
      this.Tb += ((a * 90 * (this.baseT - this.Tb) - qb) * dt) / (Math.max(3e-4, this.liquid) * f.cLiq);
      const dm = Math.min(this.evap, this.liquid);
      this.liquid -= dm;
      out += dm;
    }
    if (this.film > 1e-9) {
      const a = this.geo.sideArea * 0.6 * Math.min(1, this.film / 0.00004);
      const qg = a * (hc * (T - this.Tf) + rad - 420);
      this.Tf = this.boilOff(dt, a, Math.max(4e-6, this.film), this.Tf, rhoI, hm, qg, a * 700 * (Math.min(this.wallMean, f.boil + 40) - this.Tf));
      const dm = Math.min(this.evap, this.film);
      this.film -= dm;
      out += dm;
    } else this.Tf = this.wallMean;

    this.mF += out;
    this.U += out * uOf(this.Tl) - out * 900 * Math.max(0, T - this.Tl);
    return out / dt;
  }

  kEv = 2.5;
  kMix = 3.6;
  kRing = 2.4;
  private jetU = 0;
  private evap = 0;
  private Tf = TA;
  private Tb = TA;
  /** тепловой баланс слоя жидкости; возвращает новую температуру, массу пара кладёт в this.evap */
  private boilOff(dt: number, a: number, layer: number, Tl: number, rhoI: number, hm: number, qGas: number, qWall: number) {
    const f = this.fuel;
    const pSat = PA * Math.exp((-f.hMol / 8.314) * (1 / Tl - 1 / f.boil));
    const rhoS = (Math.min(pSat, PA) * f.molar) / (8.314 * Tl);
    let ev = Math.max(0, hm * a * (rhoS - rhoI));
    this.U -= qGas * dt;
    let t = Tl + ((qGas + qWall - ev * f.hfg) * dt) / (layer * f.cLiq);
    if (t > f.boil) {
      ev += ((t - f.boil) * layer * f.cLiq) / f.hfg / dt;
      t = f.boil;
    }
    this.evap = ev * dt;
    return Math.max(250, t);
  }

  private stepWalls(dt: number, hc: number, T: number, epsG: number) {
    const b = this.box;
    const { R, H } = this.geo;
    const dz = H / WALL_NODES;
    const aNode = 2 * Math.PI * R * dz;
    const cNode = aNode * b.wall * b.rho * b.cWall;
    const kAx = (b.kWall * b.wall * 2 * Math.PI * R) / dz;
    const ho = this.fan ? 65 : 11;
    const w = this.walls;
    let sum = 0;
    let qMax = 0;
    let prev = this.baseT;
    const Tg4 = T ** 4;
    for (let i = 0; i < WALL_NODES; i++) {
      const Tw = w[i];
      const s = (i + 0.5) / WALL_NODES;
      const wet = this.liquid > 1e-5 && s < 0.12;
      const prof = 0.62 + 0.75 * Math.exp(-(((s - 0.68) / 0.34) ** 2));
      const qi = prof * hc * (T - Tw) + epsG * SIGMA * (Tg4 - Tw ** 4);
      const qo = ho * (Tw - TA) + b.eps * SIGMA * (Tw ** 4 - TA ** 4);
      const up = i < WALL_NODES - 1 ? w[i + 1] : this.lidT;
      const cond = kAx * (prev + up - 2 * Tw);
      prev = Tw;
      let nt = Tw + ((aNode * (qi - qo) + cond) * dt) / cNode;
      if (wet) nt += (Math.min(nt, this.fuel.boil + 25) - nt) * Math.min(1, dt * 6);
      w[i] = Math.max(TA - 5, Math.min(nt, b.meltK + 60));
      if (w[i] > this.wallsMax[i]) this.wallsMax[i] = w[i];
      if (qi > qMax) qMax = qi;
      sum += w[i];
    }
    // крышка: стальной лист 0.25 мм (у алюминиевой банки 0.25 мм Al)
    const alu = b.id === "alu";
    const aLid = Math.PI * R * R;
    const cLid = aLid * 0.00028 * (alu ? 2700 * 920 : 7850 * 490) * 1.35;
    const ql =
      1.1 * hc * (T - this.lidT) + epsG * SIGMA * (Tg4 - this.lidT ** 4) -
      ho * 1.2 * (this.lidT - TA) - (alu ? 0.35 : 0.6) * SIGMA * (this.lidT ** 4 - TA ** 4);
    this.lidT += ((aLid * ql + (this.torch ? 45 : 0) + kAx * 0.6 * (w[WALL_NODES - 1] - this.lidT)) * dt) / cLid;
    if (this.lidT > this.lidMax) this.lidMax = this.lidT;
    // донышко
    const cBase = aLid * (b.id === "glass" ? 0.004 : b.wall * 2) * b.rho * b.cWall;
    const wetB = this.liquid > 1e-5;
    const qb = wetB
      ? 180 * (this.Tl - this.baseT)
      : 0.55 * hc * (T - this.baseT) + epsG * SIGMA * (Tg4 - this.baseT ** 4);
    this.baseT += ((aLid * (qb - 20 * (this.baseT - TA))) * dt) / cBase;

    this.wallMean = (sum / WALL_NODES) * 0.8 + this.lidT * 0.12 + this.baseT * 0.08;

    // перепад по толщине стекла: он и создаёт термонапряжения
    if (b.id === "glass") {
      // горячее пятно под вихревым кольцом получает в ~3.5 раза больше среднего
      const target = (3.5 * qMax * b.wall) / (2 * b.kWall) * (this.fan ? 1.6 : 1);
      this.gradT += (target - this.gradT) * Math.min(1, dt / 1.8);
      const sigma = 0.4 * this.gradT + ((this.p - PA) * R) / b.wall / 1e6;
      const lim = 42 * this.strength;
      this.damage += dt * 0.05 * Math.pow(Math.max(0, sigma) / lim, 3.2);
      const hotC = this.maxWallGlass();
      if (hotC > 640) this.damage += (dt * (hotC - 640)) / 900;
    } else {
      const hot = this.maxWall();
      const start = b.meltK - (b.id === "alu" ? 90 : 160);
      if (hot > start) this.damage += (dt * (hot - start)) / (b.id === "alu" ? 260 : 900);
    }

    // сажа на холодной стенке; выше ~900 К выгорает
    const form = this.fuel.soot * smooth(1.25, 2.6, this.phiRun) * (this.flame > 0.3 ? 1 : 0);
    this.soot += dt * (0.09 * form * (1 - this.soot) - this.soot * 0.05 * smooth(750, 1000, this.wallMean));
  }

  private maxWallGlass() {
    let m = 0;
    for (let i = 0; i < WALL_NODES; i++) if (this.walls[i] > m) m = this.walls[i];
    return m;
  }

  private trackCycle(dp: number, u: number) {
    if (dp > this.cyMax) this.cyMax = dp;
    if (dp < this.cyMin) this.cyMin = dp;
    if (u > this.cyU) this.cyU = u;
    this.uAcc++;
    if (u < -0.4) this.armed = true;
    if (this.armed && u > 0.4) {
      this.armed = false;
      const now = this.time;
      if (this.lastCross > 0) {
        const per = now - this.lastCross;
        if (per < 0.12) {
          this.periodF = this.periodF > 0 ? this.periodF + (per - this.periodF) * 0.12 : per;
          this.freq = 1 / this.periodF;
          this.ampl += ((this.cyMax - this.cyMin) / 2 - this.ampl) * 0.12;
          this.pMaxCycle += (this.cyMax - this.pMaxCycle) * 0.2;
          this.pMinCycle += (this.cyMin - this.pMinCycle) * 0.2;
          this.uPeak += (this.cyU - this.uPeak) * 0.12;
          this.cycles++;
          if (this.flame > 0.3) this.runCycles++;
          this.lastUpdateCycle = now;
        }
      }
      this.lastCross = now;
      this.cyMax = this.cyMin = 0;
      this.cyU = 0;
    }
    if (this.time - this.lastUpdateCycle > 0.15) {
      this.freq *= 0.999;
      if (this.freq < 5) this.freq = 0;
      this.ampl *= 0.9995;
      this.uPeak += (Math.max(0, u) - this.uPeak) * DT * 40;
      this.periodF = 0;
      this.runCycles = 0;
    }
    if (this.flame < 0.05) this.runCycles = 0;
    this.running = (this.runCycles > 12 && this.ampl > 60) || (this.boost > 1e-4 && this.flame > 0.5 && this.power > 500);
    this.runTime = this.running ? this.runTime + DT : 0;
  }

  private checkFailure(dp: number, dt: number) {
    this.lp += (dp - this.lp) * dt * 4000;
    const over = this.lp;
    const b = this.box;
    if (over > this.burstLimit) {
      this.fail(
        b.id === "glass" ? "lid" : "rupture",
        b.id === "glass"
          ? `Сорвало крышку: ${(over / 1e5).toFixed(2)} бар при пределе ${(this.burstLimit / 1e5).toFixed(2)}`
          : `Разрыв по шву: ${(over / 1e5).toFixed(2)} бар при пределе ${(this.burstLimit / 1e5).toFixed(2)}`,
        over,
      );
    } else if (this.damage >= 1) {
      if (b.id === "glass")
        this.fail("shatter", `Стекло лопнуло от термонапряжений: перепад по толщине ${this.gradT.toFixed(0)} К`, over);
      else
        this.fail("melt", `Стенка прогорела при ${(this.maxWall() - 273).toFixed(0)} °C`, over);
    }
  }

  private fail(kind: FailureKind, reason: string, over: number) {
    const energy = (Math.max(0, over) * this.geo.V) / 0.35;
    this.failed = { kind, reason, pressure: over, wallK: this.maxWall(), energy };
    this.running = false;
    this.flame = 0;
    this.q = this.power = 0;
    this.freq = this.ampl = this.uPeak = this.thrust = this.thrustInst = this.cell = this.cellV = 0;
    this.gasFlow = this.boost = this.boostSet = 0;
    this.liquid = this.film = 0;
    const { V } = this.geo;
    this.mA = (PA * V) / (RG * TA);
    this.mF = this.mP = 0;
    this.U = this.mA * uOf(TA);
    this.u = 0;
    this.npr = 1;
  }

  private pushBuffers(flow: number, dt: number) {
    // звук: монопольное излучение ~ dṁ/dt + шум струи ~ u³
    const mono = (flow - this.lastFlow) / dt;
    this.lastFlow = flow;
    const au = Math.abs(this.u);
    const jetN = (this.rnd() - 0.5) * au * au * au * this.geo.A * 9e-3 * (PA / (RG * this.tN));
    if (this.audioLen < this.audio.length) this.audio[this.audioLen++] = mono + jetN;

    if (++this.sub >= 4) {
      this.sub = 0;
      this.scopeP[this.scopeHead] = this.failed ? 0 : this.p - PA;
      this.scopeF[this.scopeHead] = this.thrustInst;
      this.scopeHead = (this.scopeHead + 1) % SCOPE;
      const m = this.mA + this.mF + this.mP;
      const h = this.histHead * 4;
      this.histRing[h] = this.u;
      this.histRing[h + 1] = this.mF / m;
      this.histRing[h + 2] = this.T / 3000;
      this.histRing[h + 3] = this.q;
      this.histHead = (this.histHead + 1) % HIST;
    }

    if (this.strobeHz > 0) {
      this.strobePhase += this.strobeHz * dt;
      if (this.strobePhase >= 1) {
        this.strobePhase -= Math.floor(this.strobePhase);
        this.strobeTicks++;
        this.captureInstant();
      }
    } else {
      const a = this.acc;
      a.p += this.p - PA;
      a.u += this.u;
      a.T += this.T;
      a.q += this.q;
      a.air += this.mA / (this.mA + this.mF + this.mP);
      if (this.jet > a.jet) a.jet = this.jet;
      a.burned += this.mP / (this.mA + this.mF + this.mP);
      a.flame += this.flame;
      a.n++;
    }
  }

  private frontVis(v: VisualState) {
    const y = this.mP / (this.mA + this.mF + this.mP);
    v.front = (6 * y) / (6 * y + (1 - y));
    v.strat = this.strat * (this.flame > 0 ? 1 : 0);
  }

  /** Горячий старт для карты режимов: камера прогрета, смесь уже горит. */
  preheat() {
    const { V } = this.geo;
    const m = (PA * V) / (RG * 1500);
    this.mP = m * 0.74;
    this.mA = m * 0.24;
    this.mF = m * 0.02;
    this.U = m * uOf(1500);
    this.flame = 1;
    this.u = 20;
    this.tN = 1200;
    this.Tl = this.Tb = this.fuel.liquid ? this.fuel.boil - 25 : TA;
  }

  private copyHist(blur: number) {
    const v = this.vis.hist;
    const r = this.histRing;
    let mu = 0, mf = 0, mt = 0, mq = 0;
    if (blur > 0) {
      for (let i = 0; i < HIST; i++) {
        mu += Math.max(0, r[i * 4]);
        mf += r[i * 4 + 1];
        mt += r[i * 4 + 2];
        mq += r[i * 4 + 3];
      }
      mu /= HIST; mf /= HIST; mt /= HIST; mq /= HIST;
    }
    // индекс 0: только что вылетевший газ
    for (let i = 0; i < HIST; i++) {
      const s = ((this.histHead - 1 - i + HIST * 2) % HIST) * 4;
      const o = i * 4;
      v[o] = r[s] * (1 - blur) + mu * blur;
      v[o + 1] = r[s + 1] * (1 - blur) + mf * blur;
      v[o + 2] = r[s + 2] * (1 - blur) + mt * blur;
      v[o + 3] = r[s + 3] * (1 - blur) + mq * blur;
    }
  }

  private captureInstant() {
    const v = this.vis;
    const m = this.mA + this.mF + this.mP;
    v.p = this.p - PA;
    v.u = this.u;
    v.T = this.T;
    v.q = this.q;
    v.air = this.mA / m;
    v.jet = this.jet;
    v.burned = this.mP / m;
    v.flame = this.flame;
    v.npr = this.npr;
    this.frontVis(v);
    this.copyHist(0);
  }

  /** без стробоскопа глаз видит усреднённое пламя с остаточным мерцанием */
  private captureAverage() {
    const a = this.acc;
    if (!a.n) return;
    const v = this.vis;
    const w = 0.72;
    const m = this.mA + this.mF + this.mP;
    v.p = (a.p / a.n) * w + (this.p - PA) * (1 - w);
    v.u = (a.u / a.n) * w + this.u * (1 - w);
    v.T = (a.T / a.n) * w + this.T * (1 - w);
    v.q = (a.q / a.n) * w + this.q * (1 - w);
    v.air = (a.air / a.n) * w + (this.mA / m) * (1 - w);
    // глаз видит огибающую: пламя доходило до этой глубины хотя бы раз за кадр
    v.jet = a.jet * w + this.jet * (1 - w);
    v.burned = (a.burned / a.n) * w + (this.mP / m) * (1 - w);
    v.flame = (a.flame / a.n) * w + this.flame * (1 - w);
    v.npr = this.npr;
    this.frontVis(v);
    this.copyHist(0.6);
  }
}

export function smooth(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
