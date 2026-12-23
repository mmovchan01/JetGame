/**
 * ГАЗОВАЯ ТУРБИНА / ТУРБОРЕАКТИВНЫЙ ДВИГАТЕЛЬ — причинная модель.
 *
 * Цикл Брайтона с приближёнными характеристиками компрессора и турбины,
 * инерцией вала (ротора) и реальными аварийными режимами:
 *   • прогар (light-off) и раскрутка,
 *   • горячий пуск (температура газов выше предела),
 *   • помпаж компрессора (оборот по карте характеристик),
 *   • срыв пламени в камере сгорания (бедная смесь),
 *   • заброс оборотов турбины.
 *
 * Все величины в СИ.
 */

import {
  R_GAS, GAMMA, CP, P_AMB, T_AMB, clamp, smoothstep, exhaustVelocity, type Fuel,
} from './core';

export interface TurbineConfig {
  label: string;
  kind: 'turbojet' | 'turbocharger';
  /** расчётная степень повышения давления */
  prDesign: number;
  /** расчётные обороты, об/мин */
  nDesign: number;
  /** расчётный расход воздуха, кг/с */
  mdotDesign: number;
  /** КПД компрессора (политропический) */
  etaC: number;
  /** КПД турбины */
  etaT: number;
  /** момент инерции ротора, кг·м² */
  inertia: number;
  /** площадь сопла турбины (выхлоп в атмосферу), м² */
  turbineNozzle: number;
  /** площадь выхлопного сопла двигателя, м² (0 для турбонаддува) */
  exhaustNozzle: number;
  /** предел температуры газов, °C */
  egtLimit: number;
  /** максимальный расход топлива, кг/с */
  maxFuel: number;
  /** крутящий момент пускового двигателя, Н·м */
  starterTorque: number;
  /** минимальная доля оборотов для прогара */
  lightOff: number;
  /** начальная частота вращения, об/мин */
  nIdle: number;
  /** момент трения и обдува при номинальных оборотах, Н·м */
  frictionTorque: number;
}

export type TurbineStatus =
  | 'off' | 'starting' | 'lightoff' | 'idle' | 'running' | 'accel'
  | 'hotstart' | 'surge' | 'flameout' | 'overspeed' | 'damaged';

export interface TurbineSnapshot {
  t: number;
  status: TurbineStatus;
  n: number;              // об/мин
  nFrac: number;          // доля от расчётных
  pr: number;             // степень повышения давления
  mdot: number;           // кг/с воздуха
  egt: number;            // °C — температура газов за турбиной
  t3: number;             // °C — температура газов после камеры сгорания
  boost: number;          // Па (наддув) — для турбонаддува
  thrust: number;         // Н
  mdotFuel: number;       // кг/с
  fuelAirRatio: number;   // кг топлива / кг воздуха
  powerC: number;         // Вт
  powerT: number;         // Вт
  starterOn: boolean;
  bleedOpen: boolean;
  surgeMargin: number;    // 0..1
  combustorLit: boolean;
  failure: string;
  exhaustMach: number;
  exhaustTemp: number;    // °C статическая в выхлопе
  choked: boolean;
  egtMargin: number;      // °C до предела (положительное = запас)
  spoolTorque: number;    // Н·м
  fuelPressure: number;   // бар — давление в топливной магистрали
}

const SUBSTEP = 1 / 2000;

export class Turbine {
  cfg: TurbineConfig;
  fuel: Fuel;
  t = 0;

  // состояние
  private omega = 0;          // рад/с
  private pT4 = 1.45 * P_AMB; // давление за турбиной (впуск в атмосферу), лаг
  private ER = 0.4;           // отношение давлений на турбине
  private xFlow = 1;          // нормированный расход компрессора
  private xTarget = 1;
  private lit = false;
  private ignTimer = 0;
  private status: TurbineStatus = 'off';
  private failure = '';
  private starterOn = false;
  private bleed = 0;
  private fuelCmd = 0;        // команда подачи топлива 0..1
  private throttle = 0;       // дроссель 0..1
  private mdotFuel = 0;
  private thrustF = 0;
  private surgeTimer = 0;
  private damaged = false;
  private fuelPressure = 0;   // давление в магистрали, бар (для запуска насоса)
  private blowoutTimer = 0;
  private exhaustMach = 0;
  private exhaustChoked = false;
  private spoolTorque = 0;

  constructor(cfg: TurbineConfig, fuel: Fuel) {
    this.cfg = cfg;
    this.fuel = fuel;
  }

