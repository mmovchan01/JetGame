/**
 * УПРОЩЁННАЯ игровая модель двигателей.
 *
 * Показания приборов имеют тот же вид, что и у физических моделей в
 * pulsejet.ts и turbine.ts, но поведение задано простыми правилами, чтобы
 * уровни были проходимы. Сами физические модели оставлены для доработки:
 * с текущими параметрами часть уровней на них не запускается.
 */
import type { LevelDef } from '../game/engines';
import type { PulseJetSnapshot } from './pulsejet';
import type { TurbineSnapshot } from './turbine';

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const approach = (v: number, target: number, dt: number, tau: number) =>
  v + (target - v) * (1 - Math.exp(-dt / tau));

/** Рабочее окно подачи (доля 0..1) и поведение стенки по уровням */
const PULSE: Record<number, { min: number; max: number; heat: number; thrust: number; pressure: number }> = {
  1: { min: 0.15, max: 0.65, heat: 330, thrust: 0.6, pressure: 9000 },
  2: { min: 0.35, max: 0.65, heat: 300, thrust: 3.5, pressure: 22000 },
  3: { min: 0.15, max: 0.85, heat: 800, thrust: 9, pressure: 45000 },
};

export class SimplePulseJet {
  private t = 0;
  private cmd = 0;
  private lit = false;
  private wall = 20;
  private power = 0;
  private soot = 0;
  private failure = '';
  private sparkTime = 0;
  private shock = 0;
  private hot = 0;
  constructor(private level: LevelDef) {}

  setFuel(cmd: number) { this.cmd = clamp(cmd); }
  spark() { this.sparkTime = 0.15; if (!this.isBroken) this.failure = ''; }
  get isBroken() { return this.failure === 'crack'; }

  get resonance() {
    const p = this.level.pulse!;
    const c = 353;
    if (p.valveless) return c / (2 * Math.PI * p.pathLength);
    return (c / (2 * Math.PI)) * Math.sqrt(p.pathArea / (p.chamberVolume * (p.pathLength + p.endCorrection)));
  }

  advance(dt: number) {
    const win = PULSE[this.level.id];
    this.t += dt;
    if (this.sparkTime > 0 && !this.lit && !this.isBroken) {
      if (this.cmd < win.min) this.failure = 'lean';
      else if (this.cmd > win.max) this.failure = 'rich';
      else if (this.wall < 450) { this.lit = true; this.failure = ''; }
    }
    this.sparkTime = Math.max(0, this.sparkTime - dt);

    if (this.lit && this.cmd < win.min) { this.lit = false; this.failure = this.cmd === 0 ? '' : 'lean'; }
    // U-труба и клапанный двигатель: избыток топлива срывает пламя
    if (this.lit && this.cmd > win.max) {
      this.lit = false;
      this.failure = this.level.id === 1 ? 'rich' : 'blowout';
    }
    // стеклянная банка: полная подача в холодную банку — термоудар
    this.shock = this.level.id === 1 && this.lit && this.cmd > 0.45 && this.wall < 100
      ? this.shock + dt : 0;
    if (this.shock > 1.2) { this.failure = 'crack'; this.lit = false; }

    this.power = approach(this.power, this.lit ? this.cmd : 0, dt, 0.25);
    const wallTarget = this.lit ? 40 + win.heat * this.cmd : 20;
    this.wall = approach(this.wall, wallTarget, dt, this.lit ? 14 : 25);
    // клапанный стальной корпус перегревается, если долго держать большую подачу
    this.hot = this.level.id === 3 && this.wall > 520 ? this.hot + dt : 0;
    if (this.hot > 3 && this.lit) { this.lit = false; this.failure = 'overheat'; }
    this.soot = clamp(this.soot + (this.cmd > win.max ? dt * 0.1 : -dt * 0.03));
  }

  snapshot(): PulseJetSnapshot {
    const win = PULSE[this.level.id];
    const k = this.power;
    const on = this.lit;
    const freq = on ? this.resonance * (1 + 0.04 * (this.cmd - 0.4) + 0.008 * Math.sin(this.t * 7)) : 0;
    const amp = on ? win.pressure * k : 0;
    // состав: окно горючести пропана 2,1…9,5 % соответствует окну подачи
    const phi = this.cmd === 0 ? 0 : 0.021 + ((this.cmd - win.min) / (win.max - win.min)) * 0.074;
    const gas = on ? 350 + 500 * k : this.wall;
    return {
      t: this.t,
      status: this.isBroken ? 'cracked' : on ? 'running' : this.cmd > 0 ? 'ready' : 'cold',
      running: on,
      freq,
      freqTarget: this.resonance,
      pressure: 101325 + amp * Math.sin(this.t * 40),
      pressureAmp: amp,
      thrust: on ? win.thrust * k : 0,
      mdot: this.cmd * this.level.pulse!.fuelMaxFlow,
      exhaustTemp: gas,
      wallTemp: this.wall,
      wallTempOuter: 20 + (this.wall - 20) * 0.8,
      wallGradient: (this.wall - 20) * 0.2,
      phi: Math.max(0, phi),
      phiLocal: Math.max(0, phi),
      fuelMass: 0,
      fuelFlow: this.cmd * this.level.pulse!.fuelMaxFlow,
      o2Mass: 0,
      flameIntensity: on ? clamp(0.25 + k) : 0,
      flamePos: 0.5 + (on ? 0.25 * Math.sin(this.t * 23) : 0),
      soot: this.soot,
      cracked: this.isBroken,
      failure: this.failure,
      valveOut: on && Math.sin(this.t * 40) > 0 ? 1 : 0,
      valveIn: on && Math.sin(this.t * 40) <= 0 ? 1 : 0,
      mixtureRich: this.cmd > win.max,
      mixtureLean: this.cmd < win.min,
      efficiency: on ? 0.8 : 0,
      flow: on ? Math.sin(this.t * 40) * k : 0,
      airThroughput: 0,
      hotSpot: gas,
    };
  }
}

