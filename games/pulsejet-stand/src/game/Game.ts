import { AudioEngine, SIM_RATE } from "../audio/AudioEngine";
import { DEFAULT_CONFIG, FUELS, CONTAINERS, type EngineConfig } from "../sim/configs";
import { JET_N, NPR_CRIT, PulsejetSim } from "../sim/physics";
import { World, type SlowState, type ViewPreset, type VisualState } from "../three/World";

export type Tone = "idle" | "run" | "warn" | "fail";

export interface Telemetry {
  freq: number;
  jitter: number;
  fH: number;
  thrustG: number;
  thrustPeakG: number;
  pPeak: number;
  pMin: number;
  npr: number;
  phi: number;
  phiLo: number;
  phiHi: number;
  T: number;
  Tw: [number, number, number];
  load: number;
  fuelLeft: number;
  heatKw: number;
  airIn: number;
  pulsing: boolean;
  burning: boolean;
  fps: number;
}

export interface SweepPoint {
  hole: number;
  freq: number;
  thrust: number;
  state: "pulse" | "quiet" | "out" | "burst";
}

export interface UiState {
  cfg: EngineConfig;
  gasMg: number;
  airG: number;
  torch: boolean;
  cooling: boolean;
  shaking: boolean;
  busy: boolean;
  timeScale: number;
  strobe: { on: boolean; mode: "sync" | "free"; hz: number; drift: number };
  cutaway: boolean;
  view: ViewPreset | null;
  volume: number;
  status: { tone: Tone; title: string; text: string };
  tele: Telemetry;
  failure: PulsejetSim["failure"];
  sweep: { running: boolean; progress: number; series: { size: number; points: SweepPoint[] }[]; key: string };
}

export const SWEEP_HOLES = [4, 6, 8, 10, 12, 14, 16, 18, 20, 23, 26];
export const SCOPE_N = 1600;
const SCOPE_DECIM = 4;
const G = 9.81e-3;

const ru = (x: number, d: number) => x.toFixed(d).replace(".", ",");

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

class Shot implements VisualState {
  time = 0;
  fl = 0;
  heat = 0;
  T = 293;
  inflow = 0;
  phi = 1;
  npr = 1;
  ext = 0;
  jetH = new Float32Array(JET_N);
  jetF = new Float32Array(JET_N);
  jetV = new Float32Array(JET_N);
}

export class Game {
  sim = new PulsejetSim({ ...DEFAULT_CONFIG });
  audio = new AudioEngine();
  world: World;
  state: UiState;
  /** осциллограмма: давление (кПа) и тяга (г) */
  scopeP = new Float32Array(SCOPE_N);
  scopeF = new Float32Array(SCOPE_N);
  scopeI = 0;
  /** медленный тренд, 4 точки в секунду */
  trend: { T: number; F: number }[] = [];

  private subs = new Set<() => void>();
  private raf = 0;
  private last = 0;
  private uiT = 0;
  private trendT = 0;
  private live = new Shot();
  private shot = new Shot();
  private flashed = false;
  private nextFlash = 0;
  private phase = 0;
  private seenPulse = -1;
  private firedPulse = -1;
  private mdotPrev = 0;
  private nz = 0;
  private vapour = 0;
  private pyro = 20;
  private failSeen = false;
  private wasBurning = false;
  private stopNote = "";
  private crackStep = 0;
  private decim = 0;
  private sloshT = 0;
  private seq = 0;
  private dead = false;
  private visHidden = () => {
    this.last = performance.now();
  };

  constructor(host: HTMLElement) {
    this.world = new World(host);
    this.state = {
      cfg: { ...DEFAULT_CONFIG },
      gasMg: 0,
      airG: 0,
      torch: false,
      cooling: false,
      shaking: false,
      busy: false,
      timeScale: 1,
      strobe: { on: false, mode: "sync", hz: 18, drift: 0.3 },
      cutaway: true,
      view: "general",
      volume: 0.8,
      status: { tone: "idle", title: "", text: "" },
      tele: this.telemetry(),
      failure: null,
      sweep: { running: false, progress: 0, series: [], key: "" },
    };
    this.world.onViewChange = (view) => this.set({ view });
    this.world.setConfig(this.state.cfg);
    this.world.setView("general", false);
    document.addEventListener("visibilitychange", this.visHidden);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => this.subs.delete(f);
  };
  getState = () => this.state;
  private set(p: Partial<UiState>) {
    this.state = { ...this.state, ...p };
    this.subs.forEach((f) => f());
  }