  get nRpm() { return (this.omega * 60) / (2 * Math.PI); }

  // ---------- команды ----------
  startStarter(on: boolean) { this.starterOn = on; }
  setFuel(cmd: number) { this.fuelCmd = clamp(cmd, 0, 1); }
  setThrottle(cmd: number) { this.throttle = clamp(cmd, 0, 1); }
  setBleed(open: boolean) { this.bleed = open ? 1 : 0; }
  /** Подача топлива: в турбине это «насос», в турбонаддуве — регулятор */
  get fuelCommand() { return this.fuelCmd; }

  advance(dt: number) {
    const n = Math.max(1, Math.min(4000, Math.round(dt / SUBSTEP)));
    const h = dt / n;
    for (let i = 0; i < n; i++) this.step(h);
  }

  private step(dt: number) {
    const cfg = this.cfg;
    const fuel = this.fuel;
    this.t += dt;

    const nRpm = this.nRpm;
    const nFrac = nRpm / cfg.nDesign;
    const omega = this.omega;

    // ---------- 1. характеристика компрессора ----------
    // Достижимая степень повышения давления: PR_cap = 1 + (PR_расч−1)·(n/n_расч)²
    const prCap = 1 + (cfg.prDesign - 1) * nFrac * nFrac;
    // Нормированный расход: x = ṁ/ṁ_расч. Линия срыва (помпажа) смещается
    // вниз при снижении оборотов.
    const xSurge = 0.46 + 0.22 * nFrac + 0.28 * this.bleed;
    // Требуемая степень повышения давления со стороны турбины
    const prDemand = (this.pT4 / Math.max(0.05, this.ER)) / P_AMB;
    // Рабочая точка на карте: с ростом расхода давление падает
    const prWork = Math.min(prCap, prDemand);
    this.xTarget = clamp(
      1 - (prCap - prWork) / (0.42 * Math.max(prCap, 1e-3)),
      0, 1.12,
    );
    // Помпаж: рабочая точка ушла за линию срыва
    const surging = this.xFlow < xSurge - 0.02 || this.xTarget <= 0.001;
    if (surging) {
      this.surgeTimer += dt;
      if (this.surgeTimer > 0.03) { this.status = 'surge'; this.failure = 'surge'; }
    } else this.surgeTimer = Math.max(0, this.surgeTimer - dt * 0.5);

    // Расход воздуха: инерция потока в компрессоре (τ ≈ 40 мс)
    const xEq = surging ? xSurge * 0.85 : this.xTarget;
    this.xFlow += (xEq - this.xFlow) * Math.min(1, dt / 0.04);
    const mdotAir = Math.max(0, cfg.mdotDesign * nFrac * this.xFlow);

    // Степень повышения давления по факту
    const pr = Math.max(1, prCap * (1 - 0.42 * (this.xFlow - 1)));
    const pT2 = P_AMB * pr;
    const t2 = T_AMB + (T_AMB * (Math.pow(pr, (GAMMA - 1) / GAMMA) - 1)) / cfg.etaC;

    // ---------- 2. камера сгорания ----------
    // Подача топлива ограничена насосом: при малых оборотах давление в
    // магистрали падает, и насос не может продавить топливо.
    const pumpOk = smoothstep(0.12, 0.25, nFrac);
    const fuelCmd = this.fuelCmd * pumpOk;
    const mdotFuelTarget = fuelCmd * cfg.maxFuel;
    this.mdotFuel += (mdotFuelTarget - this.mdotFuel) * Math.min(1, dt / 0.12);
    this.fuelPressure = 0.2 + 4.8 * smoothstep(0.1, 0.3, nFrac) * clamp(this.fuelCmd * 3, 0, 1);

    const far = this.mdotFuel / Math.max(1e-6, mdotAir); // массовое отношение
    // Пределы горения в камере (в массовых долях): бедная смесь срывается,
    // богатая — коптит и недогоревает
    const leanLimit = 0.0085;
    const richLimit = 0.11;
    let etaB = 0;
    if (far > leanLimit && far < richLimit) {
      const dev = Math.abs(far - 0.035) / 0.035;
      etaB = clamp(1 - 0.35 * dev, 0.55, 1);
    } else if (far >= richLimit) etaB = clamp(1 - 12 * (far - richLimit), 0.25, 0.85);

    const canLight = nFrac > cfg.lightOff && far > leanLimit * 0.9 && far < richLimit * 1.2;
    if (!this.lit && canLight && (this.ignTimer > 0 || this.status === 'starting')) {
      this.lit = true;
      this.ignTimer = 0;
    }
    if (this.lit && (far <= leanLimit * 0.75 || this.damaged)) {
      this.blowoutTimer += dt;
      if (this.blowoutTimer > 0.05) { this.lit = false; this.failure = this.failure || 'blowout'; }
    } else this.blowoutTimer = 0;

    const hAir = mdotAir * CP * t2;
    const hFuel = etaB * this.mdotFuel * fuel.lhv * 1e6;
    const denom = (mdotAir + this.mdotFuel) * CP;
    let t3 = (hAir + hFuel) / Math.max(1e-6, denom);
    t3 = clamp(t3, T_AMB, 2200);
    const pT3 = pT2 * 0.965;

    // ---------- 3. турбина ----------
    const mdotGas = mdotAir + this.mdotFuel;
    // Давление за турбиной: ищем p, при котором сопло турбины пропускает mdotGas
    const pT4Target = this.solveTurbineBackPressure(mdotGas, t3, pT3);
    this.pT4 += (pT4Target - this.pT4) * Math.min(1, dt / 0.06);
    this.ER = clamp(this.pT4 / Math.max(1e3, pT3), 0.05, 0.98);
    const t4 = t3 * (1 - cfg.etaT * (1 - Math.pow(Math.max(1e-3, this.pT4 / pT3), (GAMMA - 1) / GAMMA)));
    const powerT = mdotGas * CP * Math.max(0, t3 - t4);
    const powerC = mdotAir * CP * Math.max(0, t2 - T_AMB);
    // Потери на трение и обдув — в виде момента (кулоновское + ветровое)
    const torqueFric = cfg.frictionTorque * (0.35 + nFrac * nFrac);

    // ---------- 4. динамика вала ----------
    const torque = (powerT - powerC) / Math.max(omega, 1) - torqueFric;
    this.spoolTorque = torque;
    let domega = torque / cfg.inertia;
    if (this.starterOn) domega += cfg.starterTorque / cfg.inertia;
    // При помпаже компрессор отбирает мощность — турбина перегружена
    this.omega = Math.max(0, this.omega + domega * dt);
    if (this.omega > (cfg.nDesign * 1.08 * 2 * Math.PI) / 60) {
      this.status = 'overspeed'; this.failure = 'overspeed';
    }

    // ---------- 5. выхлопная струя и тяга ----------
    let thrust = 0, tExit = t4, pExit = this.pT4;
    let mach = 0, choked = false;
    if (cfg.kind === 'turbojet' && cfg.exhaustNozzle > 0) {
      const pAmb = P_AMB;
      if (this.pT4 > pAmb * 1.893) {
        choked = true;
        pExit = this.pT4 / 1.893;
        tExit = t4 * (2 / (GAMMA + 1));
        mach = 1;
        thrust = mdotGas * Math.sqrt(GAMMA * R_GAS * tExit) + (pExit - pAmb) * cfg.exhaustNozzle;
      } else {
        const ve = exhaustVelocity(this.pT4, t4, pAmb);
        pExit = pAmb;
        tExit = t4 * Math.pow(pAmb / this.pT4, (GAMMA - 1) / GAMMA);
        mach = ve / Math.sqrt(GAMMA * R_GAS * tExit);
        thrust = mdotGas * ve;
      }
    } else {
      // Турбонаддув: выхлоп уходит в атмосферу, тяга минимальна
      const ve = exhaustVelocity(Math.max(this.pT4, P_AMB * 1.02), t4, P_AMB);
      tExit = t4;
      mach = ve / Math.sqrt(GAMMA * R_GAS * tExit);
      thrust = mdotGas * ve * 0.08; // импульс выхлопа — но не тяга реакции
    }
    this.exhaustMach = mach;
    this.exhaustChoked = choked;
    this.thrustF += (thrust - this.thrustF) * Math.min(1, dt / 0.06);

    // ---------- 6. аварийные режимы ----------
    const egt = t4 - 273.15;
    if (egt > cfg.egtLimit) {
      this.failure = 'hotstart';
      this.status = 'hotstart';
      if (egt > cfg.egtLimit + 60 && this.t > 1) {
        this.damaged = true;
        this.status = 'damaged';
      }
    }
    if (this.damaged) this.lit = false;

    // Пуск: зажигание
    if (this.status === 'starting' || this.status === 'off') {
      if (this.starterOn && nFrac > 0.05) this.status = 'starting';
      if (this.ignTimer > 0) this.ignTimer -= dt;
    }
    if (this.lit && this.status !== 'surge' && this.status !== 'damaged') {
      if (nFrac < cfg.nIdle * 0.9) this.status = 'lightoff';
      else if (this.throttle > 0.05) this.status = 'running';
      else this.status = 'idle';
    }
    if (!this.lit && this.status !== 'surge' && this.status !== 'damaged' && this.status !== 'hotstart') {
      if (this.mdotFuel > 0) this.status = 'off';
    }
    this.fuelPressure = this.fuelPressure;
  }

