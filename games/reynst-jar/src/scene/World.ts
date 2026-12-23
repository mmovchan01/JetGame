import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Bench } from "../sim/bench";
import { FILL_TIME, PIEZO_TIME } from "../sim/bench";
import type { FuelId } from "../sim/specs";
import type { EngineAudio } from "../audio/EngineAudio";
import { Flames } from "./flames";
import { Debris, Particles } from "./fx";
import { makeHeatUniforms, type HeatUniforms } from "./heatMaterial";
import { Post } from "./post";
import { BASE_Y, makeTools, Props, type Pick } from "./props";
import { noise3D, scratchTexture, sodaLabel, softDot } from "./textures";
import { Vessel } from "./Vessel";

export type PresetId = "overview" | "nozzle" | "top" | "chamber";

/** студийное окружение для отражений: строится из светящихся панелей, без HDRI */
function studioEnv(r: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  const panel = (c: number, k: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.MeshBasicMaterial({ color: 0x1b2320, side: THREE.BackSide })));
  panel(0xfff0d8, 7, 7, 2, 1, 9, 2);
  panel(0xffe2b8, 5, 1.2, 6, 9, 3, 3);
  panel(0xbfd8ea, 3.6, 3.4, 6, -10, 4, 2);
  panel(0xffffff, 2.2, 0.6, 7, -3, 3, 10);
  panel(0x4d6b62, 0.8, 18, 6, 0, -1, -12);
  panel(0x6b4a2c, 0.45, 20, 20, 0, -7, 0);
  const pm = new THREE.PMREMGenerator(r);
  const t = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  s.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  });
  return t;
}

export class World {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(34, 1, 0.05, 60);
  controls: OrbitControls;
  fps = 60;
  preset: PresetId = "overview";
  onPreset: (() => void) | null = null;

