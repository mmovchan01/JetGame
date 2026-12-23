import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { JarVoice, PipeVoice, Sound, TurboVoice } from "./audio";
import { Volume } from "./gfx/flame";
import { JarModel } from "./gfx/jarModel";
import { GasView, Particles, pointScale } from "./gfx/particles";
import { PipeModel } from "./gfx/pipeModel";
import { Post } from "./gfx/post";
import { buildRigs, TRACK } from "./gfx/rigs";
import { noise3D, softDot } from "./gfx/textures";
import { Thermal } from "./gfx/thermal";
import { TurboModel } from "./gfx/turboModel";
import { BENCH_Y, buildWorkshop, type Workshop } from "./gfx/workshop";
import { FUELS, type FuelId, VESSELS } from "./sim/data";
import { type FlameOut, type JarConfig, JarSim } from "./sim/jar";
import { PipeSim } from "./sim/pipe";
import { TurboSim } from "./sim/turbo";

export type Mode = "jar" | "pipe" | "turbo";
export type Rig = "bench" | "scale" | "cart";
export type Quality = "high" | "medium" | "low";
export type Tone = "info" | "good" | "warn" | "bad";

export interface View {
  xray: boolean;
  thermal: boolean;
  dark: boolean;
  speed: number;
  paused: boolean;
}

export interface Run {
  id: number;
  vessel: string;
  hole: number;
  tube: number;
  fuel: string;
  time: number;
  freq: number;
  thrust: number;
}

export interface Hooks {
  message(text: string, tone: Tone): void;
  run(r: Run): void;
  achieve(id: string): void;
  action(a: string): void;
  hover(label: string | null, x: number, y: number): void;
  quality(q: Quality): void;
  snapshot(s: Snapshot): void;
}

export const REASONS: Record<FlameOut, string> = {
  fuel: "Топливо выгорело. Налейте ещё.",
  rich: "Переобогащение: паров слишком много, не хватает воздуха. Проветрите или дайте банке остыть.",
  lean: "Смесь обеднела: паров не хватило. Взболтайте банку перед поджигом.",
  air: "Банка не успела вдохнуть: отверстие маловато для такого объёма.",
  cold: "Газ остыл раньше, чем вошла свежая порция, и пламя погасло.",
  tube: "Трубка слишком длинная: банка не может втянуть свежий воздух.",
  covered: "Накрыто колпачком: без воздуха пламя погасло.",
  broken: "Банка разбита.",
};

type Tween = { t: number; dur: number; step: (k: number, t: number) => void; done?: () => void };