  // ---------- настройка ----------
  setConfig(p: Partial<EngineConfig>) {
    const prev = this.state.cfg;
    const cfg = { ...prev, ...p };
    if (p.fuel && p.fuel !== prev.fuel) cfg.dose = FUELS[p.fuel].doseDefault;
    const rebuild = cfg.container !== prev.container || cfg.size !== prev.size || cfg.fuel !== prev.fuel || cfg.startC !== prev.startC;
    if (rebuild || this.sim.failure) {
      this.set({ cfg });
      this.newJar();
      return;
    }
    if (cfg.holeMm !== prev.holeMm || cfg.neckMm !== prev.neckMm) {
      this.sim.setNeck(cfg.holeMm, cfg.neckMm);
      this.world.setConfig(cfg);
    }
    this.sim.cfg.dose = cfg.dose;
    this.set({ cfg });
  }

  /** чистая холодная банка с текущими настройками */
  newJar() {
    this.seq++;
    this.sim.configure(this.state.cfg);
    this.sim.gasFeed = 0;
    this.sim.airFeed = 0;
    this.world.setConfig(this.state.cfg);
    this.world.tool("piezo", false);
    this.world.tool("pipette", false);
    this.failSeen = false;
    this.wasBurning = false;
    this.stopNote = "";
    this.crackStep = 0;
    this.trend = [];
    this.pyro = this.state.cfg.startC;
    this.live = new Shot();
    this.shot = new Shot();
    this.scopeP.fill(0);
    this.scopeF.fill(0);
    this.set({ gasMg: 0, airG: 0, torch: false, shaking: false, busy: false, failure: null });
  }

  // ---------- инструменты ----------
  async fill() {
    void this.audio.start();
    if (this.state.busy || this.sim.failure) return;
    const id = this.seq;
    const f = FUELS[this.state.cfg.fuel];
    this.set({ busy: true });
    this.stopNote = "";
    if (f.liquid) {
      this.world.tool("pipette", true);
      await wait(380);
      if (id !== this.seq || this.dead) return;
      const n = 12;
      this.world.pourFx(0.72);
      this.audio.pour(true);
      for (let i = 0; i < n; i++) {
        this.sim.addDose(this.state.cfg.dose / n);
        await wait(55);
        if (id !== this.seq || this.dead) return;
      }
      this.world.tool("pipette", false);
    } else {
      this.audio.pour(false);
      this.sim.addDose(this.state.cfg.dose);
      await wait(900);
      if (id !== this.seq || this.dead) return;
    }
    this.set({ busy: false });
  }

  setShaking(on: boolean) {
    void this.audio.start();
    if (this.sim.failure) return;
    if (on && this.sim.burning) return;
    this.sim.shaking = on;
    this.set({ shaking: on });
  }

  /** отпустить банку; короткого нажатия хватает — трясём не меньше 1,4 с модельного времени */
  async shakeFor(started: number) {
    const id = this.seq;
    await this.waitSim(Math.max(0, started + 1.4 - this.sim.time), id);
    if (id === this.seq && !this.dead) this.setShaking(false);
  }

  async ignite() {
    void this.audio.start();
    if (this.state.busy || this.sim.failure) return;
    const id = this.seq;
    this.set({ busy: true });
    this.world.tool("piezo", true);
    await wait(400);
    if (id !== this.seq || this.dead) return;
    this.audio.piezo();
    this.world.sparkFx();
    this.sim.sparkNow();
    this.stopNote = "";
    await wait(260);
    if (id !== this.seq || this.dead) return;
    this.world.tool("piezo", false);
    this.noteIgnition();
    this.set({ busy: false });
  }

  setTorch(on: boolean) {
    void this.audio.start();
    if (this.sim.failure) return;
    this.set({ torch: on });
    this.world.tool("torch", on);
    const id = this.seq;
    setTimeout(() => {
      if (id !== this.seq || this.state.torch !== on) return;
      this.sim.torch = on;
      if (on) {
        this.sim.lastIgnition = this.sim.diagnose();
        this.noteIgnition();
      }
    }, on ? 330 : 0);
  }

