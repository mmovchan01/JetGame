import { PulseEngine, type Failure } from "./engine";
import { CONTAINERS, DEFAULT_CONFIG, FUELS, maxHole, type EngineConfig } from "./specs";

export type LogKind = "info" | "good" | "warn" | "bad";
export interface LogEntry {
  id: number;
  kind: LogKind;
  text: string;
}
export type BenchEvent =
  | { type: "spark" }
  | { type: "fill" }
  | { type: "shake" }
  | { type: "purge" }
  | { type: "bang"; strength: number }
  | { type: "fail"; failure: Failure }
  | { type: "reset" }
  | { type: "config" };

export type ToolId = "fill" | "shake" | "piezo" | "torch" | "purge";

export interface Recipe {
  id: string;
  name: string;
  hint: string;
  cfg: EngineConfig;
  dose: number;
  gas: number;
  autoMix?: boolean;
}

export const RECIPES: Recipe[] = [
  {
    id: "classic",
    name: "Классика",
    hint: "Залейте спирт, взболтайте и подожгите.",
    cfg: { container: "glass", volume: 0.5, hole: 14, tube: 10, fuel: "ipa" },
    dose: 8,
    gas: 0,
  },
  {
    id: "bass",
    name: "Литровый бас",
    hint: "Длинный патрубок и литр объёма: частота падает почти до 150 Гц.",
    cfg: { container: "glass", volume: 1, hole: 16, tube: 45, fuel: "ipa" },
    dose: 12,
    gas: 0,
  },
  {
    id: "gas",
    name: "Газовая жестянка",
    hint: "Впрысните дозу бутана и подожгите. После поджига кран откроется сам (авто φ).",
    cfg: { container: "tin", volume: 0.42, hole: 18, tube: 0, fuel: "butane" },
    dose: 30,
    gas: 0,
    autoMix: true,
  },
  {
    id: "mach",
    name: "Диски Маха",
    hint: "Впрысните газ, подожгите, затем откройте компрессор до 10–12 г/с.",
    cfg: { container: "tin", volume: 0.42, hole: 8, tube: 0, fuel: "butane" },
    dose: 20,
    gas: 0,
    autoMix: true,
  },
];

export const DOSE = {
  ipa: { min: 0.5, max: 20, def: 8, unit: "мл", pow: 1.4 },
  gasoline: { min: 0.03, max: 5, def: 1.5, unit: "мл", pow: 2.2 },
  butane: { min: 5, max: 120, def: 30, unit: "мг", pow: 1.2 },
} as const;

export const FILL_TIME = 1.5;
export const PIEZO_TIME = 0.75;
export const PURGE_TIME = 1.3;

const f2 = (x: number) => x.toFixed(2).replace(".", ",");

/** Стенд: действия игрока, таймеры инструментов и журнал поверх физического ядра. */
export class Bench {
  cfg: EngineConfig = { ...RECIPES[0].cfg };
  engine = new PulseEngine(this.cfg);
  dose = RECIPES[0].dose;
  /** открытие газового крана, г/с */
  gas = 0;
  /** подача компрессора, г/с */
  boost = 0;
  strobeOn = false;
  strobeHz = 120;
  pyro = 0.65;
  cutaway = false;

  fillT = 0;
  shakeT = 0;
  piezoT = 0;
  purgeT = 0;
  private sparked = false;
  private checkT = 0;
  private wasRunning = false;
  private wasFlame = false;
  private flameT = 0;
  private bangPeak = 0;

  log: LogEntry[] = [];
  private logId = 0;
  private listeners = new Set<() => void>();
  private eventListeners = new Set<(e: BenchEvent) => void>();
  version = 0;

