/**
 * ПУЛЬСОДЖЕТ — причинная физическая модель.
 *
 * Акустика: полость объёмом V (комплаенс) + «плунжер» воздуха в канале
 * (инертанс ρ·A·L) + потери в клапанном узле. В линейном пределе даёт
 * классическую частоту Гельмгольца
 *      f = (c/2π)·√(A / (V·L_eff)).
 * Для проходного U-образного трубопровода (V = A·L, L_eff = L) это
 *      f = c/(2π·L) — совпадает с измерениями реальных бесклапанных пульсоджетов.
 *
 * Горение: как в настоящем пульсоджете, горение идёт порциями. Топливо
 * накапливается в камере, воспламеняется (искрой или от горячего пятна в зоне
 * пламени) и сгорает вспышкой за ~0,5 мс. Дальше — снова накопление.
 * Такая схема сама собой синхронизируется с акустическим циклом: вспышка
 * приходит в фазу сжатия, и волна давления возвращается к пламени в нужный
 * момент. Именно поэтому частота пульсоджета задаётся геометрией.
 *
 * Пределы горючести — реальные, по каждому топливу; состав считается
 * ЛОКАЛЬНО (по мольным потокам в зоне пламени), а не по составу всей полости.
 *
 * Стенка: двухузловая тепловая модель. Перепад температур по толщине стенки
 * даёт термоудар: σ = E·α·ΔT/(1−ν); при σ > предела прочности стенка трескается.
 */

import {
  R_GAS, GAMMA, CP, CV, P_AMB, T_AMB, RHO_AMB,
  clamp, smoothstep, exhaustVelocity, stoichAFR, type Fuel,
} from './core';

export interface WallSpec {
  kind: 'glass' | 'steel' | 'alu';
  thickness: number;   // м
  area: number;        // м², площадь, омываемая пламенем
  mass: number;        // кг
  k: number;           // Вт/(м·К)
  cp: number;          // Дж/(кг·К)
  density: number;     // кг/м³
  E: number;           // Па, модуль Юнга
  alpha: number;       // 1/К, коэффициент расширения
  tensile: number;     // Па, предел прочности на растяжение
  maxTemp: number;     // К, предельная температура
}

export interface PulseJetConfig {
  label: string;
  chamberVolume: number;     // м³, объём полости (комплаенс)
  pathArea: number;          // м², сечение канала
  pathLength: number;        // м, длина канала (инертанс)
  endCorrection: number;     // м, концевая поправка
  outletArea: number;        // м², площадь открытия выпускного клапана
  inletArea: number;         // м², площадь открытия впускного клапана
  outletCrack: number;       // Па, давление открытия выпускного клапана
  inletCrack: number;        // Па, давление открытия впускного клапана
  valveless: boolean;
  wall: WallSpec;
  fuelMaxFlow: number;       // кг/с при 100 % подачи
  sparkEnergy: number;       // Дж
  wallInit: number;          // К, начальная температура стенки
  flameAnchor: number;       // положение пламени вдоль канала (0 — вход)
  mixingBase: number;        // базовая доля перемешивания воздуха с пламенем
}

export type PulseJetStatus =
  | 'cold' | 'ready' | 'lean' | 'rich' | 'igniting' | 'running'
  | 'stalled' | 'cracked' | 'overheat' | 'blowout';

export interface PulseJetSnapshot {
  t: number;
  status: PulseJetStatus;
  running: boolean;
  freq: number;
  freqTarget: number;
  pressure: number;
  pressureAmp: number;
  thrust: number;
  mdot: number;
  exhaustTemp: number;
  wallTemp: number;
  wallTempOuter: number;
  wallGradient: number;
  phi: number;
  phiLocal: number;
  fuelMass: number;
  fuelFlow: number;
  o2Mass: number;
  flameIntensity: number;
  flamePos: number;
  soot: number;
  cracked: boolean;
  failure: string;
  valveOut: number;
  valveIn: number;
  mixtureRich: boolean;
  mixtureLean: boolean;
  efficiency: number;
  flow: number;
  airThroughput: number;
  hotSpot: number;
}