  /** Обратная задача: давление за турбиной при заданном расходе через сопло */
  private solveTurbineBackPressure(mdot: number, t3: number, pT3: number): number {
    const A = this.cfg.turbineNozzle;
    if (A <= 0) return P_AMB;
    // оцениваем T4 при предположении p4 = 0.5·p3
    const guessP4 = Math.max(P_AMB * 1.02, pT3 * 0.45);
    const t4 = t3 * (1 - this.cfg.etaT * (1 - Math.pow(guessP4 / pT3, (GAMMA - 1) / GAMMA)));
    // расход через сопло при p4 (истечение в атмосферу)
    const flow = (p4: number) => {
      if (p4 <= P_AMB) return 0;
      const ratio = p4 / P_AMB;
      const cd = 0.92;
      if (ratio > 1.893) {
        return cd * A * p4 * Math.sqrt(GAMMA / (R_GAS * t4)) *
          Math.pow(2 / (GAMMA + 1), (GAMMA + 1) / (2 * (GAMMA - 1)));
      }
      return cd * A * p4 * Math.sqrt((2 * GAMMA) / (R_GAS * t4) *
        (Math.pow(ratio, (GAMMA - 1) / GAMMA) - 1));
    };
    let lo = P_AMB * 1.001, hi = pT3 * 0.98;
    const target = mdot;
    if (flow(lo) >= target) return lo;
    if (flow(hi) <= target) return hi;
    for (let i = 0; i < 24; i++) {
      const mid = 0.5 * (lo + hi);
      if (flow(mid) < target) lo = mid; else hi = mid;
    }
    return 0.5 * (lo + hi);
  }

