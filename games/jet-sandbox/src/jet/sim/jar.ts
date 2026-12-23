import { FUELS, P_ATM, R, vaporFraction, VESSELS, type FuelId, type VesselId } from "./data";

export interface JarConfig {
  vessel: VesselId;
  hole: number; // диаметр отверстия, м
  tube: number; // длина трубки-резонатора, м
  diffuser: boolean; // медный конус-диффузор
  drip: boolean; // капельница с топливом
  bath: boolean; // лоток с водой под банкой
  fuel: FuelId;
}

export type FlameOut = "fuel" | "rich" | "lean" | "air" | "cold" | "tube" | "covered" | "broken";

export type JarEvent =
  | { type: "ignite"; strength: number }
  | { type: "nothing"; reason: FlameOut }
  | { type: "flare" }
  | { type: "out"; reason: FlameOut }
  | { type: "lidpop" }
  | { type: "crack" }
  | { type: "shatter" };

export type Phase = "idle" | "burn" | "exhaust" | "intake" | "mix" | "flare";

const CV = 25; // Дж/(моль·К)
const CP = CV + R;
const M_AIR = 0.029;
const LID = 0.0008;

export class JarSim {
  cfg: JarConfig;
  ambient = 293.15;

  nAir = 0;
  nFuel = 0;
  nBurn = 0;
  T = 293.15;
  mdot = 0; // кг/с, плюс = наружу
  P = P_ATM;

  liquid = 0; // кг
  Tliq = 293.15;
  wet = 0; // плёнка на стенках после встряхивания, 0..1
  Tin = 293.15;
  Tout = 293.15;
  private Tavg = 293.15;

  running = false;
  flare = false;
  burning = false;
  private charge = 0;
  private chargeStart = 1;
  private tau = 0.004;
  burnRate = 0; // моль топлива/с
  lastMix = 0; // смесь в момент последней вспышки
  private sinceBurn = 0;
  private inflow = 0; // моль свежего воздуха с последней вспышки

  lidOn = true;
  covered = false;
  cracked = false;
  broken = false;
  private damage = 0;

  time = 0;
  runTime = 0;
  pulses = 0;
  private lastPulse = 0;
  private periods: number[] = [];
  thrust = 0; // Н, сглаженная
  peakP = 0; // Па
  velocity = 0; // м/с в отверстии
  lastOut: FlameOut | null = null;
  events: JarEvent[] = [];

  constructor(cfg: JarConfig, ambient = 293.15) {
    this.cfg = { ...cfg };
    this.ambient = ambient;
    this.reset();
  }

  get vessel() {
    return VESSELS[this.cfg.vessel];
  }
  get fuel() {
    return FUELS[this.cfg.fuel];
  }
  get n() {
    return this.nAir + this.nFuel + this.nBurn;
  }
  get liquidMl() {
    return (this.liquid / this.fuel.density) * 1e6;
  }
  get maxMl() {
    return Math.round(this.vessel.volume * 1e6 * 0.08);
  }
  /** Доля паров топлива в горючей части газа. */
  get mixture() {
    const s = this.nFuel + this.nAir;
    return s > 0 ? this.nFuel / s : 0;
  }
  get vapor() {
    return this.nFuel / this.n;
  }
  get frequency() {
    if (!this.running || this.flare || this.periods.length < 3) return 0;
    return this.periods.length / this.periods.reduce((a, b) => a + b, 0);
  }
  /** Насколько фронт пламени текущей вспышки прошёл вглубь банки, 0..1. */
  get front() {
    return Math.min(1, (this.time - this.lastPulse) / (this.tau * 1.7));
  }
  /** Отношение диаметра отверстия к характерному размеру банки. */
  get holeRatio() {
    return this.cfg.hole / Math.cbrt(this.vessel.volume);
  }
  get phase(): Phase {
    if (this.flare) return "flare";
    if (!this.running) return "idle";
    if (this.burning && this.burnRate > 0.004) return "burn";
    if (this.velocity > 8) return "exhaust";
    if (this.velocity < -8) return "intake";
    return "mix";
  }

  reset() {
    const n = (P_ATM * this.vessel.volume) / (R * this.ambient);
    this.nAir = n;
    this.nFuel = this.nBurn = 0;
    this.T = this.Tin = this.Tout = this.Tliq = this.Tavg = this.ambient;
    this.mdot = this.liquid = this.wet = this.damage = 0;
    this.running = this.flare = this.burning = this.cracked = this.broken = this.covered = false;
    this.lidOn = true;
    this.burnRate = this.thrust = this.peakP = this.velocity = this.runTime = this.pulses = 0;
    this.periods = [];
    this.lastOut = null;
    this.P = P_ATM;
  }