  private noteIgnition() {
    if (this.sim.burning) return;
    const f = FUELS[this.state.cfg.fuel];
    const map: Record<string, string> = {
      nofuel: "В банке нет топлива. Сначала заправьте её.",
      lean: `Смесь бедная: φ = ${ru(this.sim.phi, 2)}, нижний предел ${ru(this.sim.limits()[0], 2)}. ${f.liquid ? "Взболтайте подольше, долейте или нагрейте банку." : "Добавьте газа."}`,
      rich: `Смесь переобогащена: φ = ${ru(this.sim.phi, 1)} при верхнем пределе ${ru(this.sim.limits()[1], 1)}. Парам не хватает кислорода. Продуйте банку и уменьшите дозу${f.id === "petrol" ? " или охладите её" : ""}.`,
      stratified: "У горла почти нет паров: они лежат у дна. Взболтайте банку.",
      quench: "Отверстие уже 3 мм: пламя гаснет в канале, не дойдя до камеры.",
      "no-oxygen": "В банке остались продукты сгорания и мало кислорода. Продуйте её.",
    };
    this.stopNote = map[this.sim.lastIgnition] ?? "";
  }

  setGas(mg: number) {
    void this.audio.start();
    if (this.sim.failure) return;
    this.sim.gasFeed = mg * 1e-6;
    this.set({ gasMg: mg });
  }
  setAir(g: number) {
    void this.audio.start();
    if (this.sim.failure) return;
    this.sim.airFeed = g * 1e-3;
    this.set({ airG: g });
  }
  setCooling(on: boolean) {
    void this.audio.start();
    this.sim.cooling = on;
    this.set({ cooling: on });
  }
  purge() {
    void this.audio.start();
    if (this.sim.failure || this.sim.burning) return;
    this.sim.purge();
    this.audio.puff();
    this.stopNote = "";
  }

  /** ждать модельное время: на слабой машине оно может отставать от реального */
  private async waitSim(sec: number, id: number) {
    const t = this.sim.time + sec;
    while (this.sim.time < t && id === this.seq && !this.dead) await wait(30);
  }

  /** весь порядок действий одной кнопкой */
  async quickStart() {
    void this.audio.start();
    this.newJar();
    if (this.state.timeScale !== 1) this.setTimeScale(1);
    const id = this.seq;
    const ok = () => id === this.seq && !this.dead;
    await wait(150);
    if (!ok()) return;
    await this.fill();
    if (!ok()) return;
    this.setShaking(true);
    await this.waitSim(1.5, id);
    if (!ok()) return;
    this.setShaking(false);
    await this.waitSim(0.6, id);
    if (!ok()) return;
    if (!FUELS[this.state.cfg.fuel].liquid) this.setGas(90);
    await this.ignite();
  }

  setTimeScale(v: number) {
    this.set({ timeScale: v });
  }
  setStrobe(p: Partial<UiState["strobe"]>) {
    const strobe = { ...this.state.strobe, ...p };
    if (p.on) this.nextFlash = this.sim.time;
    this.set({ strobe });
  }
  setCutaway(on: boolean) {
    this.world.setCutaway(on);
    this.set({ cutaway: on });
  }
  setView(v: ViewPreset) {
    this.world.setView(v);
  }
  setVolume(v: number) {
    void this.audio.start();
    this.audio.setVolume(v);
    this.set({ volume: v });
  }

  // ---------- карта режимов: та же модель, прогнанная без графики ----------
  async runSweep() {
    if (this.state.sweep.running) return;
    const base = { ...this.state.cfg };
    const gas = FUELS[base.fuel].liquid ? 0 : Math.max(60, this.state.gasMg || 90) * 1e-6;
    const key = `${CONTAINERS[base.container].name}, ${FUELS[base.fuel].name.toLowerCase()}, патрубок ${base.neckMm} мм`;
    const series: UiState["sweep"]["series"] = [];
    const sizes = [0, 1, 2];
    let done = 0;
    const total = sizes.length * SWEEP_HOLES.length;
    this.set({ sweep: { running: true, progress: 0, series: [], key } });
    for (const size of sizes) {
      const points: SweepPoint[] = [];
      series.push({ size, points });
      for (const hole of SWEEP_HOLES) {
        points.push(await this.probe({ ...base, size, holeMm: hole }, gas));
        if (this.dead) return;
        done++;
        this.set({ sweep: { running: done < total, progress: done / total, series: series.map((s) => ({ ...s, points: [...s.points] })), key } });
      }
    }
  }