  snapshot(): TurbineSnapshot {
    const cfg = this.cfg;
    const nRpm = this.nRpm;
    const nFrac = nRpm / cfg.nDesign;
    const prCap = 1 + (cfg.prDesign - 1) * nFrac * nFrac;
    const xSurge = 0.46 + 0.22 * nFrac + 0.28 * this.bleed;
    const mdotAir = Math.max(0, cfg.mdotDesign * nFrac * this.xFlow);
    const pr = Math.max(1, prCap * (1 - 0.42 * (this.xFlow - 1)));
    const t2 = T_AMB + (T_AMB * (Math.pow(pr, (GAMMA - 1) / GAMMA) - 1)) / cfg.etaC;
    const far = this.mdotFuel / Math.max(1e-6, mdotAir);
    const etaB = far > 0.0085 && far < 0.11 ? 1 : far >= 0.11 ? 0.6 : 0;
    const t3 = clamp((mdotAir * CP * t2 + etaB * this.mdotFuel * this.fuel.lhv * 1e6) /
      Math.max(1e-6, (mdotAir + this.mdotFuel) * CP), T_AMB, 2200);
    const t4 = t3 * (1 - cfg.etaT * (1 - Math.pow(Math.max(1e-3, this.pT4 / (P_AMB * pr * 0.965)), (GAMMA - 1) / GAMMA)));
    return {
      t: this.t,
      status: this.status,
      n: nRpm,
      nFrac,
      pr,
      mdot: mdotAir,
      egt: t4 - 273.15,
      t3: t3 - 273.15,
      boost: P_AMB * (pr - 1),
      thrust: this.thrustF,
      mdotFuel: this.mdotFuel,
      fuelAirRatio: far,
      powerC: mdotAir * CP * Math.max(0, t2 - T_AMB),
      powerT: 0,
      starterOn: this.starterOn,
      bleedOpen: this.bleed > 0,
      surgeMargin: clamp((this.xFlow - xSurge) / 0.3, 0, 1),
      combustorLit: this.lit,
      failure: this.failure,
      exhaustMach: this.exhaustMach,
      exhaustTemp: t4 - 273.15,
      choked: this.exhaustChoked,
      egtMargin: cfg.egtLimit - (t4 - 273.15),
      spoolTorque: this.spoolTorque,
      fuelPressure: this.fuelPressure,
    };
  }
}