  private noise = noise3D();
  private heat: HeatUniforms;
  private flames: Flames;
  private vessel: Vessel;
  private props: Props;
  private tools = makeTools();
  private particles = new Particles();
  private debris = new Debris();
  private post: Post;
  private key: THREE.SpotLight;
  private fill: THREE.DirectionalLight;
  private lampIn = new THREE.PointLight(0x5a86ff, 0, 7, 1.8);
  private lampOut = new THREE.PointLight(0xff8a3a, 0, 10, 1.8);
  private strobeLight = new THREE.SpotLight(0xd8e6ff, 0, 9, 0.5, 0.7, 1.4);
  private raf = 0;
  private last = 0;
  private pr = 1;
  private times: number[] = [];
  private cool = 0;
  private visTime = 0;
  private lastTicks = 0;
  private realTime = 0;
  private slowmo = 0;
  private dim = 1;
  private lcd = 0;
  private picks: Pick[];
  private hover: Pick | null = null;
  private ray = new THREE.Raycaster();
  private ptr = new THREE.Vector2(9, 9);
  private down = { x: 0, y: 0, t: 0 };
  private tween: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; k: number } | null = null;
  private tip: HTMLDivElement;
  private tags: HTMLDivElement[] = [];
  private ro: ResizeObserver;
  private off: () => void;
  private lockQuality: boolean;
  private work = new THREE.Vector3();
  private texs: THREE.Texture[] = [];

  constructor(private el: HTMLElement, private bench: Bench, private audio: EngineAudio) {
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer = r;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.12;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.transmissionResolutionScale = 1;
    r.domElement.style.cssText = "cursor:grab;display:block;width:100%;height:100%;touch-action:none;outline:none";
    r.domElement.setAttribute("aria-label", "Испытательный стенд: перетаскивайте, чтобы повернуть камеру");
    el.appendChild(r.domElement);
    this.lockQuality = new URLSearchParams(location.search).has("hq");

    const env = studioEnv(r);
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.62;
    this.scene.background = new THREE.Color(0x0c100e);
    this.scene.fog = new THREE.Fog(0x0c100e, 9, 22);

    this.key = new THREE.SpotLight(0xffe3bb, 190, 16, 0.62, 0.75, 1.9);
    this.key.position.set(2.6, 6.4, 3.4);
    this.key.target.position.set(0, 0.6, -0.4);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.03;
    this.key.shadow.radius = 4;
    this.key.shadow.camera.near = 2;
    this.key.shadow.camera.far = 14;
    this.fill = new THREE.DirectionalLight(0xa9c6dd, 0.9);
    this.fill.position.set(-5, 3.5, 3);
    this.strobeLight.position.set(-1.6, 1.62, -0.45);
    this.strobeLight.target.position.set(0, 1.2, 0);
    this.scene.add(this.key, this.key.target, this.fill, this.lampIn, this.lampOut, this.strobeLight, this.strobeLight.target);

    const dot = softDot();
    this.texs = [scratchTexture(3, 26, 340), scratchTexture(12, 120, 420), scratchTexture(21, 118, 520, 0.92), sodaLabel(), dot, env];
    this.heat = makeHeatUniforms(this.noise, this.texs[3]);
    this.flames = new Flames(this.noise);
    this.vessel = new Vessel(this.heat, this.flames, { scratchGlass: this.texs[0], scratchMetal: this.texs[1], brushed: this.texs[2] });
    this.props = new Props(dot);
    this.vessel.group.position.y = BASE_Y;
    this.scene.add(this.props.group, this.vessel.group, this.particles.points, this.debris.shards);
    this.scene.add(this.tools.piezo.group, this.tools.torch.group, this.tools.syringe.group);
    this.picks = [
      ...this.props.picks,
      { obj: this.tools.piezo.group, label: "Чиркнуть пьезозажигалкой", action: "piezo" },
      { obj: this.tools.torch.group, label: "Горелка: включить или убрать", action: "torch" },
      { obj: this.tools.syringe.group, label: "Залить дозу топлива", action: "fill" },
      { obj: this.vessel.group, label: "Взболтать банку", action: "shake" },
    ];

    this.post = new Post(r, this.scene, this.camera, this.noise);

    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.7;
    this.controls.maxDistance = 9;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.enablePan = true;
    this.controls.zoomSpeed = 0.7;
    this.controls.addEventListener("start", () => (this.tween = null));

    this.tip = document.createElement("div");
    this.tip.className = "scene-tip";
    el.appendChild(this.tip);
    for (let i = 0; i < 4; i++) {
      const t = document.createElement("div");
      t.className = "scene-tag";
      el.appendChild(t);
      this.tags.push(t);
    }

    this.rebuild();
    this.off = bench.onEvent((e) => {
      const n = this.nozzle();
      if (e.type === "config" || e.type === "reset") {
        if (e.type === "reset") {
          this.debris.reset();
          this.particles.clear();
        }
        this.rebuild();
        if (e.type === "reset") this.vessel.reset();
        audio.setBody(bench.cfg.container, bench.cfg.volume);
      } else if (e.type === "spark") {
        audio.spark();
        for (let i = 0; i < 12; i++) this.particles.emit("spark", n.x + 0.03, n.y + 0.03, n.z, (Math.random() - 0.5) * 9, Math.random() * 6, (Math.random() - 0.5) * 9, 0.022, 0.12 + Math.random() * 0.16);
      } else if (e.type === "bang") {
        this.flames.bang(1.2);
        audio.setBody(bench.cfg.container, bench.cfg.volume);
      } else if (e.type === "fill") {
        if (bench.cfg.fuel !== "butane") audio.fill();
        else audio.purge();
      } else if (e.type === "shake") audio.shake();
      else if (e.type === "purge") {
        audio.purge();
        for (let i = 0; i < 26; i++) this.particles.emit("vapor", n.x, n.y + 0.02, n.z, (Math.random() - 0.5) * 2.5, 4 + Math.random() * 7, (Math.random() - 0.5) * 2.5, 0.16, 0.5 + Math.random() * 0.5);
      } else if (e.type === "fail") {
        const f = e.failure;
        audio.fail(f.kind);
        this.vessel.fail(f.kind);
        this.debris.explode(f, this.vessel, BASE_Y);
        this.slowmo = f.kind === "melt" ? 0 : 1.1;
        const pw = 0.5 + Math.min(1, f.energy / 200);
        const c = BASE_Y + (f.kind === "lid" ? this.vessel.lidTop : this.vessel.H * 0.55);
        const n1 = f.kind === "melt" ? 20 : 70;
        for (let i = 0; i < n1; i++) {
          const a = Math.random() * 6.28, sp = (f.kind === "lid" ? 3 : 9) * pw * Math.random();
          this.particles.emit("fire", Math.sin(a) * 0.15, c + (Math.random() - 0.5) * 0.4, Math.cos(a) * 0.15, Math.sin(a) * sp, (f.kind === "lid" ? 9 : 2) * Math.random() * pw + 1, Math.cos(a) * sp, 0.45 + Math.random() * 0.4, 0.25 + Math.random() * 0.45);
        }
        for (let i = 0; i < 40; i++) this.particles.emit("spark", 0, c, 0, (Math.random() - 0.5) * 36, Math.random() * 26, (Math.random() - 0.5) * 36, 0.025, 0.4 + Math.random() * 0.6);
        for (let i = 0; i < 30; i++) this.particles.emit("smoke", (Math.random() - 0.5) * 0.5, c, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 4, 1.5 + Math.random() * 3, (Math.random() - 0.5) * 4, 0.6 + Math.random() * 0.5, 1.6 + Math.random() * 1.6);
        this.lampOut.intensity = 16;
      }
    });

    const d = r.domElement;
    d.addEventListener("pointermove", this.onMove);
    d.addEventListener("pointerdown", this.onDown);
    d.addEventListener("pointerup", this.onUp);
    d.addEventListener("pointerleave", this.onLeave);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.pr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.resize();
    this.setPreset("overview", true);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  private nozzle() {
    return this.work.set(0, BASE_Y + this.vessel.nozzleTop, 0);
  }

  private rebuild() {
    this.vessel.build(this.bench.cfg);
    this.props.layout(this.vessel.R, this.vessel.H, this.vessel.lidTop, this.vessel.holeR);
    this.heat.uCut.value = this.bench.cutaway && this.bench.cfg.container !== "glass" ? 1 : 0;
  }

  setPreset(id: PresetId, instant = false) {
    this.preset = id;
    const asp = this.camera.aspect;
    const n = BASE_Y + this.vessel.nozzleTop;
    const far = Math.max(1, 1.05 / Math.min(asp, 1.05));
    let p: THREE.Vector3, t: THREE.Vector3;
    if (id === "overview") {
      t = new THREE.Vector3(0, 1.12, 0);
      p = new THREE.Vector3(2.35, 1.35, 4.9).multiplyScalar(far * 1.08).add(t);
    } else if (id === "nozzle") {
      t = new THREE.Vector3(0, n + 0.24, 0);
      p = new THREE.Vector3(0.75, 0.42, 1.55).multiplyScalar(far).add(t);
    } else if (id === "top") {
      t = new THREE.Vector3(0, n, 0);
      p = new THREE.Vector3(0, 2.5 * far, 0.35).add(t);
    } else {
      t = new THREE.Vector3(0, BASE_Y + this.vessel.H * 0.54, 0);
      p = new THREE.Vector3(1.15, 0.32, 1.75).multiplyScalar(far * Math.max(0.9, this.vessel.H / 1.1)).add(t);
    }
    if (instant) {
      this.tween = null;
      this.camera.position.copy(p);
      this.controls.target.copy(t);
      this.controls.update();
    } else this.tween = { p0: this.camera.position.clone(), p1: p, t0: this.controls.target.clone(), t1: t, k: 0 };
    this.onPreset?.();
  }

  private resize() {
    const w = Math.max(2, this.el.clientWidth), h = Math.max(2, this.el.clientHeight);
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(w, h, false);
    this.post.size(w, h, this.pr);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.particles.points.material.uniforms.uK.value = (h * this.pr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  private onMove = (e: PointerEvent) => {
    const b = this.renderer.domElement.getBoundingClientRect();
    this.ptr.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    this.tip.style.transform = `translate(${e.clientX - b.left + 14}px, ${e.clientY - b.top + 14}px)`;
    if (e.pointerType === "mouse" && e.buttons === 0) this.pick();
  };
  private onDown = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY, t: performance.now() };
    void this.audio.unlock();
  };
  private onUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 6 || performance.now() - this.down.t > 500) return;
    this.onMove(e);
    this.pick();
    const h = this.hover;
    if (e.pointerType !== "mouse") this.setHover(null);
    if (h) this.act(h.action);
  };
  private onLeave = () => this.setHover(null);

  private act(a: string) {
    const b = this.bench;
    const [cmd, arg] = a.split(":");
    if (cmd === "fill") {
      if (arg && b.cfg.fuel !== arg) {
        if (b.engine.flame > 0.2) return b.say("warn", "Сначала задуйте пламя, потом меняйте топливо.");
        b.setConfig({ fuel: arg as FuelId });
      }
      b.use("fill");
    } else if (cmd === "piezo" || cmd === "torch" || cmd === "shake") b.use(cmd);
  }

  private pick() {
    this.ray.setFromCamera(this.ptr, this.camera);
    let best: Pick | null = null;
    let d = Infinity;
    for (const p of this.picks) {
      const h = this.ray.intersectObject(p.obj, true).find((x) => x.object !== this.flames.plume && x.object !== this.flames.chamber);
      if (h && h.distance < d) {
        d = h.distance;
        best = p;
      }
    }
    if (best?.action === "shake" && (this.bench.engine.flame > 0.2 || this.bench.failed)) best = null;
    this.setHover(best);
  }
  private setHover(p: Pick | null) {
    if (p === this.hover) return;
    this.hover = p;
    this.renderer.domElement.style.cursor = p ? "pointer" : "grab";
    this.tip.textContent = p?.label ?? "";
    this.tip.style.opacity = p ? "1" : "0";
  }

  private adapt(ms: number) {
    this.times.push(ms);
    if (this.times.length < 45) return;
    const s = [...this.times].sort((a, b) => a - b);
    const med = s[s.length >> 1];
    this.fps = 1000 / med;
    this.times = [];
    if (this.lockQuality) return;
    const max = Math.min(window.devicePixelRatio || 1, 1.75);
    let n = this.pr;
    if (med > 21) n = Math.max(0.5, this.pr * (med > 34 ? 0.72 : 0.86));
    else if (med < 17.4 && ++this.cool > 5) {
      n = Math.min(max, this.pr * 1.1);
      this.cool = 0;
    }
    if (med > 21) this.cool = -8;
    if (Math.abs(n - this.pr) > 0.01) {
      this.pr = n;
      this.resize();
    }
  }

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const ms = now - this.last;
    this.last = now;
    if (ms < 400) this.adapt(ms);
    this.frame(Math.min(0.05, Math.max(0.001, ms / 1000)));
  };

  /** один кадр: физика -> звук -> визуальное состояние -> рендер */
  frame(dt: number) {
    const b = this.bench;
    const e = b.engine;
    this.realTime += dt;
    b.tick(dt);
    this.audio.push(e.audio, e.audioLen);
      // под стробоскопом «застывает» и турбулентность: время картинки идёт только по вспышкам
      if (b.strobeOn) {
        const slip = e.freq > 0 ? Math.abs(b.strobeHz - e.freq * Math.max(1, Math.round(b.strobeHz / e.freq))) / Math.max(1, e.freq) : 0.02;
        if (e.strobeTicks !== this.lastTicks) this.visTime += dt * Math.min(1, slip * 3 + 0.012);
        this.lastTicks = e.strobeTicks;
      } else this.visTime += dt;
    const fxDt = dt * (this.slowmo > 0 ? 0.3 : 1);
    this.slowmo = Math.max(0, this.slowmo - dt);

    if (this.tween) {
      const w = this.tween;
      w.k = Math.min(1, w.k + dt / 0.9);
      const k = 1 - Math.pow(1 - w.k, 3);
      this.camera.position.lerpVectors(w.p0, w.p1, k);
      this.controls.target.lerpVectors(w.t0, w.t1, k);
      if (w.k >= 1) this.tween = null;
    }
    this.controls.update();

    // платформа проседает под тягой и вибрирует вместе с банкой
    const load = Math.max(-0.02, Math.min(0.02, e.cell * 0.008));
    const vib = e.running ? (Math.random() - 0.5) * Math.min(0.006, e.ampl * 2e-6) : 0;
    this.props.platform.position.y = -load + vib;
    const g = this.vessel.group;
    g.position.set(0, BASE_Y - load + vib, 0);
    g.rotation.set(0, 0, 0);
    if (b.shakeT > 0) {
      const k = Math.min(1, b.shakeT * 4);
      const t = this.realTime * 34;
      g.position.y += (0.12 + Math.abs(Math.sin(t)) * 0.16) * k;
      g.rotation.set(Math.sin(t * 0.8) * 0.1 * k, 0, Math.sin(t * 0.93) * 0.13 * k);
    }

    this.vessel.update(e, fxDt);
    this.debris.update(fxDt, this.vessel, BASE_Y);
    this.flames.update(e, this.visTime, dt, this.camera.position);
    this.updateTools(dt);
    this.emitParticles(e, dt);
    this.particles.update(fxDt);
    this.updateLights(dt);
    this.props.attached(!e.failed && b.shakeT <= 0, !e.failed || e.failed.kind === "lid", b.cfg.fuel === "butane" && !e.failed, (b.boost > 0 || e.boost > 1e-5) && !e.failed);
    this.props.aim(this.vessel.R, this.vessel.H, b.pyro);
    this.props.laser.visible = this.props.dot.visible = !e.failed;
    this.props.valve.rotation.y = -b.gas * 9 - (e.autoMix ? e.gasFlow * 9000 : 0);
    this.lcd -= dt;
    if (this.lcd <= 0) {
      this.lcd = 0.12;
      const gr = e.cell / 9.81e-3;
      this.props.drawScreen(e.failed ? "ERR" : (e.running ? e.thrust / 9.81e-3 : gr).toFixed(Math.abs(gr) > 100 ? 0 : 1), `${e.freq.toFixed(0)} Гц`, `${(e.maxWall() - 273).toFixed(0)} °C`, !!e.failed);
    }
    this.updateHaze(e.T, e.failed ? 0 : this.vessel.nozzleTop);
    this.updateTags();
    this.post.composer.render(dt);
  }

  private updateTools(dt: number) {
    const b = this.bench;
    const t = this.tools;
    const n = this.nozzle().clone();
    const step = (tool: { k: number }, on: boolean, s = 3.4) => (tool.k = Math.max(0, Math.min(1, tool.k + (on ? dt : -dt) * s)));
    step(t.piezo, b.piezoT > 0.15 && b.piezoT <= PIEZO_TIME, 3.6);
    t.piezo.pose(t.piezo.k, n.clone().add(new THREE.Vector3(0.04, 0.035, 0.03)));
    step(t.torch, b.engine.torch, 2.6);
    t.torch.pose(t.torch.k, n.clone().add(new THREE.Vector3(0.24, 0.12, -0.12)));
    const f = t.torchFlame.material.uniforms;
    f.uT.value = this.realTime;
    f.uK.value = b.engine.torch ? Math.max(0, t.torch.k * 2 - 1) : 0;
    t.torchFlame.visible = f.uK.value > 0;
    const liquid = b.engine.fuel.liquid;
    step(t.syringe, b.fillT > 0.25 && liquid, 2.6);
    t.syringe.pose(t.syringe.k, n.clone().add(new THREE.Vector3(0, -0.12, 0)));
    const left = b.fillT > 0 ? 1 - Math.max(0, Math.min(1, (FILL_TIME - b.fillT - 0.5) / 0.7)) : liquid ? 1 - t.syringe.k : 0;
    const h = 0.02 + 0.36 * left * Math.min(1, 0.35 + b.dose / 12);
    t.fluid.scale.y = h;
    t.plunger.position.y = 0.28 + h + 0.025;
    const c = b.engine.fuel.color;
    (t.fluid.material as THREE.MeshStandardMaterial).color.setRGB(c[0], c[1], c[2]);
  }

  private emitParticles(e: Bench["engine"], dt: number) {
    if (e.failed) return;
    const n = this.nozzle();
    const sooty = this.flames.sooty;
    if (e.flame > 0.3 && sooty > 0.45 && Math.random() < dt * 34 * sooty)
      this.particles.emit("smoke", n.x, n.y + 1.0 + Math.random() * 0.5, n.z, (Math.random() - 0.5) * 1.5, 3 + Math.random() * 3, (Math.random() - 0.5) * 1.5, 0.28 + sooty * 0.25, 1.1 + Math.random());
    // захлебнувшаяся камера парит несгоревшим топливом
    if (e.flame < 0.05 && e.T > 330 && e.phiStatic > 2 && Math.random() < dt * 22)
      this.particles.emit("vapor", n.x, n.y + 0.03, n.z, (Math.random() - 0.5) * 0.6, 1.6 + Math.random() * 1.6, (Math.random() - 0.5) * 0.6, 0.16, 0.9 + Math.random() * 0.7);
  }

  private updateLights(dt: number) {
    const b = this.bench;
    const e = b.engine;
    const k = 1 - Math.exp(-dt * 26);
    const f = this.flames;
    const seeIn = b.cfg.container === "glass" || b.cutaway;
    this.lampIn.position.set(0, BASE_Y + this.vessel.H * 0.62, 0);
    this.lampIn.color.setRGB(0.28 + f.sooty * 0.9, 0.45 + f.sooty * 0.05, 1.05 - f.sooty * 0.85);
    this.lampIn.intensity += ((seeIn && !e.failed ? f.chamberGlow * (b.cutaway ? 1.4 : 2.6) : 0) - this.lampIn.intensity) * k;
    this.lampOut.position.set(0.05, BASE_Y + this.vessel.nozzleTop + 0.75, 0.15);
    this.lampOut.intensity += ((e.failed ? 0 : f.plumeGlow * 2.3) - this.lampOut.intensity) * (e.failed ? 1 - Math.exp(-dt * 7) : k);
    const target = b.strobeOn ? 0.3 : 1;
    this.dim += (target - this.dim) * (1 - Math.exp(-dt * 5));
    this.key.intensity = 190 * this.dim;
    this.fill.intensity = 0.9 * this.dim;
    this.scene.environmentIntensity = 0.62 * (0.3 + 0.7 * this.dim);
    this.strobeLight.intensity = b.strobeOn ? 2 : 0;
    this.props.strobeFace.emissiveIntensity = b.strobeOn ? 1.6 : 0;
  }

  private updateHaze(T: number, top: number) {
    const u = this.post.haze.uniforms;
    const e = this.bench.engine;
    const a = new THREE.Vector3(0, BASE_Y + top + 0.05, 0);
    const len = 1.5 + Math.min(1.6, e.uPeak / 60);
    const z = new THREE.Vector3(0, BASE_Y + top + len, 0);
    const c = new THREE.Vector3(0, BASE_Y + this.vessel.H * 0.4, 0);
    const da = a.distanceTo(this.camera.position), dz = Math.max(0.6, z.distanceTo(this.camera.position));
    const s = 1 / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    for (const [v, key] of [[a, "uA"], [z, "uB"], [c, "uC"]] as const) {
      v.project(this.camera);
      (u[key].value as THREE.Vector2).set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5);
    }
    (u.uW.value as THREE.Vector2).set(((this.vessel.holeR + 0.09) * s) / da, (0.55 * s) / dz);
    const jet = e.failed ? 0 : Math.min(1.5, e.uPeak / 45 + e.boost * 60) * Math.max(0, Math.min(1, (T - 450) / 900));
    u.uAmt.value += (jet - u.uAmt.value) * 0.08;
    const hot = Math.max(0, Math.min(0.32, (e.maxWall() - 480) / 1100)) * (e.failed?.kind === "shatter" ? 0 : 1);
    u.uBody.value += (hot - u.uBody.value) * 0.05;
    u.uT.value = this.bench.strobeOn ? this.realTime * 0.5 : this.realTime;
  }

  private updateTags() {
    const show = this.preset === "top" && !this.bench.failed && !this.tween;
    const e = this.bench.engine;
    const T = [e.lidT * 1.03, e.lidT * 0.98, e.wallAt(0.76), e.wallAt(0.42)];
    const w = this.el.clientWidth, h = this.el.clientHeight;
    const v = new THREE.Vector3();
    this.tags.forEach((t, i) => {
      t.style.opacity = show ? "1" : "0";
      if (!show) return;
      v.copy(this.props.sensors[i]).project(this.camera);
      const right = i === 0;
      t.style.transform = `translate(${((v.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * h).toFixed(1)}px) translate(${right ? "14px" : "calc(-100% - 14px)"}, -50%)`;
      const s = `Т${i + 1}  ${Math.max(20, T[i] - 273).toFixed(0)} °C`;
      if (t.textContent !== s) t.textContent = s;
    });
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.off();
    this.ro.disconnect();
    this.controls.dispose();
    this.vessel.dispose();
    this.flames.dispose();
    this.props.dispose();
    this.particles.dispose();
    this.debris.dispose();
    this.post.dispose();
    this.noise.dispose();
    this.heat.uHeat.value.dispose();
    this.texs.forEach((t) => t.dispose());
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.tip.remove();
    this.tags.forEach((t) => t.remove());
  }
}