  private async probe(cfg: EngineConfig, gas: number): Promise<SweepPoint> {
    const s = new PulsejetSim(cfg);
    const dt = 1 / 20000;
    const go = async (sec: number, cb?: () => void) => {
      const n = Math.round(sec / dt);
      for (let i = 0; i < n && !s.failure; i++) {
        s.step(dt);
        cb?.();
        if (i % 9000 === 8999) await wait(0);
      }
    };
    s.addDose(cfg.dose);
    s.shaking = true;
    await go(1.4);
    s.shaking = false;
    await go(0.45);
    s.gasFeed = gas;
    s.sparkNow();
    await go(0.6);
    let n = 0;
    let live = 0;
    let f = 0;
    let F = 0;
    await go(1.6, () => {
      n++;
      F += s.thrust;
      if (s.running) {
        live++;
        f += s.freq;
      }
    });
    await wait(0);
    const thrust = F / Math.max(1, n) / G;
    if (s.failure) return { hole: cfg.holeMm, freq: 0, thrust: 0, state: "burst" };
    if (live > n * 0.6) return { hole: cfg.holeMm, freq: f / live, thrust, state: "pulse" };
    return { hole: cfg.holeMm, freq: 0, thrust, state: s.burning ? "quiet" : "out" };
  }

  // ---------- главный цикл ----------
  private frame = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.frame);
    const real = Math.max(0.001, (now - this.last) / 1000);
    const dt = Math.min(0.1, real);
    this.last = now;
    const sim = this.sim;
    const st = this.state;
    const n = Math.round(dt * SIM_RATE);
    const h = st.timeScale / SIM_RATE;
    const pcm = new Float32Array(n);
    const v = this.live;
    let heat = 0;
    let fl = 0;
    let inflow = 0;
    let npr = 1;
    this.flashed = false;
    this.phase = (this.phase + dt * st.strobe.drift) % 1;

    for (let i = 0; i < n; i++) {
      sim.step(h);
      heat += sim.heatRate;
      fl += sim.fl;
      if (sim.u < 0) inflow -= sim.u;
      const q = sim.P / 101325;
      if (q > npr) npr = q;

      // излучение монополя + шум турбулентной струи
      const dm = (sim.mdot - this.mdotPrev) / h;
      this.mdotPrev = sim.mdot;
      this.nz += (Math.random() * 2 - 1 - this.nz) * 0.55;
      pcm[i] = dm * 0.045 + this.nz * (0.13 * Math.pow(sim.thrust, 0.65) + sim.heatRate * 1.1e-6);

      if (++this.decim >= SCOPE_DECIM) {
        this.decim = 0;
        this.scopeP[this.scopeI] = (sim.P - 101325) / 1000;
        this.scopeF[this.scopeI] = sim.loadCell / G;
        this.scopeI = (this.scopeI + 1) % SCOPE_N;
      }
      if (st.strobe.on) this.checkFlash();
    }
    const hidden = document.hidden;
    if (!hidden) this.audio.feed(pcm);

    v.time = sim.time;
    // глаз усредняет за кадр; в замедлении усреднение вырождается в мгновенное значение
    v.heat = heat / n;
    v.fl = fl / n;
    v.inflow = Math.min(1, inflow / n / 14);
    v.npr = npr;
    v.T = sim.T;
    v.ext = sim.ext;
    v.phi = this.phiShown();
    v.jetH.set(sim.jetH);
    v.jetF.set(sim.jetF);
    v.jetV.set(sim.jetV);

    if (sim.failure && !this.failSeen) {
      this.failSeen = true;
      this.world.explode(sim.failure, sim.failEnergy);
      if (sim.failure === "melt") this.audio.explode("tin", 0.05);
      else this.audio.explode(st.cfg.container, sim.failEnergy);
      this.set({ failure: sim.failure, gasMg: 0, airG: 0, torch: false, shaking: false });
    }
    const cs = Math.floor(sim.damage * 4);
    if (cs > this.crackStep && !sim.failure && st.cfg.container === "glass") {
      this.crackStep = cs;
      this.audio.crack();
    }

    this.vapour += ((sim.shaking && sim.fuel.liquid && sim.mL > 0 ? 1 : 0) - this.vapour) * Math.min(1, dt * (sim.shaking ? 3 : 1.4));
    this.pyro += (sim.Tw[1] - 273 - this.pyro) * Math.min(1, dt * 6);
    const phiRun = this.phiShown();
    const slow: SlowState = {
      Tw: sim.Tw,
      Tmax: sim.Tmax,
      soot: sim.soot,
      damage: sim.damage,
      failure: sim.failure,
      mL: sim.mL,
      shaking: sim.shaking,
      torch: st.torch,
      gas: sim.gasFeed,
      air: sim.airFeed,
      cooling: st.cooling,
      strobe: st.strobe.on,
      flash: this.flashed,
      vapour: this.vapour,
      thrustG: sim.thrustAvg / G,
      pyroC: this.pyro,
      smoke: sim.failure ? 0 : sim.fuel.soot * Math.min(1.5, Math.max(0, phiRun - 1.25)) * Math.min(1, sim.heatAvg / 1800 + sim.ext),
    };
    this.world.update(st.strobe.on ? this.shot : v, slow, dt, dt * st.timeScale, real);

    // фоновые шумы стенда
    this.audio.loop("gas", Math.min(0.11, sim.gasFeed * 260));
    this.audio.loop("air", Math.min(0.32, sim.airFeed * 26));
    this.audio.loop("torch", sim.torch ? 0.13 : 0);
    this.audio.loop("fan", st.cooling ? 0.16 : 0);
    if (sim.shaking && sim.mL > 0 && (this.sloshT -= dt) < 0) {
      this.sloshT = 0.13;
      this.audio.slosh();
    }

    this.trendT += dt * st.timeScale;
    if (this.trendT > 0.25) {
      this.trendT = 0;
      this.trend.push({ T: sim.Tw[1] - 273, F: sim.thrustAvg / G });
      if (this.trend.length > 160) this.trend.shift();
    }
    this.uiT += dt;
    if (this.uiT > 0.12) {
      this.uiT = 0;
      this.audio.setBody(st.cfg.container, sim.h, sim.helmholtz(Math.max(600, sim.T)));
      this.set({ tele: this.telemetry(), status: this.describe() });
    }
  };

  private checkFlash() {
    const sim = this.sim;
    const s = this.state.strobe;
    let fire = false;
    if (s.mode === "free" || !sim.running) {
      if (sim.time >= this.nextFlash) {
        this.nextFlash = Math.max(sim.time, this.nextFlash + 1 / s.hz);
        fire = true;
      }
    } else {
      // запуск от датчика давления: вспышка с задержкой «фаза × период» после импульса
      this.seenPulse = sim.lastPulseT;
      if (this.firedPulse !== this.seenPulse && sim.time - this.seenPulse >= this.phase * sim.period) {
        this.firedPulse = this.seenPulse;
        fire = true;
      }
    }
    if (!fire) return;
    this.flashed = true;
    const v = this.shot;
    v.time = sim.time;
    v.heat = sim.heatRate;
    v.fl = sim.fl;
    v.T = sim.T;
    v.inflow = Math.min(1, Math.max(0, -sim.u) / 14);
    v.npr = Math.max(1, sim.P / 101325);
    v.ext = sim.ext;
    v.phi = this.phiShown();
    v.jetH.set(sim.jetH);
    v.jetF.set(sim.jetF);
    v.jetV.set(sim.jetV);
  }

  private phiShown() {
    const s = this.sim;
    // во время работы φ внутри цикла скачет, поэтому показываем отношение расходов
    if (s.heatAvg > 60 && s.airIn > 1e-6) return Math.min(9.9, (s.fuelIn * s.fuel.afr) / s.airIn);
    return Math.min(99, s.phi);
  }

  private telemetry(): Telemetry {
    const s = this.sim;
    const [lo, hi] = s.limits();
    return {
      freq: s.running ? s.freq : 0,
      jitter: s.running ? s.jitter : 0,
      fH: s.helmholtz(s.heatAvg > 60 ? Math.max(s.T, 900) : s.T),
      thrustG: s.thrustAvg / G,
      thrustPeakG: s.thrustPeak / G,
      pPeak: s.pPeak / 1000,
      pMin: s.pMin / 1000,
      npr: s.pPeak / 101325 + 1,
      phi: this.phiShown(),
      phiLo: lo,
      phiHi: hi,
      T: s.T - 273,
      Tw: [s.Tw[0] - 273, s.Tw[1] - 273, s.Tw[2] - 273],
      load: s.failure ? 1 : Math.min(1, Math.max(s.pPeak / s.burstNow + (s.spec.id === "glass" ? s.gradT / 105 : 0), s.damage)),
      fuelLeft: (s.mL / s.fuel.rho) * 1e6,
      heatKw: s.heatAvg / 1000,
      airIn: s.airIn * 1000,
      pulsing: s.running,
      burning: s.burning,
      fps: this.world?.fps ?? 0,
    };
  }

  private describe(): UiState["status"] {
    const s = this.sim;
    const f = s.fuel;
    if (s.failure) {
      const t = {
        overpressure: ["Банку разорвало", `Давление превысило предел прочности. ${s.cfg.holeMm < 9 ? "Через узкое отверстие газ не успел выйти." : "Прочность упала из-за нагрева или заряд был слишком сильным."}`],
        thermal: ["Стекло лопнуло", "Перепад температур по толщине стенки превысил то, что выдерживает стекло."],
        melt: ["Стенка прогорела", "Металл дошёл до температуры плавления. Нужен обдув или меньше топлива."],
      }[s.failure];
      return { tone: "fail", title: t[0], text: t[1] };
    }
    if (s.shaking) return { tone: "idle", title: "Взбалтывание", text: `Пары перемешиваются с воздухом, φ = ${ru(s.phi, 2)}.` };
    if (s.running) {
      this.wasBurning = true;
      const hot = Math.max(...s.Tw) - 273;
      if (hot > (s.spec.id === "alu" ? 420 : s.spec.id === "glass" ? 330 : 750)) return { tone: "warn", title: "Перегрев стенок", text: `Стенка ${ru(hot, 0)} °C, запас прочности тает. Включите обдув или закройте газ.` };
      if (s.jitter > 0.2) return { tone: "warn", title: "Пульсирует с пропусками", text: "Часть циклов не воспламеняется: смесь у края пределов." };
      return { tone: "run", title: "Пульсирует", text: `${ru(s.freq, 1)} циклов в секунду, разброс периода ${ru(s.jitter * 100, 1)} %.` };
    }
    if (s.heatAvg > 60 && s.burnT > 0.3) {
      this.wasBurning = true;
      if (s.airFeed > 0) {
        const choked = s.P / 101325 > NPR_CRIT;
        return choked
          ? { tone: "run", title: "Наддув, истечение звуковое", text: `Давление в ${ru(s.P / 101325, 2)} раза выше атмосферного: в струе стоят диски Маха. Это уже непрерывная камера сгорания.` }
          : { tone: "run", title: "Непрерывное горение с наддувом", text: `Отношение давлений ${ru(s.P / 101325, 2)}. Для дисков Маха нужно больше ${ru(NPR_CRIT, 2)}.` };
      }
      return { tone: "warn", title: "Тихое горение", text: s.cfg.holeMm > 18 ? "Горло слишком широкое: давление не копится, и импульса нет." : "Пламя держится, но в цикл не собирается." };
    }
    if (s.ext > 0.06) return { tone: "warn", title: "Горят пары над горлом", text: `Внутри φ = ${ru(s.phi, 1)}: кислорода нет, пламя питается воздухом снаружи.` };
    if (this.wasBurning) {
      this.wasBurning = false;
      const empty = f.liquid ? s.mL < 4e-5 : s.gasFeed <= 0;
      this.stopNote = empty
        ? "Топливо кончилось."
        : s.phi > f.phiU
          ? `Захлебнулся: φ = ${ru(s.phi, 1)}. Стенки прогрелись, паров стало больше, чем воздуха. Продуйте банку и дайте ей остыть.`
          : "Погас: впуск занял слишком много времени, и поджигать новую порцию стало нечему.";
    }
    if (this.stopNote) return { tone: "warn", title: "Не горит", text: this.stopNote };
    const fuel = s.mL > 0 || s.mF > 1e-6;
    if (!fuel) return { tone: "idle", title: "Банка пуста", text: "Заправьте камеру или нажмите «Быстрый пуск»." };
    const d = s.diagnose();
    if (d === "ok") return { tone: "idle", title: "Готов к поджигу", text: `φ у горла ${ru(s.phiNeck, 2)}, смесь в пределах воспламенения.` };
    if (d === "rich") return { tone: "warn", title: "Смесь слишком богатая", text: `φ = ${ru(s.phi, 1)}. Продуйте банку или уменьшите дозу.` };
    if (d === "quench") return { tone: "warn", title: "Отверстие слишком узкое", text: "Меньше 3 мм пламя в камеру не проходит." };
    return { tone: "idle", title: "Смесь не готова", text: d === "stratified" ? "Пары лежат у дна. Взболтайте банку." : `φ = ${ru(s.phi, 2)}, этого мало. Взболтайте или добавьте топлива.` };
  }

  dispose() {
    this.dead = true;
    this.seq++;
    cancelAnimationFrame(this.raf);
    document.removeEventListener("visibilitychange", this.visHidden);
    this.audio.dispose();
    this.world.dispose();
  }
}