const LEAK_AREA = 6e-6;   // м², площадь щели клапана
const CD_VALVE = 0.82;
const SUBSTEP = 1 / 16000;
const O2_MASS_FRACTION = 0.232;
const HOT_TAU = 0.040;      // с, время остывания горячего пятна в зоне пламени
const HOT_MASS = 3e-6;      // кг, масса горячего пятна
const HOT_FRACTION = 0.09;  // доля теплоты вспышки, остающаяся в пятне
const BURN_TAU = 5e-4;      // с, длительность вспышки
const K_JET = 15.0;         // энтрапмент струи топлива
const K_MIX = 0.5;          // доля проходного воздуха, дошедшая до зоны пламени

export class PulseJet {
  cfg: PulseJetConfig;
  fuel: Fuel;
  t = 0;

  private u = 0;            // скорость газа в канале, м/с
  private p = P_AMB;        // давление в полости, Па
  private Tg = T_AMB;       // температура газа в полости, К
  private mAir = 0;         // масса воздуха в полости, кг
  private parcel = 0;       // накопленная порция паров топлива, кг
  private mO2 = 0;          // масса кислорода в полости, кг
  private fuelFlow = 0;
  private fuelCmd = 0;
  private lit = false;
  private flameQ = 0;       // мощность горения, Вт
  private hotBase = T_AMB;  // остаточная температура горячего пятна, К
  private soot = 0;
  private wallI: number;
  private wallO: number;
  private cracked = false;
  private failure = '';
  private status: PulseJetStatus = 'cold';
  private sparkTimer = 0;
  private ignitionDelay = 0;
  private flamePos: number;
  private quenchTimer = 0;
  private crossTimes: number[] = [];
  private measuredFreq = 0;
  private pressureMean = P_AMB;
  private pressureAmp = 0;
  private uAmp = 0;
  private throughput = 0;
  private runSince = -1;
  private valveOut = 0;
  private valveIn = 0;
  private mixFactor = 0.02;
  private phiLocal = 0;
  private burnEff = 1;
  private prevRel = 0;
  private thrustFilter = 0;
  private flashCount = 0;

  constructor(cfg: PulseJetConfig, fuel: Fuel) {
    this.cfg = cfg;
    this.fuel = fuel;
    this.wallI = cfg.wallInit;
    this.wallO = cfg.wallInit;
    this.flamePos = cfg.flameAnchor;
    const m0 = RHO_AMB * cfg.chamberVolume;
    this.mAir = m0;
    this.mO2 = m0 * O2_MASS_FRACTION;
  }

  /** Резонансная частота по геометрии (Гельмгольц) */
  get resonance(): number {
    const c = Math.sqrt(GAMMA * R_GAS * (T_AMB + 40));
    const Leff = this.cfg.pathLength + this.cfg.endCorrection;
    return (c / (2 * Math.PI)) * Math.sqrt(this.cfg.pathArea / (this.cfg.chamberVolume * Leff));
  }

  /** Собственные частоты трубопровода (нечётные моды U-трубы) — для справки в UI */
  tubeModes(): number[] {
    const c = Math.sqrt(GAMMA * R_GAS * (T_AMB + 40));
    const out: number[] = [];
    for (let n = 1; n <= 5; n++) out.push((n * c) / (2 * this.cfg.pathLength));
    return out;
  }

  setFuelCommand(cmd: number) { this.fuelCmd = clamp(cmd, 0, 1); }
  get fuelCommand() { return this.fuelCmd; }

  spark() {
    if (this.cracked) return;
    this.sparkTimer = 0.02;
  }

  /** Принудительное повреждение (используется в автотестах) */
  forceFailure(kind: 'crack' | 'lean' | 'rich') {
    if (kind === 'crack') { this.cracked = true; this.failure = 'crack'; this.status = 'cracked'; }
    if (kind === 'lean') { this.fuelCmd = 0.001; }
    if (kind === 'rich') { this.fuelCmd = 1; }
  }

  advance(dt: number) {
    const n = Math.max(1, Math.min(6000, Math.round(dt / SUBSTEP)));
    const h = dt / n;
    for (let i = 0; i < n; i++) this.step(h);
  }