const smooth = (a: number, b: number, k: number) => {
  const t = Math.max(0, Math.min(1, (k - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

export class World {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 1, 0.02, 30);
  private controls: OrbitControls;
  private post: Post;
  private thermal = new Thermal();
  private workshop: Workshop;
  private rigs: ReturnType<typeof buildRigs>;
  private jarModel = new JarModel();
  private pipeModel: PipeModel;
  private turboModel: TurboModel;
  private chamber: Volume;
  private plume: Volume;
  private lighterFlame: Volume;
  private spill: Volume;
  private gas: GasView;
  private sparks: Particles;
  private smoke: Particles;
  private jarLight = new THREE.PointLight(0x4a78ff, 0, 1.6, 2);
  private lighterLight = new THREE.PointLight(0xffa040, 0, 1, 2);
  private stream: THREE.Mesh;

  sound = new Sound();
  jar: JarSim;
  pipe = new PipeSim();
  turbo = new TurboSim();
  private voices = { jar: new JarVoice(), pipe: new PipeVoice(), turbo: new TurboVoice() };

  mode: Mode = "jar";
  rig: Rig = "bench";
  view: View = { xray: false, thermal: false, dark: false, speed: 1, paused: false };
  quality: Quality;
  ambient = 20;
  demo = true;

  private hooks: Hooks;
  private container: HTMLElement;
  private tweens: Tween[] = [];
  busy = false;
  private time = 0;
  private last = performance.now();
  private darkK = 0;
  private insets = { left: 0, right: 0, top: 0, bottom: 0 };
  private camGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private ratio = 1;
  private frameMs = 16;
  private slowFor = 0;
  private snapAt = 0;
  private lcdAt = 0;
  private raf = 0;
  private ro: ResizeObserver;
  private disposed = false;

  // сглаженные величины для картинки
  private visBurn = 0;
  private visOut = 0;
  private slosh = 0;
  private soot = 0;
  private runPeak = 0;
  private runFreq: number[] = [];
  private wasRunning = false;
  private runCount = 0;
  private cheered = -1;
  private demoWait = 0.2;
  private cartX = 0;
  private cartV = 0;
  private cartBest = 0;
  private coverT = 0;
  private spillT = 0;
  private scaleShown = 0;
  private tareAt = 0;
  private turboManual = false;
  private turboStarted = false;
  private scroll = 0;
  trace = new Float32Array(240);
  traceHead = 0;
  private traceAcc = 0;

  private pointer = { x: 0, y: 0, down: false, moved: 0 };
  private ray = new THREE.Raycaster();
  private hoverAt = 0;

  constructor(container: HTMLElement, hooks: Hooks, quality: Quality, cfg: JarConfig) {
    this.container = container;
    this.hooks = hooks;
    this.quality = quality;
    this.jar = new JarSim(cfg);
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.95;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.localClippingEnabled = true;
    r.transmissionResolutionScale = quality === "high" ? 0.75 : 0.5;
    container.appendChild(r.domElement);
    r.domElement.setAttribute("aria-label", "3D-мастерская");
    this.scene.background = new THREE.Color(0x07070a);
    this.scene.environment = this.makeEnvironment();
    this.scene.environmentIntensity = 0.6;

    this.workshop = buildWorkshop();
    this.scene.add(this.workshop.root);
    this.rigs = buildRigs();
    const R = this.rigs;
    this.scene.add(R.tile, R.scale, R.track, R.cart, R.lighter, R.cup, R.flask, R.bath, R.drip);
    this.scene.add(this.jarModel.group, this.jarModel.shadow, this.jarModel.debris);
    this.jarModel.debris.userData.temp = () => this.jar.Tout;
    this.jarModel.body.userData.temp = () => this.jar.Tout;
    this.jarModel.lid.userData.temp = () => this.jar.Tout + (this.jar.running ? 140 : 0);

    const noise = noise3D(48);
    this.chamber = new Volume("chamber", noise, 56);
    this.plume = new Volume("plume", noise, 150);
    this.lighterFlame = new Volume("plume", noise, 260);
    this.lighterFlame.setBox(0.012, 0.05);
    this.lighterFlame.u.uHole.value = 0.0042;
    this.lighterFlame.colors([1, 0.55, 0.12], [1, 0.22, 0.02], [0.12, 0.26, 1]);
    this.lighterFlame.mesh.visible = false;
    this.spill = new Volume("plume", noise, 24);
    this.spill.setBox(0.14, 0.22);
    this.spill.u.uHole.value = 0.06;
    this.spill.mesh.visible = false;
    this.jarModel.group.add(this.chamber.mesh, this.plume.mesh, this.jarLight);
    this.scene.add(this.lighterFlame.mesh, this.lighterLight, this.spill.mesh);

    this.pipeModel = new PipeModel(noise);
    this.turboModel = new TurboModel(noise);
    this.pipeModel.group.visible = this.turboModel.group.visible = false;
    this.scene.add(this.pipeModel.group, this.turboModel.group);

    const dot = softDot();
    this.gas = new GasView(dot);
    this.jarModel.group.add(this.gas.points);
    this.sparks = new Particles(400, dot, THREE.AdditiveBlending);
    this.smoke = new Particles(500, dot, THREE.NormalBlending);
    this.scene.add(this.sparks.points, this.smoke.points);
    this.stream = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0022, 0.0016, 1, 12),
      new THREE.MeshPhysicalMaterial({ color: 0xdcefff, transparent: true, opacity: 0.7, roughness: 0.02, clearcoat: 1, envMapIntensity: 3, depthWrite: false }),
    );
    this.stream.visible = false;
    this.scene.add(this.stream);

    this.post = new Post(r, this.scene, this.camera, quality === "high" ? 4 : quality === "medium" ? 2 : 0);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.24;
    this.controls.maxDistance = 3.4;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = 1.66;
    this.controls.minAzimuthAngle = -1.25;
    this.controls.maxAzimuthAngle = 1.25;
    this.controls.addEventListener("start", () => (this.camGoal = null));

    this.applyQuality();
    this.rebuildJar();
    this.frameCamera(true);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    const el = r.domElement;
    el.addEventListener("pointerdown", this.onDown);
    el.addEventListener("pointermove", this.onMove);
    el.addEventListener("pointerup", this.onUp);
    el.addEventListener("pointerleave", this.onLeave);
    this.raf = requestAnimationFrame(this.frame);
  }

  private makeEnvironment() {
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.BoxGeometry(10, 6, 10), new THREE.MeshBasicMaterial({ color: 0x1b1714, side: THREE.BackSide })));
    const panel = (w: number, h: number, c: number, k: number, p: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(...p);
      m.lookAt(0, 0, 0);
      env.add(m);
    };
    panel(1.6, 1.1, 0xffd7a6, 4.5, [-2.6, 2, 0.6]);
    panel(2.2, 2.2, 0x8fa4ff, 1.6, [-4.9, 0.6, 1]);
    panel(4, 1.2, 0xfff0da, 1.7, [1, 2.9, 1.5]);
    panel(1.1, 2.4, 0xdfe8ff, 2.4, [3.8, 0.8, 3]);
    panel(6, 0.5, 0xc7a27c, 0.7, [0, -1.4, -4.9]);
    panel(10, 4, 0x6b4a3a, 0.35, [0, -2.9, 0]);
    const pm = new THREE.PMREMGenerator(this.renderer);
    const tex = pm.fromScene(env, 0.02).texture;
    pm.dispose();
    return tex;
  }

  // ------------------------------------------------------------ настройки

  private applyQuality() {
    const q = this.quality;
    this.jarModel.setQuality(q === "low");
    this.workshop.setShadows(q === "high" ? 2048 : q === "medium" ? 1024 : 0);
    const steps = q === "high" ? 46 : q === "medium" ? 30 : 20;
    for (const v of [this.chamber, this.plume, this.lighterFlame, this.spill, ...this.pipeModel.volumes, ...this.turboModel.volumes]) v.u.uSteps.value = steps;
    this.ratio = Math.min(window.devicePixelRatio || 1, q === "high" ? 1.6 : q === "medium" ? 1.3 : 1);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.post.dispose();
    this.post = new Post(this.renderer, this.scene, this.camera, q === "high" ? 4 : q === "medium" ? 2 : 0);
    this.renderer.transmissionResolutionScale = q === "high" ? 0.75 : 0.5;
    this.applyQuality();
    this.resize();
  }

  setInsets(left: number, right: number, top: number, bottom: number) {
    this.insets = { left, right, top, bottom };
    this.resize();
  }

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h);
    this.post.setSize(w, h, this.ratio);
    const { left, right, top, bottom } = this.insets;
    const fw = Math.max(120, w - left - right);
    const fh = Math.max(120, h - top - bottom);
    this.camera.aspect = w / h;
    // в узком свободном окне поле зрения шире, чтобы двигатель помещался целиком
    const fit = Math.max(1, (h / fh) * 0.82, (fh / fw) * 0.92 * (h / fh));
    this.camera.fov = (2 * Math.atan(Math.tan((34 * Math.PI) / 360) * fit) * 180) / Math.PI;
    this.camera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h);
    this.camera.updateProjectionMatrix();
    pointScale.value = (h * this.ratio) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  private frameCamera(instant = false) {
    let target: THREE.Vector3;
    let pos: THREE.Vector3;
    if (this.mode === "pipe") {
      // длинный двигатель: чем уже свободное окно, тем дальше камера
      const free = (this.container.clientWidth - this.insets.left - this.insets.right) / Math.max(1, this.container.clientHeight - this.insets.top - this.insets.bottom);
      const far = Math.max(1, Math.min(2.2, 1.65 / Math.max(0.3, free)));
      target = new THREE.Vector3(-0.05, BENCH_Y + 0.22, -0.04);
      pos = target.clone().addScaledVector(new THREE.Vector3(0.26, 0.4, 1.5), far);
    } else if (this.mode === "turbo") {
      target = new THREE.Vector3(-0.03, BENCH_Y + 0.16, -0.02);
      pos = new THREE.Vector3(0.17, BENCH_Y + 0.39, 0.62);
    } else {
      const v = VESSELS[this.jar.cfg.vessel];
      const size = 0.62 + v.height * 3.4;
      const base = this.rig === "scale" ? 0.05 : this.rig === "cart" ? 0.06 : 0.012;
      const x = this.rig === "cart" ? this.cartX + 0.02 : 0;
      target = new THREE.Vector3(x, BENCH_Y + base + (this.rig === "cart" ? v.radius : v.height * (this.rig === "scale" ? 0.34 : 0.62) + this.jar.cfg.tube * 0.4), 0.055);
      const off = this.rig === "cart" ? new THREE.Vector3(0.05, 0.3, 0.72) : new THREE.Vector3(0.16, 0.17, 0.46);
      pos = target.clone().addScaledVector(off, size * (1 + this.jar.cfg.tube * 1.6));
    }
    if (instant) {
      this.controls.target.copy(target);
      this.camera.position.copy(pos);
      this.controls.update();
      this.camGoal = null;
    } else this.camGoal = { pos, target };
  }

  focusHole() {
    if (this.mode !== "jar") return this.frameCamera();
    const t = this.jarModel.nozzle.getWorldPosition(new THREE.Vector3());
    this.camGoal = { target: t, pos: t.clone().add(new THREE.Vector3(0.07, 0.13, 0.24)) };
  }
  focusReset() {
    this.frameCamera();
  }

  orbit(dx: number, dy: number, zoom: number) {
    this.camGoal = null;
    const off = this.camera.position.clone().sub(this.controls.target);
    const s = new THREE.Spherical().setFromVector3(off);
    s.theta = Math.max(-1.25, Math.min(1.25, s.theta + dx));
    s.phi = Math.max(0.2, Math.min(1.64, s.phi + dy));
    s.radius = Math.max(0.24, Math.min(3.4, s.radius * zoom));
    this.camera.position.copy(this.controls.target).add(off.setFromSpherical(s));
  }

  setMode(mode: Mode) {
    if (mode === this.mode) return;
    this.stopAll();
    this.finishTweens();
    this.mode = mode;
    this.pipeModel.group.visible = mode === "pipe";
    this.turboModel.group.visible = mode === "turbo";
    this.visBurn = this.visOut = 0;
    this.trace.fill(0);
    this.layoutJar();
    this.frameCamera();
    this.sound.ui();
  }

  private stopAll() {
    if (this.jar.running) {
      this.jar.cover();
      this.jar.stop("covered");
      this.jar.events.length = 0;
      this.jar.uncover();
      this.jar.ventilate();
    }
    if (this.wasRunning) this.recordRun();
    this.pipe = new PipeSim();
    this.pipeModel.reset();
    this.turbo = new TurboSim();
    this.turboModel.reset();
    this.turboManual = this.turboStarted = false;
    this.spillT = 0;
  }

  setRig(rig: Rig) {
    if (rig === this.rig || this.jar.running || this.busy) return;
    this.rig = rig;
    this.cartX = TRACK.start;
    this.cartV = 0;
    if (rig !== "bench") this.jar.cfg.bath = false;
    if (rig === "cart") this.jar.cfg.drip = false;
    this.layoutJar();
    this.frameCamera();
    this.sound.clink();
  }

  setConfig(patch: Partial<JarConfig>) {
    if (this.jar.running || this.busy) return false;
    const prev = this.jar.cfg;
    const cfg = { ...prev, ...patch };
    const newVessel = cfg.vessel !== prev.vessel;
    const hardware = newVessel || cfg.hole !== prev.hole || cfg.tube !== prev.tube || cfg.diffuser !== prev.diffuser;
    this.jar.cfg = cfg;
    if (newVessel || this.jar.broken || !this.jar.lidOn) this.resetJar();
    else if (hardware) {
      this.jar.lidOn = true;
      this.rebuildJar();
    } else this.layoutJar();
    if (newVessel) {
      this.frameCamera();
      this.sound.clink();
    } else if (patch.tube !== undefined) this.frameCamera();
    return true;
  }

  setAmbient(c: number) {
    this.ambient = c;
    this.jar.ambient = this.pipe.ambient = this.turbo.ambient = 273.15 + c;
    if (!this.jar.running) {
      this.jar.chill(273.15 + c);
    }
  }

  private rebuildJar() {
    this.jarModel.build(this.jar.cfg);
    const v = this.jar.vessel;
    const rim = this.jarModel.rimY;
    this.chamber.setBox(v.radius, rim);
    this.chamber.u.uR.value = v.radius;
    this.chamber.u.uH.value = rim;
    this.chamber.u.uHole.value = this.jar.cfg.hole / 2;
    this.plume.setBox(0.09, 0.32);
    this.plume.mesh.position.copy(this.jarModel.nozzle.position);
    this.plume.u.uHole.value = this.jar.cfg.hole / 2;
    this.gas.reset(v.radius, rim);
    this.soot = 0;
    this.layoutJar();
  }

  /** Пишет завершённый запуск банки в журнал испытаний. */
  private recordRun() {
    const s = this.jar;
    this.wasRunning = false;
    this.cheered = -1;
    if (this.demo || s.pulses <= 5) return;
    const sorted = [...this.runFreq].sort((a, b) => a - b);
    this.hooks.run({
      id: ++this.runCount,
      vessel: s.vessel.name,
      hole: Math.round(s.cfg.hole * 1000),
      tube: Math.round(s.cfg.tube * 100),
      fuel: s.fuel.name,
      time: s.runTime,
      freq: sorted[sorted.length >> 1] ?? 0,
      thrust: this.runPeak,
    });
  }

  private resetJar() {
    if (this.wasRunning) this.recordRun();
    this.jar.ambient = 273.15 + this.ambient;
    this.jar.reset();
    this.spillT = 0;
    this.smoke.clear();
    this.sparks.clear();
    this.rebuildJar();
    this.wasRunning = false;
  }

  /** Расставляет банку и оснастку под выбранный стенд. */
  private layoutJar() {
    const R = this.rigs;
    const jar = this.mode === "jar";
    const v = this.jar.vessel;
    const Ro = v.radius + (v.metal ? 0.002 : v.wall);
    this.jarModel.group.visible = this.jarModel.shadow.visible = jar && !this.jar.broken;
    this.jarModel.debris.visible = jar;
    R.tile.visible = jar && this.rig === "bench" && !this.jar.cfg.bath;
    R.scale.visible = jar && this.rig === "scale";
    R.track.visible = R.cart.visible = jar && this.rig === "cart";
    R.bath.visible = jar && this.rig === "bench" && this.jar.cfg.bath;
    R.drip.visible = jar && this.rig !== "cart" && this.jar.cfg.drip;
    R.cup.visible = R.flask.visible = jar;
    R.lighter.visible = jar;
    R.tile.position.set(0, BENCH_Y, 0.06);
    R.tile.scale.setScalar(Math.max(1, Ro / 0.06));
    R.tile.scale.y = 1;
    R.scale.position.set(0, BENCH_Y, 0.06);
    R.bath.position.set(0, BENCH_Y, 0.06);
    R.bath.scale.set(Ro + 0.035, 1, Ro + 0.035);
    this.restPose();
    this.placeJar();
    if (R.drip.visible) {
      R.drip.position.set(-Ro - 0.1, BENCH_Y, 0.02);
      R.drip.updateWorldMatrix(true, false);
      this.jarModel.group.updateWorldMatrix(true, false);
      R.setHose(this.jarModel.group.localToWorld(new THREE.Vector3(-v.radius * 0.45, this.jarModel.lidTop, 0.004)));
    }
  }

  private restPose() {
    const R = this.rigs;
    R.lighter.position.set(0.15, BENCH_Y + 0.013, 0.255);
    R.lighter.quaternion.setFromAxisAngle(Y, 0.35);
    R.cup.position.set(-0.2, BENCH_Y, 0.19);
    R.cup.quaternion.identity();
    R.flask.position.set(0.34, BENCH_Y, -0.08);
    R.flask.quaternion.identity();
  }

  /** Положение банки на текущем стенде (без анимационных смещений). */
  private jarHome(): { pos: THREE.Vector3; rot: number } {
    const v = this.jar.vessel;
    if (this.rig === "cart") {
      const axis = 0.052 + v.radius + 0.001;
      return { pos: new THREE.Vector3(this.cartX + this.jarModel.rimY / 2, BENCH_Y + axis, TRACK.z), rot: Math.PI / 2 };
    }
    const y = this.rig === "scale" ? 0.0512 : this.jar.cfg.bath ? 0.0148 : 0.0102;
    return { pos: new THREE.Vector3(0, BENCH_Y + y, this.rig === "scale" ? 0.048 : 0.06), rot: 0 };
  }

  private placeJar() {
    const home = this.jarHome();
    const g = this.jarModel.group;
    g.position.copy(home.pos);
    g.rotation.set(0, 0, home.rot);
    if (this.rig === "cart") {
      this.rigs.cart.position.x = this.cartX;
      this.rigs.fitCradle(this.jar.vessel.radius + (this.jar.vessel.metal ? 0.0016 : this.jar.vessel.wall), this.jarModel.rimY);
    }
    const s = this.jarModel.shadow;
    s.position.set(home.pos.x, this.rig === "scale" ? BENCH_Y + 0.0515 : this.rig === "cart" ? BENCH_Y + 0.0012 : home.pos.y - 0.0002, home.pos.z);
    if (this.rig === "cart") s.position.x = this.cartX;
  }

  // ------------------------------------------------------------ действия

  private tween(dur: number, step: Tween["step"], done?: () => void) {
    this.tweens.push({ t: 0, dur, step, done });
  }

  private finishTweens() {
    for (const t of this.tweens) {
      t.step(1, t.dur);
      t.done?.();
    }
    this.tweens = [];
    this.busy = false;
    this.stream.visible = false;
    this.lighterFlame.mesh.visible = false;
    this.lighterLight.intensity = 0;
  }

  act(action: string) {
    if (this.mode !== "jar" || this.demo) return;
    if (action.startsWith("bottle:")) {
      if (this.jar.running || !this.jar.lidOn || this.jar.broken) return this.hooks.message("Сейчас наливать нельзя: погасите двигатель или возьмите новую банку.", "warn");
      return this.pourJar(action.slice(7) as FuelId);
    }
    if (action === "new") {
      this.finishTweens();
      return this.newJar();
    }
    if (action === "ext") return this.extinguish();
    if (action === "tare") {
      this.tareAt = this.time;
      this.sound.ui();
      return;
    }
    if (action === "cartReset") return this.cartReset();
    if (this.busy) return;
    const jar = this.jar;
    if (jar.broken && action !== "new") return this.hooks.message("Банка разбита. Возьмите новую.", "warn");
    if (action === "cover") return this.coverJar();
    if (action === "splash") return this.splashJar();
    if (jar.running) return this.hooks.message("Сначала погасите двигатель: накройте колпачком.", "warn");
    if (!jar.lidOn) return this.hooks.message("Крышку сорвало. Возьмите новую банку.", "warn");
    if (action === "pour") this.pourJar(jar.cfg.fuel);
    else if (action === "shake") this.shakeJar();
    else if (action === "ignite") this.lightJar();
    else if (action === "air") this.airJar();
  }

  pourJar(fuel: FuelId) {
    const jar = this.jar;
    if (this.busy || jar.running || jar.broken || !jar.lidOn || this.mode !== "jar") return;
    const ml = Math.round(Math.max(4, Math.min(jar.maxMl, jar.vessel.volume * 1e6 * 0.015)));
    if (jar.cfg.fuel === fuel && jar.liquidMl > jar.maxMl - 1) return this.hooks.message("Хватит: лишняя лужа топлива только мешает пульсации.", "warn");
    if (jar.cfg.fuel !== fuel && jar.liquidMl > 0.1) this.hooks.message("Слили старое топливо и проветрили банку.", "info");
    this.busy = true;
    const start = jar.cfg.fuel === fuel ? jar.liquidMl : 0;
    jar.pour(0, fuel);
    const bottle = this.workshop.bottles[fuel];
    const home = bottle.position.clone();
    const homeQ = bottle.quaternion.clone();
    const jg = this.jarModel.group;
    const lid = this.jarModel.lid;
    const base = this.jarHome();
    const upright = new THREE.Vector3(base.pos.x, BENCH_Y + (this.rig === "cart" ? 0.1 : base.pos.y - BENCH_Y), base.pos.z);
    const mouth = upright.clone().add(new THREE.Vector3(0.006, this.jarModel.lidTop + 0.028, 0));
    const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.93);
    const pourPos = mouth.clone().sub(new THREE.Vector3(0, 0.196, 0).applyQuaternion(tilt));
    let poured = 0;
    let soundOn = false;
    this.sound.screw();
    this.tween(
      3,
      (k) => {
        const stand = smooth(0, 0.16, k) - smooth(0.86, 1, k);
        jg.position.lerpVectors(base.pos, upright, stand);
        jg.rotation.z = base.rot * (1 - stand);
        const open = smooth(0.04, 0.2, k) - smooth(0.8, 0.94, k);
        lid.position.set(-open * (this.jar.vessel.radius * 2.3 + 0.02), Math.sin(Math.min(1, open * 1.4) * Math.PI * 0.5) * 0.04 - smooth(0.6, 1, open) * 0.02, open * 0.02);
        lid.rotation.y = open * 7;
        const go = smooth(0.12, 0.36, k) - smooth(0.68, 0.9, k);
        bottle.position.lerpVectors(home, pourPos, go);
        bottle.position.y += Math.sin(go * Math.PI) * 0.12;
        bottle.quaternion.slerpQuaternions(homeQ, tilt, smooth(0.45, 1, go));
        const cap = bottle.getObjectByName("cap");
        if (cap) cap.visible = go < 0.05;
        const flow = k > 0.37 && k < 0.66;
        this.stream.visible = flow;
        if (flow) {
          if (!soundOn) {
            soundOn = true;
            this.sound.pour(0.85);
          }
          const surface = upright.y + 0.012;
          const top = mouth.y - 0.002;
          this.stream.position.set(mouth.x - 0.012 + Math.sin(k * 90) * 0.0006, (top + surface) / 2, mouth.z);
          this.stream.scale.y = top - surface;
        }
        const want = smooth(0.38, 0.68, k) * ml;
        if (want > poured) {
          jar.pour(want - poured, fuel);
          poured = want;
        }
      },
      () => {
        bottle.position.copy(home);
        bottle.quaternion.copy(homeQ);
        lid.position.set(0, 0, 0);
        lid.rotation.set(0, 0, 0);
        this.stream.visible = false;
        this.placeJar();
        this.busy = false;
        this.sound.screw();
        this.hooks.message(`Налито ${(start + ml).toFixed(0)} мл: ${FUELS[fuel].name.toLowerCase()}. Теперь взболтайте, чтобы пары заполнили банку.`, "info");
      },
    );
  }

  private shakeJar() {
    if (this.jar.liquidMl < 0.05 && this.jar.wet <= 0) return this.hooks.message("Банка сухая. Сначала налейте топливо.", "warn");
    this.busy = true;
    this.sound.slosh();
    const g = this.jarModel.group;
    const base = this.jarHome();
    let done = false;
    this.tween(
      1.35,
      (k) => {
        const env = Math.sin(Math.min(1, k) * Math.PI);
        this.slosh = env;
        g.position.copy(base.pos);
        g.position.y += env * 0.07 + Math.sin(k * 52) * 0.012 * env;
        g.position.x += Math.sin(k * 41) * 0.014 * env;
        g.rotation.z = base.rot * (1 - env) + Math.sin(k * 36) * 0.3 * env;
        if (k > 0.45 && !done) {
          done = true;
          this.jar.shake();
        }
      },
      () => {
        this.slosh = 0;
        this.placeJar();
        this.busy = false;
        const x = this.jar.mixture;
        const f = this.jar.fuel;
        if (x > f.ufl) this.hooks.message("Паров слишком много: смесь переобогащена. Проветрите или возьмите другое топливо.", "warn");
        else if (x < f.lfl) this.hooks.message("Паров мало: топливо холодное. Прогрейте гараж или возьмите метанол.", "warn");
        else this.hooks.message("Смесь готова к поджигу. Наденьте воображаемые очки.", "good");
      },
    );
  }

  private lightJar() {
    this.busy = true;
    this.coverT = 0;
    this.jar.uncover();
    const L = this.rigs.lighter;
    const home = L.position.clone();
    const homeQ = L.quaternion.clone();
    this.jarModel.group.updateWorldMatrix(true, true);
    const nozzle = this.jarModel.nozzle.getWorldPosition(new THREE.Vector3());
    const cart = this.rig === "cart";
    const dir = (cart ? new THREE.Vector3(0.45, 0.35, -0.82) : new THREE.Vector3(-0.86, -0.34, -0.38)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(X, dir);
    const tip = nozzle.clone().add(cart ? new THREE.Vector3(-0.018, -0.012, 0.004) : new THREE.Vector3(0.008, 0.008, 0.004));
    const at = tip.clone().addScaledVector(dir, -0.006);
    let lit = false;
    let fired = false;
    this.tween(
      2,
      (k) => {
        const go = smooth(0, 0.32, k) - smooth(0.68, 1, k);
        L.position.lerpVectors(home, at, go);
        L.position.y += Math.sin(go * Math.PI) * 0.06;
        L.quaternion.slerpQuaternions(homeQ, q, go);
        const flame = k > 0.3 && k < 0.66;
        if (flame && !lit) {
          lit = true;
          this.sound.flint();
          const p = this.rigs.lighterTip.getWorldPosition(new THREE.Vector3());
          for (let i = 0; i < 14; i++) this.sparks.emit({ p, v: new THREE.Vector3((Math.random() - 0.5) * 0.3, Math.random() * 0.25, (Math.random() - 0.5) * 0.3), max: 0.2 + Math.random() * 0.2, s0: 0.003, s1: 0.001, color: new THREE.Color(6, 3, 0.6), g: 1.5 });
        }
        this.lighterFlame.mesh.visible = flame;
        if (flame) {
          this.rigs.lighterTip.getWorldPosition(this.lighterFlame.mesh.position);
          this.lighterFlame.u.uPower.value = 0.9;
          this.lighterFlame.u.uLen.value = 0.03 + Math.sin(k * 80) * 0.003;
        }
        this.lighterLight.intensity = flame ? 0.035 + Math.random() * 0.008 : 0;
        this.lighterLight.position.copy(this.lighterFlame.mesh.position).y += 0.02;
        if (k > 0.45 && !fired) {
          fired = true;
          this.runPeak = 0;
          this.runFreq = [];
          this.jar.ignite();
        }
      },
      () => {
        L.position.copy(home);
        L.quaternion.copy(homeQ);
        this.lighterFlame.mesh.visible = false;
        this.lighterLight.intensity = 0;
        this.busy = false;
      },
    );
  }

  private coverJar() {
    this.busy = true;
    const C = this.rigs.cup;
    const home = C.position.clone();
    this.jarModel.group.updateWorldMatrix(true, true);
    const n = this.jarModel.nozzle.getWorldPosition(new THREE.Vector3());
    const cart = this.rig === "cart";
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), cart ? -Math.PI / 2 : 0);
    const at = n.clone().add(cart ? new THREE.Vector3(-0.018, 0, 0) : new THREE.Vector3(0, -0.002, 0));
    let covered = false;
    this.tween(
      2.3,
      (k) => {
        const go = smooth(0, 0.22, k) - smooth(0.78, 1, k);
        C.position.lerpVectors(home, at, go);
        C.position.y += Math.sin(go * Math.PI) * 0.1;
        C.quaternion.identity().slerp(q, go);
        if (k > 0.21 && !covered) {
          covered = true;
          this.sound.clink();
          this.jar.cover();
          this.coverT = 1.2;
        }
      },
      () => {
        C.position.copy(home);
        C.quaternion.identity();
        this.busy = false;
        this.jar.uncover();
      },
    );
  }

  private airJar() {
    this.busy = true;
    this.sound.screw();
    const lid = this.jarModel.lid;
    let done = false;
    this.tween(
      1.4,
      (k) => {
        const open = smooth(0, 0.3, k) - smooth(0.7, 1, k);
        lid.position.y = open * 0.07;
        lid.rotation.y = open * 6;
        if (k > 0.45 && !done) {
          done = true;
          this.sound.whoosh();
          this.jar.ventilate();
          const n = this.jarModel.nozzle.getWorldPosition(new THREE.Vector3());
          for (let i = 0; i < 50; i++) this.smoke.emit({ p: n, v: new THREE.Vector3((Math.random() - 0.5) * 0.12, 0.05 + Math.random() * 0.12, (Math.random() - 0.5) * 0.12), max: 1.4, s0: 0.012, s1: 0.05, color: new THREE.Color(0.55, 0.65, 0.75), a: 0.09, drag: 1.4 });
        }
      },
      () => {
        lid.position.set(0, 0, 0);
        lid.rotation.set(0, 0, 0);
        this.busy = false;
        this.hooks.message(this.jar.liquidMl > 0.1 ? "Проветрили. Жидкость осталась: взболтайте перед поджигом." : "Банка проветрена.", "info");
      },
    );
  }

  private splashJar() {
    this.busy = true;
    const F = this.rigs.flask;
    const home = F.position.clone();
    const top = this.jarHome().pos.clone().add(new THREE.Vector3(0.12, this.jarModel.lidTop + 0.1, 0));
    const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 2.1);
    let hit = false;
    this.tween(
      2.1,
      (k) => {
        const go = smooth(0, 0.3, k) - smooth(0.7, 1, k);
        F.position.lerpVectors(home, top, go);
        F.quaternion.identity().slerp(tilt, go);
        if (k > 0.3 && k < 0.66) {
          const p = this.rigs.flaskTip.getWorldPosition(new THREE.Vector3());
          for (let i = 0; i < 4; i++)
            this.smoke.emit({ p, v: new THREE.Vector3(-0.4 + Math.random() * 0.08, -0.15 - Math.random() * 0.1, (Math.random() - 0.5) * 0.08), max: 0.9, s0: 0.007, s1: 0.006, color: new THREE.Color(0.5, 0.75, 0.95), a: 0.75, g: 2.6, floor: BENCH_Y + 0.004 });
        }
        if (k > 0.38 && !hit) {
          hit = true;
          this.sound.splash();
          const hot = this.jar.Tin - 273.15;
          this.jar.splash();
          if (hot > 55) this.steam(30);
          if (this.jar.running && this.jar.flare) this.jar.stop("covered");
          if (!this.jar.cracked) this.hooks.message(hot > 45 ? "Пар пошёл! Стекло выдержало, но это было на грани." : "Банка мокрая и чуть прохладнее.", "info");
        }
      },
      () => {
        F.position.copy(home);
        F.quaternion.identity();
        this.busy = false;
      },
    );
  }

  private steam(n: number) {
    const p = this.jarHome().pos.clone();
    const r = this.jar.vessel.radius;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.3;
      this.smoke.emit({ p: p.clone().add(new THREE.Vector3(Math.cos(a) * r, Math.random() * this.jar.vessel.height, Math.sin(a) * r)), v: new THREE.Vector3(Math.cos(a) * 0.03, 0.05 + Math.random() * 0.08, Math.sin(a) * 0.03), max: 1.6 + Math.random(), s0: 0.02, s1: 0.09, color: new THREE.Color(0.75, 0.75, 0.78), a: 0.16, drag: 0.6 });
    }
  }

  private newJar() {
    this.busy = true;
    this.resetJar();
    this.sound.clink();
    const g = this.jarModel.group;
    const base = this.jarHome();
    this.tween(
      0.55,
      (k) => {
        g.position.copy(base.pos);
        g.position.y += (1 - smooth(0, 1, k)) * 0.16;
        g.rotation.set(0, (1 - k) * 2.4, base.rot);
      },
      () => {
        this.placeJar();
        this.busy = false;
        this.sound.clink();
      },
    );
  }

  private cartReset() {
    if (this.rig !== "cart" || this.jar.running || this.busy) return;
    this.busy = true;
    const from = this.cartX;
    this.sound.motor(0.7);
    this.tween(
      0.8,
      (k) => {
        this.cartX = from + (TRACK.start - from) * smooth(0, 1, k);
        this.cartV = 0;
        this.placeJar();
      },
      () => {
        this.busy = false;
        this.frameCamera();
      },
    );
  }

  private extinguish() {
    if (this.spillT <= 0) return;
    this.hooks.message("Огнетушитель! Пламя сбито порошком.", "good");
    const from = new THREE.Vector3(0.42, BENCH_Y + 0.28, 0.3);
    const to = this.spill.mesh.position;
    this.sound.setHiss(0.45, 1800);
    this.tween(
      1.3,
      () => {
        const d = to.clone().sub(from).normalize();
        for (let i = 0; i < 8; i++)
          this.smoke.emit({ p: from, v: d.clone().multiplyScalar(0.8 + Math.random() * 0.5).add(new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25)), max: 1.3, s0: 0.014, s1: 0.085, color: new THREE.Color(0.86, 0.85, 0.82), a: 0.34, drag: 1.8, g: 0.2, floor: BENCH_Y + 0.008 });
        this.spillT = Math.min(this.spillT, 0.6);
      },
      () => this.sound.setHiss(0),
    );
  }

  // ----------------------------------------------------- труба и турбина

  pipeControl(cmd: { gas?: number; blower?: boolean; spark?: boolean; stop?: boolean }) {
    const p = this.pipe;
    if (cmd.gas !== undefined) p.gas = cmd.gas;
    if (cmd.blower !== undefined && cmd.blower !== p.blower) {
      p.blower = cmd.blower;
      this.sound.ui();
      if (cmd.blower) this.sound.motor(0.5);
    }
    if (cmd.spark !== undefined && cmd.spark !== p.spark) {
      p.spark = cmd.spark;
      this.sound.ui();
    }
    if (!p.running && p.gas < 0.2 && p.blower && p.spark && (cmd.blower || cmd.spark)) this.hooks.message("Воздух идёт, искра есть. Теперь открывайте вентиль пропана.", "info");
    if (cmd.stop) {
      p.gas = 0;
      p.blower = p.spark = false;
      this.sound.ui();
    }
  }

  turboControl(cmd: { auto?: boolean; stop?: boolean; throttle?: number; ecu?: boolean; starter?: boolean; glow?: boolean; valve?: boolean; ab?: boolean }) {
    const t = this.turbo;
    if (t.destroyed) {
      this.hooks.message("Турбина разрушена. Нажмите «Новый двигатель».", "bad");
      return;
    }
    if (cmd.auto) {
      if (t.stage !== "off") return;
      t.autoStart();
      this.turboManual = false;
      this.sound.motor(1.4);
      this.hooks.message("Автозапуск: стартер раскручивает ротор, блок сам подаст газ и керосин.", "info");
    }
    if (cmd.stop) {
      t.shutdown();
      this.hooks.message("Стоп топлива. Стартер продует горячую турбину.", "info");
    }
    if (cmd.throttle !== undefined) t.throttle = cmd.throttle;
    if (cmd.ecu !== undefined) {
      t.ecu = cmd.ecu;
      t.stage = cmd.ecu && t.lit ? "run" : "off";
      if (!cmd.ecu) {
        this.turboManual = true;
        this.hooks.message("Ручной режим: стартер → свеча → топливный клапан. Газ давайте плавно, иначе помпаж.", "warn");
      } else {
        t.starter = t.glow = false;
        if (!t.lit) t.valve = false;
      }
      this.sound.ui();
    }
    if (!t.ecu) {
      if (cmd.starter !== undefined) t.starter = cmd.starter;
      if (cmd.glow !== undefined) t.glow = cmd.glow;
      if (cmd.valve !== undefined) t.valve = cmd.valve;
    }
    if (cmd.ab !== undefined) {
      t.afterburner = cmd.ab;
      this.sound.ui();
      if (cmd.ab && (!t.lit || t.n < 0.55)) this.hooks.message("Форсаж зажжётся, когда обороты поднимутся выше 72 000.", "info");
    }
  }

  newTurbo() {
    this.turbo = new TurboSim();
    this.turbo.ambient = 273.15 + this.ambient;
    this.turboModel.reset();
    this.turboManual = this.turboStarted = false;
    this.sound.clink();
  }

  // ------------------------------------------------------------ указатель

  private pick(x: number, y: number): THREE.Object3D | null {
    const el = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2(((x - el.left) / el.width) * 2 - 1, -((y - el.top) / el.height) * 2 + 1);
    this.ray.setFromCamera(p, this.camera);
    const hits = this.ray.intersectObjects(this.scene.children, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      let visible = true;
      for (let q: THREE.Object3D | null = o; q; q = q.parent) visible &&= q.visible;
      if (!visible) continue;
      while (o && !o.userData.action) o = o.parent;
      if (o) return o;
      const m = (h.object as THREE.Mesh).material as THREE.Material | undefined;
      if (m && !m.transparent) return null; // непрозрачный предмет загораживает
    }
    return null;
  }

  private onDown = (e: PointerEvent) => {
    this.sound.unlock();
    this.pointer = { x: e.clientX, y: e.clientY, down: true, moved: 0 };
  };
  private onMove = (e: PointerEvent) => {
    if (this.pointer.down) {
      this.pointer.moved += Math.abs(e.clientX - this.pointer.x) + Math.abs(e.clientY - this.pointer.y);
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.hooks.hover(null, 0, 0);
      return;
    }
    if (e.pointerType !== "mouse" || this.demo || performance.now() - this.hoverAt < 80) return;
    this.hoverAt = performance.now();
    const o = this.pick(e.clientX, e.clientY);
    this.renderer.domElement.style.cursor = o ? "pointer" : "grab";
    this.hooks.hover(o ? (o.userData.label as string) : null, e.clientX, e.clientY);
  };
  private onUp = (e: PointerEvent) => {
    const click = this.pointer.down && this.pointer.moved < 8;
    this.pointer.down = false;
    if (!click || this.demo) return;
    const o = this.pick(e.clientX, e.clientY);
    if (!o) return;
    const a = o.userData.action as string;
    if (a.startsWith("bottle:")) {
      if (this.mode === "jar") this.hooks.action(a);
    } else this.hooks.action(a);
  };
  private onLeave = () => this.hooks.hover(null, 0, 0);

  // ------------------------------------------------------------ кадр

  startDemo() {
    this.demo = true;
    this.demoWait = 0.3;
    this.view.dark = true;
  }

  endDemo() {
    this.demo = false;
    this.view.dark = false;
    this.finishTweens();
    this.jar.cfg.drip = false;
    this.resetJar();
    this.cartX = TRACK.start;
    this.visBurn = this.visOut = 0;
    this.trace.fill(0);
    this.frameCamera();
  }

  private runDemo(dt: number) {
    if (this.jar.running) return;
    this.demoWait -= dt;
    if (this.demoWait > 0) return;
    this.demoWait = 1.6;
    this.jar.cfg.drip = false;
    if (this.jar.broken || !this.jar.lidOn) this.resetJar();
    this.jar.chill(293);
    this.jar.ventilate();
    this.jar.liquid = 0;
    this.jar.pour(9, this.jar.cfg.fuel);
    this.jar.shake();
    this.jar.ignite();
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    const raw = now - this.last;
    this.last = now;
    this.time += dt;
    this.adapt(raw);
    if (this.demo) this.runDemo(dt);

    // анимации инструментов идут в реальном времени
    for (const t of [...this.tweens]) {
      t.t += dt;
      const k = Math.min(1, t.t / t.dur);
      t.step(k, t.t);
      if (k >= 1) {
        this.tweens.splice(this.tweens.indexOf(t), 1);
        t.done?.();
      }
    }

    const speed = this.view.paused ? 0 : this.demo ? 0.22 : this.view.speed;
    const simDt = this.simulate(dt, speed);
    this.handleEvents();
    this.updateJar(dt, simDt);
    if (this.mode === "pipe") {
      this.pipeModel.update(this.pipe, dt, simDt, this.time, this.view.xray);
      if (this.pipe.running && this.pipe.metal > 900) this.hooks.achieve("glow");
      if (this.pipe.running && this.pipe.runTime > 0.5) this.hooks.achieve("pipe");
    }
    if (this.mode === "turbo") this.updateTurbo(dt, simDt);

    this.workshop.update(this.time);
    this.sparks.update(dt);
    this.smoke.update(dt);
    this.updateLook(dt);
    this.updateCamera(dt);
    this.updateHaze();
    this.post.render(this.time);

    if (now - this.snapAt > 90) {
      this.snapAt = now;
      this.hooks.snapshot(this.snapshot());
    }
  };

  /** Физика и звук идут синхронно: один шаг на один звуковой отсчёт. */
  private simulate(dt: number, speed: number) {
    if (speed <= 0) return 0;
    const sr = this.sound.sampleRate;
    const n = this.sound.frames(dt);
    const h = speed / sr;
    const audible = !this.demo && !this.sound.muted && this.sound.ctx?.state === "running";
    const buf = new Float32Array(audible ? n : 0);
    const traceEvery = 0.0009 * (this.mode === "pipe" ? 0.25 : 1);
    let burn = 0;
    let out = 0;
    const record = (v: number) => {
      this.trace[this.traceHead] = v;
      this.traceHead = (this.traceHead + 1) % this.trace.length;
    };
    for (let i = 0; i < n; i++) {
      if (this.mode === "jar") {
        const s = this.jar;
        s.step(h);
        if (audible) buf[i] = this.voices.jar.sample(s, speed, sr);
        if (s.burnRate > burn) burn = s.burnRate;
        if (s.velocity > out) out = s.velocity;
        this.traceAcc += h;
        if (this.traceAcc >= traceEvery) {
          this.traceAcc = 0;
          record((s.P - 101325) / 1000);
        }
      } else if (this.mode === "pipe") {
        const s = this.pipe;
        s.step(h);
        if (audible) buf[i] = this.voices.pipe.sample(s, speed, sr);
        this.traceAcc += h;
        if (this.traceAcc >= traceEvery) {
          this.traceAcc = 0;
          record((s.P - 101325) / 1000);
        }
      } else {
        const s = this.turbo;
        if (i % 24 === 0) s.step(h * Math.min(24, n - i));
        if (audible) buf[i] = this.voices.turbo.sample(s, speed, sr);
      }
    }
    if (this.mode === "turbo") {
      this.traceAcc += n * h;
      if (this.traceAcc >= 0.05) {
        this.traceAcc = 0;
        record(this.turbo.thrust);
      }
    }
    if (audible) this.sound.push(buf);
    const simDt = n * h;
    const decay = Math.exp(-simDt * 110);
    this.visBurn = Math.max(Math.min(1, burn / 0.035), this.visBurn * decay);
    this.visOut = Math.max(out, this.visOut * decay);
    return simDt;
  }

  private handleEvents() {
    const jar = this.jar;
    for (const e of jar.events.splice(0)) {
      if (this.demo) {
        if (e.type === "lidpop") this.resetJar();
        continue;
      }
      if (e.type === "ignite") {
        if (e.strength > 1.5) {
          this.sound.whoosh();
          this.soot += 0.04;
          if (!this.wasRunning) this.hooks.message("Вспышка! Фронт пламени уходит вглубь банки…", "good");
          this.hooks.achieve("first");
        }
      } else if (e.type === "flare") {
        this.sound.whoosh();
        this.hooks.message(
          jar.holeRatio > 0.31
            ? "Отверстие слишком большое: газ выходит свободно и горит ровным факелом, без пульсаций."
            : "Паров больше, чем воздуха: они горят снаружи факелом. Пульсаций не будет, пока смесь не обеднеет.",
          "warn",
        );
        this.hooks.achieve("first");
      } else if (e.type === "nothing") {
        this.hooks.message(
          e.reason === "cold"
            ? "Не загорелось: холодно, пары ниже предела воспламенения."
            : e.reason === "fuel"
              ? "Не загорелось: в банке нет топлива."
              : "Не загорелось: паров слишком мало. Взболтайте банку.",
          "warn",
        );
      } else if (e.type === "out") {
        this.hooks.message(REASONS[e.reason], e.reason === "fuel" || e.reason === "covered" ? "info" : "warn");
      } else if (e.type === "lidpop") {
        this.jarModel.popLid();
        this.sound.pop();
        this.hooks.message("БАХ! Отверстие не успело выпустить газ, и крышку сорвало. Увеличьте отверстие.", "bad");
        this.hooks.achieve("boom");
      } else if (e.type === "crack") {
        this.sound.crack();
        this.hooks.message("Треснуло! Внутри стекло горячее, снаружи холоднее: тепловое напряжение.", "bad");
        this.hooks.achieve("boom");
      } else if (e.type === "shatter") {
        const spill = jar.liquidMl > 0.3;
        this.jarModel.shatter();
        this.jarModel.shadow.visible = false;
        this.sound.shatter();
        this.hooks.achieve("boom");
        if (spill) {
          this.spillT = 16;
          const f = jar.fuel;
          this.spill.colors(f.core, f.tip);
          this.spill.u.uSoot.value = f.soot;
          this.spill.mesh.position.set(this.jarHome().pos.x, BENCH_Y + 0.003, this.jarHome().pos.z);
          this.hooks.message("Банка лопнула, топливо разлилось и горит! Хватайте огнетушитель.", "bad");
        } else this.hooks.message("Банка лопнула от теплового удара. Возьмите новую.", "bad");
      }
    }
    for (const e of this.pipe.events.splice(0)) {
      if (e === "start") this.hooks.message("Труба запела! Отключите продувку и искру: она держит себя сама.", "good");
      else if (e === "out")
        this.hooks.message(
          this.pipe.reason === "rich" ? "Захлебнулась: слишком много газа." : this.pipe.reason === "gas" ? "Газ закрыт, двигатель заглох." : "Заглохла: газа мало для устойчивой пульсации.",
          "warn",
        );
    }
    for (const e of this.turbo.events.splice(0)) {
      if (e === "light") {
        this.sound.whoosh();
        this.turboStarted = true;
        if (this.turboManual) this.hooks.achieve("manual");
        this.hooks.message("Есть розжиг. Пламя в кольцевой камере.", "good");
      } else if (e === "hotstart") {
        this.sound.bang();
        this.hooks.message("Горячий запуск! Без стартера воздух не идёт, и камера перегревается.", "bad");
      } else if (e === "flameout") {
        if (this.turbo.stage !== "cool" && this.turbo.stage !== "off") this.hooks.message("Срыв пламени в камере сгорания.", "warn");
      } else if (e === "surge") {
        this.sound.bang();
        this.hooks.message("ПОМПАЖ! Слишком резко дали газ, компрессор сорвал поток. Убавьте РУД.", "bad");
      } else if (e === "destroyed") {
        this.turboModel.destroy();
        this.sound.bang();
        this.sound.shatter();
        this.hooks.message("Турбина разрушилась от перегрева. Лопатки в стене.", "bad");
        this.hooks.achieve("boom");
      }
    }
    const lastFuel = this.turbo.tankMl <= 0 && this.turbo.lit;
    if (lastFuel) this.hooks.message("Бак пуст.", "warn");
  }

  private updateJar(dt: number, simDt: number) {
    const s = this.jar;
    const m = this.jarModel;
    const on = this.mode === "jar";
    if (this.coverT > 0) this.coverT -= dt;

    // журнал и достижения
    if (s.running) {
      if (!this.wasRunning) this.wasRunning = true;
      if (!this.demo && !s.flare && s.pulses >= 8 && this.cheered !== this.runCount) {
        this.cheered = this.runCount;
        this.hooks.message("Пульсирует! Каждый хлопок: вспышка, выхлоп, вдох. Замедлите время и включите рентген.", "good");
      }
      this.runPeak = Math.max(this.runPeak, s.thrust * 101.97);
      if (s.frequency > 0) this.runFreq.push(s.frequency);
      if (this.runFreq.length > 600) this.runFreq.shift();
      if (!this.demo) {
        if (s.pulses > 20) this.hooks.achieve("pulse");
        if (s.runTime > 20 && !s.flare) this.hooks.achieve("long");
        if (s.pulses > 20 && s.cfg.vessel === "j3") this.hooks.achieve("giant");
        if (s.pulses > 20 && s.cfg.vessel === "can") this.hooks.achieve("tin");
        if (s.frequency >= 36 && s.pulses > 20) this.hooks.achieve("freq");
        if (this.rig === "scale" && s.thrust * 101.97 >= 25) this.hooks.achieve("scale");
      }
    } else if (this.wasRunning && on) {
      this.wasRunning = false;
      this.cheered = -1;
      this.recordRun();
    }

    // тележка
    if (on && this.rig === "cart" && !this.busy && !s.broken) {
      const mass = 0.17 + s.vessel.mass + s.liquid;
      const F = s.thrust;
      const fr = 0.011 * mass * 9.81 + 0.02 * Math.abs(this.cartV);
      if (Math.abs(this.cartV) > 0.002 || F > fr * 1.15) {
        const a = (F - Math.sign(this.cartV || 1) * fr) / mass;
        const v = this.cartV + a * simDt;
        this.cartV = v < 0 && this.cartV >= 0 && F <= fr ? 0 : v;
      } else this.cartV = 0;
      const nx = this.cartX + this.cartV * simDt;
      if (nx > TRACK.end) {
        if (this.cartV > 0.05) this.sound.clink();
        this.cartX = TRACK.end;
        this.cartV = -this.cartV * 0.18;
      } else this.cartX = Math.max(TRACK.start - 0.02, nx);
      for (const w of this.rigs.wheels) w.rotation.z -= (this.cartV * simDt) / 0.018;
      const moved = this.cartX - TRACK.start;
      this.cartBest = Math.max(this.cartBest, moved);
      if (moved >= 1.5) this.hooks.achieve("cart");
      const before = this.controls.target.x;
      this.placeJar();
      if (Math.abs(this.cartV) > 0.01 && !this.camGoal) {
        const shift = (this.cartX + 0.02 - before) * Math.min(1, dt * 4);
        this.controls.target.x += shift;
        this.camera.position.x += shift;
      }
    } else if (on && !this.busy && this.tweens.length === 0 && !s.broken) {
      const home = this.jarHome();
      m.group.position.copy(home.pos);
      m.group.rotation.set(0, 0, home.rot);
    }
    // дрожь корпуса от пульсаций
    if (on && s.running && !s.flare && !this.busy && this.view.speed === 1 && !this.view.paused) {
      m.group.position.x += (Math.random() - 0.5) * this.visBurn * 0.0012;
    }

    // весы
    if (on && this.rig === "scale" && this.time - this.lcdAt > 0.16) {
      this.lcdAt = this.time;
      const gf = s.thrust * 101.97;
      this.scaleShown += (gf - this.scaleShown) * 0.6;
      const noise = s.running ? (Math.random() - 0.5) * (0.4 + gf * 0.04) : 0;
      const tare = this.time - this.tareAt < 0.8;
      this.rigs.setReading(tare ? "----" : Math.abs(this.scaleShown + noise) < 0.25 ? "0.0" : (this.scaleShown + noise).toFixed(1));
    }

    m.setLiquid(s.liquidMl, s.cfg.fuel, this.rig === "cart" && Math.abs(m.group.rotation.z) > 0.7, this.slosh, this.time);
    this.soot = Math.min(0.9, this.soot + (s.running ? simDt * (0.012 + s.fuel.soot * 0.05) : 0));
    m.setLook(s.wet, s.cracked, this.soot);
    m.update(dt, (v) => v > 0.6 && this.sound.clink());

    // пламя банки
    const f = s.fuel;
    const flare = s.running && s.flare;
    const burn = s.running && !s.flare ? this.visBurn : 0;
    const bright = (0.5 + this.darkK * 0.5) * (f.id === "methanol" ? 0.85 : 1);
    this.scroll += simDt * 26 + dt * 0.25;
    this.chamber.colors(f.core, f.tip);
    this.plume.colors(f.core, f.tip, [f.core[0] * 1.6, f.core[1] * 1.6, f.core[2]]);
    const glow = s.running && !s.flare ? Math.max(0, Math.min(1, (s.T - 450) / 800)) * 0.55 : 0;
    const C = this.chamber.u;
    C.uBurn.value = burn;
    C.uFront.value = s.front;
    C.uGlow.value = glow;
    C.uSoot.value = f.soot;
    C.uTime.value = this.time;
    C.uBright.value = 50 * bright;
    this.chamber.mesh.visible = on && !s.broken && (burn > 0.02 || glow > 0.02);
    const P = this.plume.u;
    const flick = 0.85 + Math.sin(this.time * 17) * 0.07 + Math.sin(this.time * 41) * 0.08;
    const out = Math.max(0, this.visOut);
    P.uPower.value = flare ? 0.8 * flick : s.running ? Math.min(1.25, out / 45 + burn * 0.45) * Math.min(1, out / 8 + burn) : 0;
    P.uLen.value = flare ? (0.055 + f.soot * 0.05) * flick * (s.lidOn ? 1 : 1.8) : 0.018 + Math.min(0.17, out * 0.0021) + burn * 0.012;
    P.uHole.value = s.lidOn ? s.cfg.hole / 2 : s.vessel.radius * 0.72;
    P.uSoot.value = Math.min(1, f.soot + (flare ? 0.25 : 0));
    P.uScroll.value = flare ? this.time * 4.5 : this.scroll;
    P.uTime.value = this.time;
    P.uBright.value = 90 * bright * (s.lidOn ? 1 : 0.4);
    this.plume.mesh.visible = on && !s.broken && P.uPower.value > 0.015;

    this.jarLight.color.setRGB(f.core[0] + f.soot * 0.8, f.core[1] + f.soot * 0.15, f.core[2]);
    this.jarLight.position.set(0, this.jarModel.lidTop + 0.03, 0.02);
    const spillLight = (0.3 + this.darkK * 0.7) * (on && s.running ? (flare ? 0.022 * flick : 0.004 + burn * 0.045 + Math.min(0.022, out * 0.0003)) : 0);
    this.jarLight.intensity = spillLight;

    // тлеющий пар над горячей банкой после остановки
    if (on && !s.running && s.Tin > 345 && !s.broken && Math.random() < dt * 4) {
      const p = m.nozzle.getWorldPosition(new THREE.Vector3());
      this.smoke.emit({ p, v: new THREE.Vector3((Math.random() - 0.5) * 0.02, 0.05, (Math.random() - 0.5) * 0.02), max: 2, s0: 0.008, s1: 0.04, color: new THREE.Color(0.7, 0.72, 0.75), a: 0.1 });
    }
    // копоть
    if (on && s.running && f.soot > 0.5 && Math.random() < dt * 22 * f.soot) {
      const p = m.nozzle.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.07, 0));
      this.smoke.emit({ p, v: new THREE.Vector3((Math.random() - 0.5) * 0.04, 0.12 + Math.random() * 0.06, (Math.random() - 0.5) * 0.04), max: 2.4, s0: 0.014, s1: 0.09, color: new THREE.Color(0.04, 0.035, 0.03), a: 0.34, drag: 0.4 });
    }

    // горящая лужа
    if (this.spillT > 0) {
      this.spillT -= dt;
      this.spill.mesh.visible = true;
      const u = this.spill.u;
      u.uPower.value = Math.min(1, this.spillT / 3) * flick;
      u.uLen.value = 0.11 * Math.min(1, this.spillT / 2);
      u.uScroll.value = this.time * 3.5;
      u.uTime.value = this.time;
      this.jarLight.intensity = 0.06 * flick;
    } else this.spill.mesh.visible = false;

    const show = on && this.view.xray && !this.view.thermal && !s.broken;
    this.gas.points.visible = show;
    if (show) this.gas.update(simDt, s, s.vessel.radius, m.rimY, m.lidTop);
  }

  private updateTurbo(dt: number, simDt: number) {
    const t = this.turbo;
    this.turboModel.update(t, dt, simDt, this.time);
    if (t.thrust >= 95) this.hooks.achieve("thrust");
    if (t.abOn) this.hooks.achieve("ab");
    if (this.turboManual && this.turboStarted && t.n > 0.28) this.hooks.achieve("manual");
  }

  private updateLook(dt: number) {
    const target = this.view.dark ? 1 : 0;
    this.darkK += (target - this.darkK) * Math.min(1, dt * 4);
    this.workshop.setDark(this.darkK);
    this.scene.environmentIntensity = 0.6 - this.darkK * 0.52;
    const thermal = this.view.thermal;
    if (thermal) {
      const hottest =
        this.mode === "jar" ? this.jar.Tout + (this.jar.running ? 150 : 0) : this.mode === "pipe" ? this.pipe.metal : this.turbo.metal;
      this.thermal.range(273.15 + this.ambient, hottest);
      this.thermal.apply(this.scene, 273.15 + this.ambient);
      (this.scene.background as THREE.Color).setScalar(0.008);
    } else if (this.thermal.active) {
      this.thermal.restore();
      (this.scene.background as THREE.Color).set(0x07070a);
      this.layoutJar();
    }
    this.renderer.toneMapping = thermal ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
    this.post.setLook(thermal, this.quality !== "low", 0.22 + this.darkK * 0.36);
    const vols = [this.chamber, this.plume, this.lighterFlame, this.spill, ...this.pipeModel.volumes, ...this.turboModel.volumes];
    for (const v of vols) v.u.uThermal.value = thermal ? 1 : 0;

    // рентген: срезаем ближнюю к камере половину
    const cut = this.view.xray && !thermal;
    const mats = this.mode === "pipe" ? this.pipeModel.cuttable : this.mode === "jar" ? this.jarModel.cuttable : [];
    if (cut) {
      const c = this.mode === "jar" ? this.jarModel.group.position : this.pipeModel.group.position;
      const n = this.camera.position.clone().sub(c);
      n.y = 0;
      n.normalize().negate();
      const offset = this.mode === "jar" ? this.jar.vessel.radius * 0.22 : 0.012;
      this.cutPlane.set(n, -n.dot(c) + offset);
    }
    for (const list of [this.jarModel.cuttable, this.pipeModel.cuttable]) {
      for (const m of list) m.clippingPlanes = cut && list === mats ? this.cutList : null;
    }
  }
  private cutPlane = new THREE.Plane();
  private cutList = [this.cutPlane];

  private updateCamera(dt: number) {
    if (this.demo) {
      const a = Math.sin(this.time * 0.11) * 0.55;
      const c = new THREE.Vector3(0, BENCH_Y + 0.085, 0.055);
      this.controls.target.lerp(c, Math.min(1, dt * 2));
      const d = 0.56;
      this.camera.position.lerp(new THREE.Vector3(c.x + Math.sin(a) * d, c.y + 0.13, c.z + Math.cos(a) * d), Math.min(1, dt * 1.5));
    } else if (this.camGoal) {
      const k = 1 - Math.exp(-dt * 5);
      this.camera.position.lerp(this.camGoal.pos, k);
      this.controls.target.lerp(this.camGoal.target, k);
      if (this.camera.position.distanceTo(this.camGoal.pos) < 0.004) this.camGoal = null;
    }
    this.controls.update();
  }

  private updateHaze() {
    const h = this.post.haze;
    const u = h.uniforms;
    const S = u.uS.value as number[];
    const Rr = u.uR.value as number[];
    S[0] = S[1] = 0;
    const set = (i: number, from: THREE.Vector3, to: THREE.Vector3, radius: number, strength: number) => {
      const a = from.clone().project(this.camera);
      const b = to.clone().project(this.camera);
      (u.uA.value as THREE.Vector2[])[i].set(a.x * 0.5 + 0.5, a.y * 0.5 + 0.5);
      (u.uB.value as THREE.Vector2[])[i].set(b.x * 0.5 + 0.5, b.y * 0.5 + 0.5);
      const dist = this.camera.position.distanceTo(from);
      Rr[i] = radius / (2 * dist * Math.tan((this.camera.fov * Math.PI) / 360));
      S[i] = strength;
    };
    if (this.mode === "jar" && !this.jar.broken) {
      const hot = this.jar.running ? 1 : Math.max(0, (this.jar.Tin - 320) / 120);
      if (hot > 0.02) {
        const n = this.jarModel.nozzle.getWorldPosition(new THREE.Vector3());
        set(0, n, n.clone().add(new THREE.Vector3(this.rig === "cart" ? -0.12 : 0, this.rig === "cart" ? 0.06 : 0.19, 0)), 0.04, Math.min(1, hot));
      }
    } else if (this.mode === "pipe") {
      const g = this.pipeModel.group.position;
      const k = this.pipe.running ? 1 : Math.max(0, (this.pipe.metal - 400) / 500);
      set(0, g.clone().add(new THREE.Vector3(-0.5, 0.4, 0)), g.clone().add(new THREE.Vector3(-0.95, 0.46, 0)), 0.08, k);
      set(1, g.clone().add(new THREE.Vector3(0.1, 0.24, 0)), g.clone().add(new THREE.Vector3(0.1, 0.62, 0)), 0.14, k * 0.7);
    } else if (this.mode === "turbo" && this.turbo.n > 0.1) {
      const g = this.turboModel.group.position;
      const from = g.clone().add(new THREE.Vector3(-0.14, 0.19, 0));
      set(0, from, from.clone().add(new THREE.Vector3(-0.3 - this.turbo.n * 0.4, 0, 0)), 0.07, Math.min(1, this.turbo.n + (this.turbo.lit ? 0.3 : 0)));
    }
    h.enabled = !this.view.thermal && this.quality !== "low" && (S[0] > 0 || S[1] > 0);
  }

  /** Подстраивает разрешение и качество под производительность устройства. */
  private adapt(raw: number) {
    if (raw > 2000 || document.hidden) return; // пауза вкладки, а не медленный кадр
    this.frameMs += (Math.min(raw, 200) - this.frameMs) * 0.06;
    const sec = Math.min(raw / 1000, 0.25);
    this.slowFor = this.frameMs > 27 ? Math.max(0, this.slowFor) + sec : this.frameMs < 18 ? Math.min(0, this.slowFor) - sec : 0;
    const max = Math.min(window.devicePixelRatio || 1, this.quality === "high" ? 1.6 : this.quality === "medium" ? 1.3 : 1);
    if (this.slowFor > 2.5) {
      this.slowFor = 0;
      if (this.ratio > 0.7) {
        this.ratio = Math.max(0.7, this.ratio - 0.2);
        this.resize();
      } else if (this.frameMs > 40 && this.quality !== "low") {
        this.setQuality(this.quality === "high" ? "medium" : "low");
        this.hooks.quality(this.quality);
        this.hooks.message("Графика упрощена, чтобы игра шла плавно. Вернуть можно в помощи.", "info");
        this.frameMs = 20;
      }
    } else if (this.slowFor < -6 && this.ratio < max) {
      this.ratio = Math.min(max, this.ratio + 0.15);
      this.slowFor = 0;
      this.resize();
    }
  }

  snapshot(): Snapshot {
    const j = this.jar;
    const p = this.pipe;
    const t = this.turbo;
    return {
      mode: this.mode,
      rig: this.rig,
      busy: this.busy,
      spill: this.spillT > 0,
      ambient: this.ambient,
      cfg: { ...j.cfg },
      jar: {
        running: j.running,
        flare: j.flare,
        phase: j.phase,
        freq: j.frequency,
        thrust: j.thrust * 101.97,
        peak: j.running ? j.peakP / 1000 : 0,
        wall: j.Tout - 273.15,
        inner: j.Tin - 273.15,
        gas: j.T - 273.15,
        ml: j.liquidMl,
        maxMl: j.maxMl,
        mixture: j.running && !j.flare ? j.lastMix : j.mixture,
        oxygen: (j.nAir / j.n) * 0.21,
        time: j.runTime,
        cracked: j.cracked,
        broken: j.broken,
        lidOn: j.lidOn,
      },
      pipe: {
        running: p.running,
        freq: p.frequency,
        thrust: p.thrust,
        power: p.running ? p.heat / 1000 : 0,
        metal: p.metal - 273.15,
        fuel: p.fuelFlow,
        gas: p.gas,
        blower: p.blower,
        spark: p.spark,
        time: p.running ? p.runTime : 0,
        peak: p.running ? p.peakP / 1000 : 0,
      },
      turbo: {
        stage: t.stage,
        rpm: t.rpm,
        egt: t.egt - 273.15,
        thrust: Math.max(0, t.thrust),
        fuel: ((t.fuelFlow + (t.abOn ? 0.0075 : 0)) / 800) * 1e6 * 60,
        tank: t.tankMl,
        pressure: t.pressure,
        throttle: t.throttle,
        ecu: t.ecu,
        starter: t.starter,
        glow: t.glow,
        valve: t.valve,
        ab: t.afterburner,
        abOn: t.abOn,
        lit: t.lit,
        surge: t.surge > 0,
        damage: t.damage,
        destroyed: t.destroyed,
      },
      cart: { pos: this.cartX - TRACK.start, speed: this.cartV, best: this.cartBest },
    };
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    void this.sound.ctx?.close();
  }
}

export interface Snapshot {
  mode: Mode;
  rig: Rig;
  busy: boolean;
  spill: boolean;
  ambient: number;
  cfg: JarConfig;
  jar: {
    running: boolean; flare: boolean; phase: string; freq: number; thrust: number; peak: number; wall: number; inner: number; gas: number;
    ml: number; maxMl: number; mixture: number; oxygen: number; time: number; cracked: boolean; broken: boolean; lidOn: boolean;
  };
  pipe: {
    running: boolean; freq: number; thrust: number; power: number; metal: number; fuel: number; gas: number; blower: boolean; spark: boolean; time: number; peak: number;
  };
  turbo: {
    stage: string; rpm: number; egt: number; thrust: number; fuel: number; tank: number; pressure: number; throttle: number; ecu: boolean;
    starter: boolean; glow: boolean; valve: boolean; ab: boolean; abOn: boolean; lit: boolean; surge: boolean; damage: number; destroyed: boolean;
  };
  cart: { pos: number; speed: number; best: number };
}