  pour(ml: number, fuel: FuelId) {
    if (fuel !== this.cfg.fuel) {
      this.cfg.fuel = fuel;
      this.liquid = 0;
      this.ventilate();
    }
    this.liquid = Math.min((this.maxMl * this.fuel.density) / 1e6, this.liquid + (ml * this.fuel.density) / 1e6);
    this.Tliq = this.ambient;
  }

  /** Взбалтывание: пар быстро приходит к насыщению, стенки покрываются каплями. */
  shake() {
    if (this.liquid <= 0 && this.wet <= 0) return;
    const n = this.n;
    const target = vaporFraction(this.fuel, this.Tliq) * 0.96 * n;
    const add = Math.min(Math.max(0, target - this.nFuel), this.liquid / this.fuel.molar);
    const k = add / n;
    // пар вытесняет часть газа наружу через отверстие
    this.nAir *= 1 - k;
    this.nBurn *= 1 - k;
    this.nFuel = this.nFuel * (1 - k) + add;
    this.liquid = Math.max(0, this.liquid - add * this.fuel.molar);
    this.wet = 1;
  }

  ventilate() {
    this.nAir = (P_ATM * this.vessel.volume) / (R * this.ambient);
    this.nFuel = this.nBurn = 0;
    this.T = this.ambient;
    this.mdot = 0;
  }

  /** Охладить банку (в холодильник). */
  chill(T: number) {
    this.Tin = this.Tout = this.Tliq = this.Tavg = T;
    this.T = T;
    this.wet = 0;
  }

  /** Облить водой: тепловой удар по горячему стеклу. */
  splash() {
    const hot = this.Tin - 290;
    this.Tout = 290;
    if (!this.vessel.metal && hot > 42) this.hurt(hot > 68 ? 3 : 1.2);
    else this.Tin = Math.max(290, this.Tin - 30);
    this.Tliq = Math.max(this.ambient, this.Tliq - 12);
  }

  cover() {
    this.covered = true;
    if (this.flare) this.stop("covered");
  }
  uncover() {
    this.covered = false;
  }

  ignite() {
    this.covered = false;
    if (this.broken || this.running) return;
    const x = this.mixture;
    const f = this.fuel;
    if (x < f.lfl) {
      this.events.push({ type: "nothing", reason: this.liquid > 0 && vaporFraction(f, this.Tliq) < f.lfl * 1.15 ? "cold" : this.liquid > 0 || this.wet > 0 ? "lean" : "fuel" });
      return;
    }
    this.lastOut = null;
    this.runTime = 0;
    this.pulses = 0;
    this.periods = [];
    this.running = true;
    this.lastPulse = this.time;
    if (x > f.ufl || !this.lidOn || this.holeRatio > 0.31) {
      this.flare = true;
      this.events.push({ type: "flare" });
      return;
    }
    this.startBurn(true);
  }

  stop(reason: FlameOut) {
    if (!this.running) return;
    this.running = this.flare = this.burning = false;
    this.burnRate = 0;
    this.lastOut = reason;
    this.events.push({ type: "out", reason });
  }

  private startBurn(first: boolean) {
    const a = (1 - this.fuel.stoich) / this.fuel.stoich; // молей воздуха на моль топлива
    const V = this.vessel.volume;
    const size = Math.cbrt(V) / 0.081;
    const boost = this.cfg.diffuser ? 1.15 : 1;
    if (first) {
      this.charge = Math.min(this.nFuel, this.nAir / a) * 0.62;
      this.tau = 0.046 * size;
    } else {
      const air = Math.min(this.nAir, this.inflow * 1.5 * boost, this.n * 0.36);
      this.charge = Math.min(this.nFuel * 0.8, air / a);
      this.tau = 0.005 * size;
      const period = this.time - this.lastPulse;
      this.periods.push(period);
      if (this.periods.length > 8) this.periods.shift();
    }
    this.lastPulse = this.time;
    this.lastMix = this.mixture;
    this.chargeStart = this.charge;
    this.burning = true;
    this.pulses++;
    const strength = (this.charge * this.fuel.lhv) / (V * 9e5);
    this.events.push({ type: "ignite", strength: first ? 1.6 : Math.min(1.4, strength) });
  }