export class SimpleTurbine {
  private t = 0;
  private cmd = 0;
  private fuel = 0;      // фактическая подача с задержкой насоса
  private n = 0;         // доля расчётных оборотов
  private egt = 20;
  private lit = false;
  private starter = false;
  private bleed = false;
  private sparkTime = 0;
  private hot = 0;
  private failure = '';
  constructor(private level: LevelDef) {}

  setFuel(cmd: number) {
    const next = clamp(cmd);
    // резкий сброс газа на низких оборотах без сброса воздуха — помпаж
    if (this.lit && !this.bleed && this.cmd - next > 0.35 && this.n < 0.7 && next > 0) {
      this.lit = false;
      this.failure = 'surge';
    }
    this.cmd = next;
  }
  setStarter(on: boolean) { this.starter = on; }
  setBleed(open: boolean) { this.bleed = open; }
  spark() { this.sparkTime = 0.3; if (!this.isBroken) this.failure = ''; }
  get isBroken() { return this.failure === 'hotstart'; }

  advance(dt: number) {
    const cfg = this.level.turbine!;
    const jet = cfg.kind === 'turbojet';
    this.t += dt;
    this.fuel = approach(this.fuel, this.cmd, dt, 0.4);
    if (this.sparkTime > 0 && !this.lit && !this.isBroken && this.n >= 0.2 && this.cmd > 0) {
      this.lit = true;
      this.failure = '';
    }
    this.sparkTime = Math.max(0, this.sparkTime - dt);
    if (this.lit && this.cmd === 0) this.lit = false;

    let target = this.starter ? 0.27 : 0;
    if (this.lit) target = Math.max(target, 0.3 + 0.7 * this.fuel - (this.bleed ? 0.05 : 0));
    this.n = approach(this.n, target, dt, target > this.n ? (jet ? 2.5 : 1.3) : 4);

    // топлива больше, чем успевает раскрутиться ротор → растёт температура
    const excess = Math.max(0, this.fuel - (this.n - 0.25) - 0.25);
    const base = jet ? 400 : 500;
    const egtTarget = this.lit ? base + 300 * this.fuel + 1000 * excess : 20 + 100 * this.n;
    this.egt = approach(this.egt, egtTarget, dt, this.lit ? 0.6 : 5);
    this.hot = this.egt > cfg.egtLimit ? this.hot + dt : 0;
    if (this.hot > 0.6) { this.failure = 'hotstart'; this.lit = false; }
  }

  snapshot(): TurbineSnapshot {
    const cfg = this.level.turbine!;
    const jet = cfg.kind === 'turbojet';
    const n = this.n;
    const pr = 1 + (cfg.prDesign - 1) * n * n;
    const mdot = cfg.mdotDesign * n;
    const thrust = this.lit ? (jet ? 250 : 4) * Math.pow(n, 2.5) : 0;
    const mdotFuel = this.lit ? this.fuel * cfg.maxFuel : 0;
    const choked = jet && this.lit && n > 0.7;
    return {
      t: this.t,
      status: this.isBroken ? 'damaged' : this.failure === 'surge' ? 'surge'
        : this.lit ? (n < cfg.nIdle * 0.9 ? 'lightoff' : 'running')
        : this.starter ? 'starting' : 'off',
      n: n * cfg.nDesign,
      nFrac: n,
      pr,
      mdot,
      egt: this.egt,
      t3: this.egt + (this.lit ? 150 : 0),
      boost: 101325 * (pr - 1),
      thrust,
      mdotFuel,
      fuelAirRatio: mdot > 0 ? mdotFuel / mdot : 0,
      powerC: 0,
      powerT: 0,
      starterOn: this.starter,
      bleedOpen: this.bleed,
      surgeMargin: clamp(this.bleed ? 0.9 : 0.65),
      combustorLit: this.lit,
      failure: this.failure,
      exhaustMach: choked ? 1 : n * 0.7,
      exhaustTemp: this.egt,
      choked,
      egtMargin: cfg.egtLimit - this.egt,
      spoolTorque: 0,
      fuelPressure: 0,
    };
  }
}