  private step(dt: number) {
    const cfg = this.cfg;
    const fuel = this.fuel;
    this.t += dt;

    // ---------- 1. подача топлива ----------
    this.fuelFlow = cfg.fuelMaxFlow * this.fuelCmd;
    this.parcel += this.fuelFlow * dt;

    // ---------- 2. клапаны и поток ----------
    const dp = this.p - P_AMB;
    const A = cfg.pathArea;
    const Leff = cfg.pathLength + cfg.endCorrection;
    let K: number;
    if (cfg.valveless) {
      this.valveOut = 1; this.valveIn = 1;
      // Асимметрия пламени: расширяющийся горячий газ легче выходит наружу
      const rect = this.lit ? 0.30 : 0;
      K = 0.30 + (this.u > 0 ? -rect : rect) * 2.4;
    } else if (dp > 0) {
      this.valveOut = smoothstep(cfg.outletCrack, cfg.outletCrack + 300, dp);
      this.valveIn = 0;
      const Aeff = cfg.outletArea * this.valveOut + LEAK_AREA;
      K = Math.min(260, Math.pow(A / (CD_VALVE * Aeff), 2) + 0.30);
    } else {
      this.valveIn = smoothstep(cfg.inletCrack, cfg.inletCrack + 300, -dp);
      this.valveOut = 0;
      const Aeff = cfg.inletArea * this.valveIn + LEAK_AREA;
      K = Math.min(260, Math.pow(A / (CD_VALVE * Aeff), 2) + 0.30);
    }

    const rhoPath = Math.max(0.15, (this.p + P_AMB) / 2 / (R_GAS * this.Tg));
    // уравнение импульса плунжера: ρAL·du/dt = A·Δp − ½ρu|u|·K
    let uNew = this.u + (dp / (rhoPath * Leff)) * dt;
    const loss = (K / (2 * rhoPath * Leff)) * Math.abs(uNew) * dt;
    uNew = uNew / (1 + loss);
    this.u = uNew;

    const Q = A * this.u;                     // м³/с, + = наружу
    const rhoC = this.p / (R_GAS * this.Tg);
    const rhoSide = Q > 0 ? rhoC : RHO_AMB;
    const mdotValve = rhoSide * Q;            // кг/с через клапан (+ = наружу)
    const mdotAirNet = -mdotValve;            // + = в полость

    const oscillating = this.pressureAmp > 60;
    // Свежая порция воздуха поступает в камеру, когда поток направлен внутрь
    // (открыт впускной клапан). Только в этой фазе смесь способна воспламениться.
    const freshCharge = this.u < 0 || this.valveIn > 0.05 || !oscillating;
    this.uAmp += (Math.abs(this.u) - this.uAmp) * Math.min(1, dt / 0.01);
    this.throughput += (Math.abs(mdotValve) - this.throughput) * Math.min(1, dt / 0.08);

    // ---------- 3. gорение: накопление порции и вспышка ----------
    this.mixFactor = clamp(cfg.mixingBase + 0.045 * this.uAmp, 0.005, 0.55);
    const fuelMolar = this.fuelFlow / fuel.molar;
    const throughputMolar = this.throughput / 0.02897;
    const nAirInv = this.mAir / 0.02897;
    const nFuelInv = this.parcel / fuel.molar;
    const phiInv = nFuelInv / Math.max(1e-12, nAirInv + nFuelInv);
    const entMolar = K_JET * fuelMolar + K_MIX * this.mixFactor * throughputMolar;
    // состав в зоне пламени: струя топлива + засасываемый атмосферный воздух
    this.phiLocal = fuelMolar / Math.max(1e-12, entMolar + fuelMolar);
    const lean = this.phiLocal < fuel.lfl;
    // «Богатая» смесь — это когда запас пара в камере стал выше верхнего
    // предела горючести: кислорода в камере уже не хватает.
    const rich = phiInv > fuel.ufl;
    this.burnEff = rich ? clamp(1 - 6 * (phiInv - fuel.ufl) / fuel.ufl, 0.1, 0.7) : 1;

    const o2NeededPerKg = (stoichAFR(fuel) - 1) * O2_MASS_FRACTION;
    // горячее пятно в зоне пламени: остаточное тепло + адиабатическое сжатие
    this.hotBase += ((this.Tg - this.hotBase) * dt) / HOT_TAU;
    const tLocal = this.Tg * (1 + (GAMMA - 1) * (this.p - this.pressureMean) / P_AMB);
    const tHot = this.hotBase + Math.max(0, tLocal - this.Tg);
    const tPilot = 0.5 * (fuel.autoignition + 273.15);

    // воспламенение искрой
    if (this.sparkTimer > 0) {
      const margin = clamp((this.phiLocal - fuel.lfl) / (0.35 * (fuel.ufl - fuel.lfl)), 0, 1);
      const need = (fuel.id === 'hydrogen' ? 2e-5 : 2.4e-4) / Math.max(margin, 0.02);
      const minFlow = 0.03 * cfg.fuelMaxFlow;
      if (cfg.sparkEnergy > need && !lean && !rich && freshCharge &&
          this.fuelFlow > minFlow) {
        this.lit = true;
        this.ignitionDelay = 0.001 + 0.004 * (1 - margin);
      } else {
        this.failure = (lean || this.fuelFlow <= minFlow) ? 'lean' : 'rich';
      }
      this.sparkTimer = 0;
    }
    // Воспламенение от горячего пятна возможно только когда в камеру
    // поступила свежая порция воздуха (фаза разрежения — открыт впускной
    // клапан). Этим и обеспечивается синхронизация горения с акустикой:
    // вспышка приходит в одной и той же фазе каждого цикла.
    if (!this.lit && this.parcel > 1e-9 && tHot > tPilot && freshCharge &&
        this.ignitionDelay <= 0 && !lean && !rich) {
      this.lit = true;
      this.ignitionDelay = 0;
      this.flashCount++;
    }
    // самовоспламенение всей массы смеси при высокой температуре камеры
    if (!this.lit && this.parcel > 1e-9 && this.Tg > fuel.autoignition + 273.15) {
      this.lit = true;
      this.ignitionDelay = 0;
      this.failure = this.failure || 'autoignition';
    }

    // задержка воспламенения (индуктивный период смеси)
    if (this.ignitionDelay > 0) {
      this.ignitionDelay -= dt;
      if (this.ignitionDelay <= 0) this.ignitionDelay = 0;
    }

    // Горение. Скорость горения ограничена:
    //   • количеством накопленного топлива,
    //   • подачей топлива,
    //   • притоком кислорода в зону пламени (турбулентное перемешивание).
    // Модуляция по давлению — критерий Рэлея: пламя горит сильнее в фазе
    // сжатия, что и раскачивает акустическую моду. Без колебаний поток
    // не перемешивает воздух с пламенем, кислорода не хватает, и горение
    // глохнет — поэтому «струйный» режим невозможен.
    if (this.lit && this.ignitionDelay <= 0) {
      const o2Limit = (this.throughput * O2_MASS_FRACTION * this.mixFactor +
        (this.mO2 * this.mixFactor) / 0.05) / Math.max(1e-9, o2NeededPerKg);
      const rayleigh = clamp(1 + 3.0 * (this.p - this.pressureMean) / P_AMB, 0, 3);
      const burnRate = Math.min(this.fuelFlow, o2Limit) * rayleigh;
      const burned = Math.min(this.parcel, burnRate * dt, this.mO2 / Math.max(1e-9, o2NeededPerKg));
      this.parcel -= burned;
      this.mO2 = Math.max(0, this.mO2 - burned * o2NeededPerKg);
      const heat = burned * fuel.lhv * 1e6 * this.burnEff;
      this.flameQ = heat / Math.max(dt, 1e-9);
      this.hotBase += (heat * HOT_FRACTION) / (HOT_MASS * CV);
      // Пламя гаснет только если кончился кислород; подача топлива идёт
      // непрерывно, поэтому пламя горит, пока хватает кислорода.
      if (this.mO2 <= 1e-12) {
        this.lit = false;
        this.failure = this.failure || 'rich';
      }
    }
    // пламя затухает
    this.flameQ *= 1 - Math.min(1, dt / 0.004);

    // гашение пламени разрежением (фронт пламени отрывается и остывает)
    if (this.lit && this.p < P_AMB * 0.80) {
      this.quenchTimer += dt;
      if (this.quenchTimer > 0.004) {
        this.lit = false;
        this.failure = this.failure || 'blowout';
        this.quenchTimer = 0;
      }
    } else this.quenchTimer = 0;

    // копоть от богатой смеси
    const sootRate = rich ? clamp((this.phiLocal - fuel.ufl) / fuel.ufl, 0, 1) : 0;
    this.soot = clamp(this.soot + sootRate * dt * 0.06 - (1 - sootRate) * dt * 0.02, 0, 1);

    // ---------- 4. массовый и энергетический баланс полости ----------
    // Не сгоревший пар топлива выносится из камеры вместе с выхлопом —
    // поэтому запас пара в камере ограничен, и избыток топлива не
    // накапливается бесконечно (в реальной установке он просто выходит наружу).
    const parcelFrac = this.parcel / Math.max(1e-12, this.mAir + this.parcel);
    this.parcel = Math.max(0, this.parcel - Math.abs(mdotValve) * parcelFrac * dt);
    this.mAir += mdotAirNet * dt;
    this.mAir = Math.max(1e-9, this.mAir);
    const mTotal = this.mAir + this.parcel;
    const nTotal = this.mAir / 0.02897 + this.parcel / fuel.molar;
    const Mmix = nTotal > 0 ? mTotal / nTotal : 0.02897;
    const Reff = R_GAS * 0.02897 / Mmix;

    // внутренняя энергия газа: U = m·cv·T
    const cVol = Math.max(1e-9, mTotal * CV);
    const enthalpyIn = mdotAirNet > 0 ? mdotAirNet * CP * T_AMB : 0;
    const enthalpyOut = mdotAirNet < 0 ? mdotAirNet * CP * this.Tg : 0;
    const dU = enthalpyIn + enthalpyOut + this.flameQ - this.wallLoss();
    this.Tg += (dU / cVol) * dt;
    this.Tg = clamp(this.Tg, 200, 3500);

    // давление: акустическая (адиабатическая) составляющая −γpQ/V,
    // тепловая (γ−1)Q̇/V и изменение массы (идеальный газ: dp = RT/V·dm)
    const dP =
      (-GAMMA * this.p * Q) / cfg.chamberVolume +
      ((GAMMA - 1) * this.flameQ) / cfg.chamberVolume +
      (mdotAirNet * Reff * this.Tg) / cfg.chamberVolume;
    this.p = Math.max(P_AMB * 0.15, this.p + dP * dt);

    // ---------- 5. стенка ----------
    this.updateWall(dt);

    // ---------- 6. тяга ----------
    const ve = exhaustVelocity(this.p, this.Tg, P_AMB);
    const thrustRaw = Math.max(0, mdotValve) * ve;
    this.thrustFilter += (thrustRaw - this.thrustFilter) * Math.min(1, dt / 0.05);

    // ---------- 7. измерение частоты ----------
    this.pressureMean += (this.p - this.pressureMean) * Math.min(1, dt * 6);
    const rel = this.p - this.pressureMean;
    if (this.prevRel <= 0 && rel > 0 && Math.abs(rel) > 25) {
      this.crossTimes.push(this.t);
      if (this.crossTimes.length > 9) this.crossTimes.shift();
      if (this.crossTimes.length >= 3) {
        const span = this.crossTimes[this.crossTimes.length - 1] - this.crossTimes[0];
        const n = this.crossTimes.length - 1;
        if (span > 1e-4) this.measuredFreq = n / span;
      }
    }
    this.prevRel = rel;
    this.pressureAmp += (Math.abs(rel) - this.pressureAmp) * Math.min(1, dt * 20);

    // ---------- 8. статус ----------
    this.updateStatus(lean, rich);

    // положение пламени вдоль канала
    const drift = this.u * 0.09 * dt;
    const pull = (cfg.flameAnchor - this.flamePos) * 2.4 * dt;
    this.flamePos = clamp(this.flamePos + drift + pull, 0, 1);
  }