  private hurt(amount: number) {
    this.damage += amount;
    if (this.damage >= 1 && !this.cracked) {
      this.cracked = true;
      this.events.push({ type: "crack" });
    }
    if (this.damage >= 2.6 && !this.broken) {
      this.broken = true;
      this.stop("broken");
      this.nFuel = 0;
      this.events.push({ type: "shatter" });
    }
  }

  step(dt: number) {
    this.time += dt;
    const v = this.vessel;
    const f = this.fuel;
    const V = v.volume;
    const Aw = 2 * Math.PI * v.radius * (v.height + v.radius);

    let n = this.nAir + this.nFuel + this.nBurn;
    this.P = (n * R * this.T) / V;
    const dP = this.P - P_ATM;

    // --- поток через отверстие (масса газа в горловине обладает инерцией) ---
    let d = this.cfg.hole;
    let L = LID + this.cfg.tube;
    if (!this.lidOn) {
      d = v.radius * 1.6;
      L = 0.02;
    }
    const A = (Math.PI * d * d) / 4;
    const Cd = this.covered || this.broken ? 0 : this.cfg.tube > 0 ? 0.72 : 0.62;
    if (Cd > 0) {
      const rho = this.mdot >= 0 ? (this.P * M_AIR) / (R * this.T) : (P_ATM * M_AIR) / (R * this.ambient);
      const inertia = A / (L + 0.85 * d);
      const drag = (1 + (0.03 * this.cfg.tube) / d) / (2 * rho * Cd * Cd * A * A);
      this.mdot = (this.mdot + dt * inertia * dP) / (1 + dt * inertia * drag * Math.abs(this.mdot));
      this.velocity = this.mdot / (rho * Cd * A);
    } else {
      this.mdot = 0;
      this.velocity = 0;
    }

    let U = n * CV * this.T;
    const moles = (Math.abs(this.mdot) / M_AIR) * dt;
    if (this.mdot > 0) {
      const k = Math.min(0.4, moles / n);
      this.nAir -= this.nAir * k;
      this.nFuel -= this.nFuel * k;
      this.nBurn -= this.nBurn * k;
      U -= k * n * CP * this.T;
    } else if (moles > 0) {
      this.nAir += moles;
      this.inflow += moles;
      U += moles * CP * this.ambient;
    }

    // --- горение ---
    this.burnRate = 0;
    if (this.burning) {
      const a = (1 - f.stoich) / f.stoich;
      const want = (this.charge / this.tau + this.chargeStart * 4) * dt;
      const burn = Math.max(0, Math.min(want, this.charge, this.nFuel, this.nAir / a));
      this.nFuel -= burn;
      this.nAir -= burn * a;
      this.nBurn += burn * (1 + a) * 1.02;
      this.charge -= burn;
      this.burnRate = burn / dt;
      U += burn * f.lhv * 0.72;
      if (burn <= 0 || this.charge < this.chargeStart * 0.04) {
        this.burning = false;
        this.sinceBurn = 0;
        this.inflow = 0;
      }
    }

    // --- теплоотдача газа в стенку ---
    const h = 28 + 1.3 * Math.min(160, Math.abs(this.velocity));
    n = this.nAir + this.nFuel + this.nBurn;
    const cooling = Math.min(0.5, (h * Aw * dt) / (n * CV));
    this.T = U / (n * CV);
    this.T -= (this.T - this.Tin) * cooling;
    this.T = Math.max(220, Math.min(2500, this.T));

    // --- испарение: спокойная поверхность почти не парит, струя воздуха размешивает ---
    let evap = 0;
    if (this.liquid > 0 || this.wet > 0) {
      const xs = vaporFraction(f, this.Tliq);
      const deficit = xs - this.nFuel / n;
      if (deficit > 0) {
        const jet = Math.max(0, -this.velocity);
        const K = Math.PI * v.radius * v.radius * (0.15 + 1.5 * jet) + this.wet * Aw * (1.5 + 0.5 * jet) + (this.flare ? 0.014 : 0);
        evap = Math.min(K * deficit * dt, this.liquid / f.molar);
        this.nFuel += evap;
        this.liquid = Math.max(0, this.liquid - evap * f.molar);
      }
    }
    this.wet = Math.max(0, this.wet - dt * (this.running ? 0.12 : 0.008));
    if (this.cfg.drip && this.running) {
      const k = Math.pow(V / 0.54e-3, 0.7);
      if (this.liquidMl < 4 * k) this.liquid += 0.9e-6 * k * f.density * dt;
    }

    // --- тепло в стекле и жидкости ---
    this.Tavg += (this.T - this.Tavg) * Math.min(1, dt / 0.25);
    const C = v.mass * v.cp;
    const hw = this.running ? (this.cfg.diffuser ? 24 : 34) * (this.flare ? 0.4 : 1) : 6;
    const qIn = hw * Aw * (this.Tavg - this.Tin);
    const G = (v.k * Aw) / v.wall;
    const through = Math.min(G * dt, C * 0.2) * (this.Tin - this.Tout);
    this.Tin += (qIn * dt - through) / (C / 2);
    this.Tout += (through - 11 * Aw * (this.Tout - this.ambient) * dt) / (C / 2);
    if (this.liquid > 1e-6) {
      const cl = this.liquid * 2500;
      // на ходу большую часть теплоты испарения возвращает пламя
      const latent = evap * 38000 * (this.running && !this.flare ? 0.06 : 1);
      this.Tliq += (1.6 * (this.Tin - this.Tliq) * dt - latent) / cl;
      this.Tliq = Math.max(this.ambient - 25, Math.min(f.id === "acetone" ? 329 : 351, this.Tliq));
    }

    if (this.cfg.bath) {
      this.Tliq += (this.ambient - this.Tliq) * Math.min(1, dt * 0.9);
      this.Tout += ((this.ambient - this.Tout) * 45 * Aw * 0.3 * dt) / (C / 2);
    }

    // --- трещины от перепада температуры по толщине стекла ---
    if (!v.metal && !this.broken) {
      const over = this.Tin - this.Tout - 31;
      if (over > 0) this.hurt((over * dt) / 130);
    }

    // --- режимы горения ---
    if (this.flare) {
      this.runTime += dt;
      const burn = Math.min(this.nFuel, (0.0005 + this.nFuel * 0.16) * dt);
      this.nFuel -= burn;
      this.nAir += burn; // на место сгоревшего пара подсасывается воздух
      this.burnRate = burn / dt;
      if (this.nFuel / n < f.lfl * 0.7 && this.liquid <= 0) this.stop("fuel");
      else if (this.lidOn && this.holeRatio <= 0.31 && this.runTime > 0.5 && this.mixture < f.ufl * 0.85 && this.mixture > f.lfl) {
        this.flare = false;
        this.startBurn(true);
      }
    } else if (this.running) {
      this.runTime += dt;
      if (!this.burning) {
        this.sinceBurn += dt;
        const size = Math.cbrt(V) / 0.081;
        const tauMix = 0.031 * size * (this.cfg.diffuser ? 0.85 : 1) * (1 + this.cfg.tube * 3);
        // малое отверстие не успевает впустить порцию воздуха, пока газ горяч
        const need = 0.085 + Math.max(0, 0.13 - this.holeRatio) * 4;
        const x = this.mixture;
        if (this.sinceBurn > tauMix && this.inflow > need * n && this.velocity > -45 && x >= f.lfl && x <= f.ufl && this.T > 420) {
          if (this.cfg.tube > 3 * Math.cbrt(V)) this.stop("tube");
          else this.startBurn(false);
        } else if (this.sinceBurn > 0.4) {
          const reason: FlameOut = this.covered
            ? "covered"
            : x > f.ufl || (this.liquid > 0 && vaporFraction(f, this.Tliq) > f.stoich * 1.7)
              ? "rich"
              : x < f.lfl
                ? this.liquid <= 0
                  ? "fuel"
                  : "lean"
                : this.inflow <= need * n
                  ? "air"
                  : "cold";
          this.stop(reason);
        }
      }
    }

    if (this.lidOn && dP > 80000 && !this.covered) {
      this.lidOn = false;
      this.burning = false;
      this.events.push({ type: "lidpop" });
      if (this.running) {
        if (this.liquid > 0 || this.nFuel / n > f.lfl) this.flare = true;
        else this.stop("fuel");
      }
    }

    // --- тяга: импульс струи из отверстия ---
    const boost = 1 + 0.3 * Math.min(1, this.cfg.tube / 0.05);
    const F = this.mdot > 0 && this.running ? this.mdot * this.velocity * 0.42 * boost : 0;
    this.thrust += (F - this.thrust) * Math.min(1, dt / 0.22);
    this.peakP = Math.max(dP, this.peakP * (1 - Math.min(1, dt / 0.35)));
  }
}