  constructor() {
    this.say("info", "Залейте топливо, взболтайте банку и подожгите.");
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  onEvent(fn: (e: BenchEvent) => void) {
    this.eventListeners.add(fn);
    return () => void this.eventListeners.delete(fn);
  }
  private emit(e: BenchEvent) {
    this.eventListeners.forEach((l) => l(e));
  }
  private changed() {
    this.version++;
    this.listeners.forEach((l) => l());
  }
  say(kind: LogKind, text: string) {
    if (this.log[0]?.text === text) return;
    this.log = [{ id: ++this.logId, kind, text }, ...this.log].slice(0, 6);
    this.changed();
  }

  get failed() {
    return this.engine.failed;
  }

  // ------------------------------------------------------------ сборка
  setConfig(patch: Partial<EngineConfig>) {
    const prev = this.cfg;
    const cfg = { ...prev, ...patch };
    if (patch.container && patch.container !== prev.container) cfg.volume = CONTAINERS[cfg.container].volDef;
    cfg.hole = Math.min(cfg.hole, maxHole(cfg));
    if (patch.fuel && patch.fuel !== prev.fuel) {
      this.dose = DOSE[patch.fuel].def;
      this.gas = 0;
    }
    this.cfg = cfg;
    const broken = !!this.engine.failed;
    const fresh = cfg.container !== prev.container || cfg.fuel !== prev.fuel || broken;
    if (broken) this.engine.rebuild(cfg);
    else this.engine.retune(cfg);
    if (fresh) {
      this.gas = this.boost = 0;
      this.stopTools();
      this.emit({ type: "reset" });
    } else this.emit({ type: "config" });
    this.changed();
  }

  applyRecipe(r: Recipe) {
    this.cfg = { ...r.cfg };
    this.dose = r.dose;
    this.engine.rebuild(this.cfg);
    this.engine.autoMix = !!r.autoMix;
    this.boost = 0;
    this.gas = r.gas;
    this.stopTools();
    this.emit({ type: "reset" });
    this.say("info", r.hint);
    this.changed();
  }

  newJar() {
    this.engine.rebuild(this.cfg);
    this.gas = this.boost = 0;
    this.stopTools();
    this.emit({ type: "reset" });
    this.say("info", "На стенде новая банка: чистая и холодная.");
    this.changed();
  }

  private stopTools() {
    this.fillT = this.shakeT = this.piezoT = this.purgeT = this.checkT = 0;
    this.engine.torch = false;
    this.engine.shake = 0;
    this.engine.purge = 0;
    this.wasRunning = this.wasFlame = false;
  }

  setDose(v: number) {
    this.dose = v;
    this.changed();
  }

  // ------------------------------------------------------------ инструменты
  use(tool: ToolId) {
    const e = this.engine;
    if (e.failed) {
      this.say("bad", "Банка разрушена. Поставьте новую.");
      return;
    }
    const burning = e.flame > 0.2;
    switch (tool) {
      case "fill":
        if (this.fillT > 0) return;
        if (burning) return this.say("warn", "В горящую камеру топливо не доливают. Сначала задуйте пламя.");
        if (e.fuel.liquid && e.liquidMl + this.dose > 26) return this.say("warn", "Топлива уже достаточно: лужа займёт полкамеры.");
        this.fillT = FILL_TIME;
        this.emit({ type: "fill" });
        break;
      case "shake":
        if (burning) return this.say("warn", "Работающий двигатель не взбалтывают.");
        this.shakeT = Math.min(4, this.shakeT + 1.8);
        this.emit({ type: "shake" });
        break;
      case "piezo":
        if (this.piezoT > 0) return;
        this.piezoT = PIEZO_TIME;
        this.sparked = false;
        break;
      case "torch":
        e.torch = !e.torch;
        this.checkT = e.torch ? 0.9 : 0;
        break;
      case "purge":
        this.purgeT = PURGE_TIME;
        this.emit({ type: "purge" });
        break;
    }
    this.changed();
  }

  drain() {
    this.engine.drain();
    this.say("info", "Топливо слито.");
  }
  setGas(v: number) {
    this.gas = v;
    this.engine.autoMix = false;
    this.changed();
  }
  setAutoMix(v: boolean) {
    this.engine.autoMix = v;
    this.changed();
  }
  setBoost(v: number) {
    this.boost = v;
    this.changed();
  }
  setFan(v: boolean) {
    this.engine.fan = v;
    this.changed();
  }
  setStrobe(on: boolean, hz = this.strobeHz) {
    this.strobeOn = on;
    this.strobeHz = Math.max(5, Math.min(900, hz));
    this.changed();
  }
  /** частота вспышек чуть ниже частоты двигателя: картинка медленно «ползёт» вперёд */
  lockStrobe() {
    const f = this.engine.freq;
    if (f < 20) return this.say("warn", "Стробоскоп не к чему привязать: пульсаций нет.");
    this.strobeHz = Math.max(5, f - 1.5);
    this.strobeOn = true;
    this.changed();
  }
  setPyro(h: number) {
    this.pyro = h;
    this.changed();
  }
  setCutaway(v: boolean) {
    this.cutaway = v;
    this.emit({ type: "config" });
    this.changed();
  }

  /** почему смесь не взялась */
  diagnose(): string {
    const e = this.engine;
    const f = FUELS[this.cfg.fuel];
    const phi = e.phiStatic;
    if (e.airFraction < 0.42 && e.mP > e.mF) return "В камере одни продукты сгорания, кислорода нет. Продуйте банку.";
    if (phi < 0.02) return "Не загорается: в камере нет паров топлива.";
    if (phi < f.phiLean)
      return f.liquid && e.liquidMl > 0.02
        ? `Бедная смесь, φ = ${f2(phi)}, нужно от ${f2(f.phiLean)}. Взболтайте, чтобы топливо испарилось.`
        : `Бедная смесь, φ = ${f2(phi)}, нужно от ${f2(f.phiLean)}. Добавьте топлива.`;
    if (phi > f.phiRich) return `Переобогащено, φ = ${f2(Math.min(phi, 99))} при пределе ${f2(f.phiRich)}. Захлёбывается без кислорода: продуйте банку.`;
    return "Искра не попала в смесь. Попробуйте ещё раз.";
  }

  private flameoutReason(): string {
    const e = this.engine;
    const f = FUELS[this.cfg.fuel];
    if (f.liquid && e.liquidMl < 0.05) return "Заглох: топливо кончилось.";
    if (e.phiRun > f.phiRunRich * 0.55)
      return f.liquid
        ? `Захлебнулся: лужа прогрелась и испаряется быстрее, φ = ${f2(e.phiRun)}, воздуха не хватает.`
        : `Захлебнулся: φ = ${f2(e.phiRun)}, воздуха через отверстие не хватает. Прикройте кран.`;
    if (!f.liquid && this.gas < 0.005 && !e.autoMix) return "Заглох: газовый кран закрыт, топливо выгорело.";
    if (e.phiRun < 0.75) return `Заглох: смесь обеднела до φ = ${f2(e.phiRun)}, камера остыла.`;
    if (this.cfg.tube > 25) return "Заглох: патрубок возвращает в камеру собственный выхлоп вместо воздуха.";
    if (this.cfg.hole > 20) return "Заглох: отверстие велико, давление стравливается раньше, чем заряд сгорает.";
    return "Заглох: тепла пульсаций не хватает на потери в стенки.";
  }

  // ------------------------------------------------------------ такт
  tick(dt: number) {
    const e = this.engine;
    if (this.fillT > 0) {
      const t0 = FILL_TIME - this.fillT;
      this.fillT = Math.max(0, this.fillT - dt);
      const t1 = FILL_TIME - this.fillT;
      const w = (t: number) => Math.max(0, Math.min(1, (t - 0.5) / 0.7));
      e.addFuel(this.dose * (w(t1) - w(t0)));
      if (this.fillT === 0) {
        const f = FUELS[this.cfg.fuel];
        this.say(
          "info",
          f.liquid
            ? this.cfg.fuel === "gasoline" && e.liquidMl > 0.3
              ? "Бензин летуч: не взбалтывайте, поджигайте, когда φ дойдёт до 0,7–1,5."
              : "Топливо на донце. Взболтайте, чтобы смесь испарилась."
            : `Газ впрыснут, φ = ${f2(e.phiStatic)}.`,
        );
      }
    }
    if (this.shakeT > 0) {
      this.shakeT = Math.max(0, this.shakeT - dt);
      e.shake = 1;
      if (this.shakeT === 0) {
        e.shake = 0;
        const f = FUELS[this.cfg.fuel];
        const phi = e.phiStatic;
        if (phi > f.phiRich) this.say("warn", this.diagnose());
        else if (phi > f.phiLean) this.say("info", `Смесь готова, φ = ${f2(phi)}. Поджигайте.`);
        else this.say("warn", this.diagnose());
      }
    }
    if (this.purgeT > 0) {
      this.purgeT = Math.max(0, this.purgeT - dt);
      e.purge = this.purgeT > 0 ? 1 : 0;
      if (this.purgeT === 0) this.say("info", "Камера продута, внутри свежий воздух.");
    }
    if (this.piezoT > 0) {
      this.piezoT = Math.max(0, this.piezoT - dt);
      if (!this.sparked && this.piezoT < PIEZO_TIME - 0.4) {
        this.sparked = true;
        e.ignite(70);
        this.checkT = 0.25;
        this.emit({ type: "spark" });
      }
    }
    if (!e.autoMix) e.gasFlow += (this.gas * 1e-3 - e.gasFlow) * Math.min(1, dt * 8);
    if (this.cfg.fuel !== "butane") e.gasFlow = 0;
    e.boostSet = this.boost * 1e-3;
    e.strobeHz = this.strobeOn ? this.strobeHz : 0;

    e.advance(dt);

    const flame = e.flame > 0.3;
    if (flame) this.flameT += dt;
    this.bangPeak = Math.max(this.bangPeak * (1 - dt * 3), e.p - 101325);
    if (this.checkT > 0) {
      this.checkT = Math.max(0, this.checkT - dt);
      if (flame) this.checkT = 0;
      else if (this.checkT === 0 && !e.failed) this.say("warn", this.diagnose());
    }
    if (flame && !this.wasFlame) {
      this.flameT = 0;
      this.emit({ type: "bang", strength: 1 });
    }
    if (e.failed && (this.wasFlame || this.wasRunning || this.gas || this.boost || !this.reported)) {
      if (!this.reported) {
        this.reported = true;
        this.gas = this.boost = 0;
        e.torch = false;
        this.emit({ type: "fail", failure: e.failed });
        this.say("bad", e.failed.reason + ".");
      }
    }
    if (!e.failed) {
      this.reported = false;
      if (e.running && !this.wasRunning && e.runTime > 0.35) {
        this.wasRunning = true;
        this.say("good", "Режим пойман: двигатель сам всасывает воздух и держит пульсации.");
      }
      if (!flame && this.wasFlame) {
        if (this.purgeT <= 0) {
          if (this.wasRunning) this.say("warn", this.flameoutReason());
          else this.say("warn", this.flameT < 0.6 ? "Хлопок, но режим не удержался: камера не успела прогреться." : this.flameoutReason());
        }
        this.wasRunning = false;
      }
    } else this.wasRunning = false;
    this.wasFlame = flame && !e.failed;
  }
  private reported = false;
}

export { DEFAULT_CONFIG };