  /** Теплоотдача в стенку, Вт */
  private wallLoss(): number {
    const h = 90;
    return h * this.cfg.wall.area * Math.max(0, this.Tg - this.wallI);
  }

  private updateWall(dt: number) {
    const w = this.cfg.wall;
    const cVol = (w.mass * w.cp) / 2;
    const hIn = 120;
    const hOut = 12;
    const gIn = hIn * w.area * (this.Tg - this.wallI);
    const cond = (w.k * w.area / w.thickness) * (this.wallI - this.wallO);
    const gOut = hOut * w.area * (this.wallO - T_AMB);
    const rad = 5.7e-8 * w.area * (Math.pow(this.wallI, 4) - Math.pow(T_AMB, 4));
    this.wallI += ((gIn - cond - rad) / cVol) * dt;
    this.wallO += ((cond - gOut) / cVol) * dt;
    this.wallI = clamp(this.wallI, T_AMB, w.maxTemp + 600);
    this.wallO = clamp(this.wallO, T_AMB, w.maxTemp + 600);

    const nu = 0.22;
    const grad = Math.max(0, this.wallI - this.wallO);
    const stress = (w.E * w.alpha * grad) / (1 - nu);
    if (!this.cracked && stress > w.tensile) {
      this.cracked = true;
      this.failure = 'crack';
      this.status = 'cracked';
      this.lit = false;
    }
    if (this.wallI > w.maxTemp) {
      this.failure = this.failure || 'overheat';
      this.lit = false;
    }
  }

  private updateStatus(lean: boolean, rich: boolean) {
    const running = this.lit && !this.cracked && this.fuelFlow > 0;
    if (this.cracked) { this.status = 'cracked'; this.runSince = -1; return; }
    if (running) {
      if (this.runSince < 0) this.runSince = this.t;
      this.status = 'running';
      if (rich) this.status = 'rich';
      else if (lean) this.status = 'lean';
    } else {
      if (this.runSince >= 0 && this.t - this.runSince > 0.5) this.runSince = -1;
      if (this.lit) this.status = 'igniting';
      else if (lean) this.status = 'lean';
      else if (rich) this.status = 'rich';
      else this.status = this.fuelFlow > 0 ? 'ready' : 'cold';
    }
  }

  snapshot(): PulseJetSnapshot {
    const fuel = this.fuel;
    const mTotal = this.mAir + this.parcel;
    const nTotal = this.mAir / 0.02897 + this.parcel / fuel.molar;
    const Mmix = nTotal > 0 ? mTotal / nTotal : 0.02897;
    const rhoC = this.p / (R_GAS * 0.02897 * Mmix);
    const mGas = Math.max(1e-7, rhoC * this.cfg.chamberVolume);
    const mAirEst = Math.max(1e-7, mGas - this.parcel);
    const phi = (this.parcel / fuel.molar) /
      Math.max(1e-12, this.parcel / fuel.molar + mAirEst / 0.02897);
    return {
      t: this.t,
      status: this.status,
      running: this.status === 'running' || this.status === 'rich' || this.status === 'lean',
      freq: this.measuredFreq,
      freqTarget: this.resonance,
      pressure: this.p,
      pressureAmp: this.pressureAmp,
      thrust: this.thrustFilter,
      mdot: this.fuelFlow,
      exhaustTemp: this.Tg - 273.15,
      wallTemp: this.wallI - 273.15,
      wallTempOuter: this.wallO - 273.15,
      wallGradient: Math.max(0, this.wallI - this.wallO),
      phi,
      phiLocal: (this.parcel / fuel.molar) /
        Math.max(1e-12, this.parcel / fuel.molar + this.mAir / 0.02897),
      fuelMass: this.parcel,
      fuelFlow: this.fuelFlow,
      o2Mass: this.mO2,
      flameIntensity: clamp(this.flameQ / Math.max(1e-3, this.cfg.fuelMaxFlow * fuel.lhv * 1e6), 0, 1),
      flamePos: this.flamePos,
      soot: this.soot,
      cracked: this.cracked,
      failure: this.failure,
      valveOut: this.valveOut,
      valveIn: this.valveIn,
      mixtureRich: phi > fuel.ufl,
      mixtureLean: phi < fuel.lfl,
      efficiency: this.flameQ > 1 ? this.flameQ / Math.max(1e-9, this.fuelFlow * fuel.lhv * 1e6) : 0,
      flow: this.cfg.pathArea * this.u,
      airThroughput: this.throughput,
      hotSpot: this.hotBase - 273.15,
    };
  }
}
