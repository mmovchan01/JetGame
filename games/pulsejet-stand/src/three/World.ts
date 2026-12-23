import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { FUELS, type EngineConfig } from "../sim/configs";
import { JET_N, type Failure } from "../sim/physics";
import { buildContainer, S, type ContainerModel } from "./container";
import { buildProps, hose, type Props } from "./props";
import { chamberMaterial, fireballMaterial, HazeShader, PLUME_H, PLUME_R, plumeMaterial, type HeatUniforms } from "./shaders";
import { buildEnvironment } from "./textures";

export type ViewPreset = "general" | "nozzle" | "top" | "chamber";

/** Состояние для отрисовки: живое либо «пойманное» стробоскопом. */
export interface VisualState {
  time: number;
  fl: number;
  heat: number;
  T: number;
  inflow: number;
  phi: number;
  npr: number;
  ext: number;
  jetH: Float32Array;
  jetF: Float32Array;
  jetV: Float32Array;
}

export interface SlowState {
  Tw: number[];
  Tmax: number[];
  soot: number;
  damage: number;
  failure: Failure;
  mL: number;
  shaking: boolean;
  torch: boolean;
  gas: number;
  air: number;
  cooling: boolean;
  strobe: boolean;
  flash: boolean;
  vapour: number;
  thrustG: number;
  pyroC: number;
  smoke: number;
}

const BASE_Y = 0.437;
const ease = (t: number) => t * t * (3 - 2 * t);

class Particles {
  pts: THREE.Points;
  private p: { v: THREE.Vector3; life: number; max: number; s: number; grow: number }[] = [];
  private i = 0;
  private pos: THREE.BufferAttribute;
  private dat: THREE.BufferAttribute;
  constructor(
    private n: number,
    private smoke: boolean,
  ) {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(n * 3).fill(-99), 3);
    this.dat = new THREE.BufferAttribute(new Float32Array(n * 2), 2);
    g.setAttribute("position", this.pos);
    g.setAttribute("dat", this.dat);
    for (let i = 0; i < n; i++) this.p.push({ v: new THREE.Vector3(), life: 0, max: 1, s: 1, grow: 0 });
    this.pts = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uPx: { value: 900 } },
        vertexShader: "attribute vec2 dat; varying float a; uniform float uPx; void main(){ a=dat.y; vec4 p=modelViewMatrix*vec4(position,1.); gl_PointSize=min(dat.x*uPx/-p.z,420.); gl_Position=projectionMatrix*p; }",
        fragmentShader: smoke
          ? "varying float a; void main(){ float d=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(vec3(.035,.032,.03),a*pow(max(0.,1.-d),1.6)); }"
          : "varying float a; void main(){ float d=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(vec3(6.,2.3,.6)*a*max(0.,1.-d),1.); }",
        transparent: true,
        depthWrite: false,
        blending: smoke ? THREE.NormalBlending : THREE.AdditiveBlending,
      }),
    );
    this.pts.frustumCulled = false;
    this.pts.renderOrder = smoke ? 4 : 6;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s: number, grow = 0) {
    const k = this.i++ % this.n;
    this.pos.setXYZ(k, x, y, z);
    const p = this.p[k];
    p.v.set(vx, vy, vz);
    p.life = p.max = life;
    p.s = s;
    p.grow = grow;
  }
  update(dt: number) {
    for (let k = 0; k < this.n; k++) {
      const p = this.p[k];
      if (p.life <= 0) {
        this.dat.setXY(k, 0, 0);
        continue;
      }
      p.life -= dt;
      let y = this.pos.getY(k) + p.v.y * dt;
      if (this.smoke) p.v.multiplyScalar(1 - Math.min(1, dt * 0.9));
      else {
        p.v.y -= 40 * dt;
        if (y < 0.02 && Math.abs(this.pos.getX(k)) < 7) {
          y = 0.02;
          p.v.y *= -0.4;
        }
      }
      this.pos.setXYZ(k, this.pos.getX(k) + p.v.x * dt, y, this.pos.getZ(k) + p.v.z * dt);
      p.s += p.grow * dt;
      const q = Math.max(0, p.life / p.max);
      this.dat.setXY(k, p.s, this.smoke ? q * (1 - q) * 1.5 : q);
    }
    this.pos.needsUpdate = this.dat.needsUpdate = true;
  }
}

interface Shard {
  o: THREE.Object3D;
  v: THREE.Vector3;
  w: THREE.Vector3;
  rest: number;
}

export class World {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(33, 1, 0.05, 60);
  controls: OrbitControls;
  labelEls: (HTMLElement | null)[] = [];
  view: ViewPreset | null = "general";
  onViewChange: (v: ViewPreset | null) => void = () => {};
  fps = 0;
  scale = 1;
  /** false — не снижать разрешение под FPS */
  adaptive = true;

  private composer: EffectComposer;
  private haze: ShaderPass;
  private bloom: UnrealBloomPass;
  private envRT: THREE.WebGLRenderTarget;
  private props: Props;
  private jar = new THREE.Group();
  private model!: ContainerModel;
  private cfg!: EngineConfig;
  private heat: HeatUniforms = {
    uTw: { value: new THREE.Vector3(293, 293, 293) },
    uTm: { value: new THREE.Vector3(293, 293, 293) },
    uSoot: { value: 0 },
    uCrack: { value: 0 },
    uMelt: { value: 0 },
    uH: { value: 1 },
  };
  private clip = [new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0), new THREE.Plane(new THREE.Vector3(0, 0, -1), 0)];
  private cutaway = true;
  private chamber = chamberMaterial();
  private plume = plumeMaterial();
  private chamberMesh!: THREE.Mesh;
  private plumeMesh: THREE.Mesh;
  private liquid: THREE.Mesh;
  private liquidMat: THREE.MeshPhysicalMaterial;
  private stopper: THREE.Mesh;
  private probeGroup = new THREE.Group();
  private wires = new THREE.Group();
  private flameLight = new THREE.PointLight(0xff8a3c, 0, 9, 1.7);
  private blueLight = new THREE.PointLight(0x4a78ff, 0, 6, 1.7);
  private key: THREE.SpotLight;
  private fill: THREE.HemisphereLight;
  private sparks = new Particles(180, false);
  private smoke = new Particles(80, true);
  private fireball: THREE.Mesh;
  private fireT = 1;
  private fireSize = 1;
  private shockT = 9;
  private flash = 0;
  private shake = 0;
  private shards: Shard[] = [];
  private debris = new THREE.Group();
  private exploded = false;
  private tween: { t: number; p0: THREE.Vector3; p1: THREE.Vector3; g0: THREE.Vector3; g1: THREE.Vector3 } | null = null;
  private tools = { piezo: [0, 0], torch: [0, 0], pipette: [0, 0] };
  private sparkT = 0;
  private pourT = 0;
  private fanV = 0;
  private strobeGlow = 0;
  private dim = 1;
  private lightLP = [0, 0];
  private ro: ResizeObserver;
  private w = 1;
  private hpx = 1;
  private maxDpr = Math.min(2, window.devicePixelRatio || 1);
  private fpsT = 0;
  private fpsN = 0;
  private goodT = 0;
  private realT = 0;
  private smokeAcc = 0;
  private scroll = 0;
  private scrollT = 0;

  constructor(private host: HTMLElement) {
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer = r;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.localClippingEnabled = true;
    // проход преломления стекла — самый дорогой: ему хватает половины разрешения
    r.transmissionResolutionScale = 0.5;
    host.appendChild(r.domElement);
    r.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none";
    r.domElement.setAttribute("aria-label", "Трёхмерный испытательный стенд");

    const s = this.scene;
    s.background = new THREE.Color(0x0c0c0b);
    s.fog = new THREE.Fog(0x0c0c0b, 11, 24);
    this.envRT = buildEnvironment(r);
    s.environment = this.envRT.texture;
    s.environmentIntensity = 0.75;

    this.key = new THREE.SpotLight(0xffd9ad, 170, 18, 0.66, 0.9, 1.7);
    this.key.position.set(-3.1, 6.4, 3.4);
    this.key.target.position.set(0, 0.6, -0.3);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.012;
    this.key.shadow.radius = 5;
    this.key.shadow.camera.near = 2;
    this.key.shadow.camera.far = 14;
    this.fill = new THREE.HemisphereLight(0x9db4d2, 0x4a3220, 0.8);
    s.add(this.key, this.key.target, this.fill, this.flameLight, this.blueLight);

    this.props = buildProps();
    s.add(this.props.root);
    this.jar.position.y = BASE_Y;
    s.add(this.jar, this.wires, this.debris);

    this.plumeMesh = new THREE.Mesh(new THREE.CylinderGeometry(PLUME_R, PLUME_R, PLUME_H, 24, 1).translate(0, PLUME_H / 2, 0), this.plume);
    this.plumeMesh.renderOrder = 5;
    this.plumeMesh.frustumCulled = false;
    s.add(this.plumeMesh);

    this.liquidMat = new THREE.MeshPhysicalMaterial({ color: 0xcfe6ea, transparent: true, opacity: 0.2, roughness: 0.02, depthWrite: false, envMapIntensity: 1.6 });
    this.liquid = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 64).translate(0, 0.5, 0), this.liquidMat);
    this.liquid.renderOrder = 2;
    this.stopper = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.08, 0.12, 24), new THREE.MeshStandardMaterial({ color: 0x2a2523, roughness: 0.85 }));
    this.stopper.visible = false;

    this.fireball = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), fireballMaterial());
    this.fireball.visible = false;
    this.fireball.renderOrder = 7;
    s.add(this.fireball, this.sparks.pts, this.smoke.pts);

    this.camera.position.set(3.1, 2.7, 5.9);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.target.set(0, 1.25, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.8;
    this.controls.maxDistance = 9;
    this.controls.maxPolarAngle = Math.PI * 0.53;
    this.controls.addEventListener("start", () => {
      this.tween = null;
      if (this.view) {
        this.view = null;
        this.onViewChange(null);
      }
    });

    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(r, rt);
    this.composer.addPass(new RenderPass(s, this.camera));
    this.haze = new ShaderPass(HazeShader);
    this.composer.addPass(this.haze);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.65, 1.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  private resize() {
    this.w = Math.max(2, this.host.clientWidth);
    this.hpx = Math.max(2, this.host.clientHeight);
    const pr = this.maxDpr * this.scale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.w, this.hpx, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.w, this.hpx);
    this.camera.aspect = this.w / this.hpx;
    // в узком кадре отодвигаемся углом обзора, чтобы стенд помещался
    this.camera.fov = this.camera.aspect < 1 ? 33 + (1 - this.camera.aspect) * 26 : 33;
    this.camera.updateProjectionMatrix();
    const px = (this.hpx * pr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    for (const p of [this.sparks, this.smoke]) (p.pts.material as THREE.ShaderMaterial).uniforms.uPx.value = px;
  }

  // ---------- сборка ----------
  setConfig(cfg: EngineConfig) {
    this.cfg = cfg;
    if (this.model) {
      this.jar.clear();
      this.model.dispose();
      this.chamberMesh.geometry.dispose();
      this.probeGroup.clear();
      this.wires.children.forEach((c) => (c as THREE.Mesh).geometry.dispose());
      this.wires.clear();
    }
    this.clearDebris();
    const m = buildContainer(cfg, this.heat, this.clip);
    this.model = m;
    m.setCutaway(this.cutaway);
    this.heat.uH.value = m.h;
    this.jar.add(m.group);

    const cr = m.r * 0.985;
    this.chamberMesh = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, m.h, 32, 1).translate(0, m.h / 2, 0), this.chamber);
    this.chamberMesh.renderOrder = 3;
    this.chamberMesh.position.y = 0.03;
    this.jar.add(this.chamberMesh, this.liquid, this.stopper, this.probeGroup);
    this.chamber.uniforms.uR.value = cr;
    this.chamber.uniforms.uH.value = m.h - 0.03;
    this.chamber.uniforms.uD.value = m.D;
    this.plume.uniforms.uD.value = m.D;
    this.liquid.position.y = cfg.container === "glass" ? 0.056 : 0.076;
    this.stopper.position.y = m.neckTop + 0.02;
    this.stopper.scale.set(Math.max(0.7, m.D * 5.2), 1, Math.max(0.7, m.D * 5.2));

    const bead = new THREE.MeshStandardMaterial({ color: 0xe0b25a, metalness: 1, roughness: 0.3 });
    const cols = [0xb8452c, 0x3f6f9e, 0xc4a23a];
    m.probes.forEach((p, i) => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 10), bead);
      b.position.copy(p);
      this.probeGroup.add(b);
      const y = p.y + BASE_Y;
      this.wires.add(
        hose(
          [[p.x, y, p.z], [p.x + 0.12, y + (i === 0 ? 0.14 : 0.03), p.z - 0.1], [1.0, Math.max(0.15, y * 0.55), -0.62 - i * 0.06], [1.35, 0.06, -0.72 - i * 0.05], [1.8, 0.2, -0.85]],
          0.009,
          new THREE.MeshStandardMaterial({ color: cols[i], roughness: 0.6 }),
        ),
      );
    });

    const liquid = FUELS[cfg.fuel].liquid;
    this.props.gasRig.visible = !liquid;
    this.liquidMat.color.set(cfg.fuel === "petrol" ? 0xf0cf6a : 0xd6ecef);
    this.exploded = false;
    this.heat.uMelt.value = 0;
    this.heat.uCrack.value = 0;
    this.props.scorch.opacity = 0;
    m.group.visible = true;
    if (this.view) this.setView(this.view, false);
  }

  setCutaway(on: boolean) {
    this.cutaway = on;
    this.model?.setCutaway(on);
  }

  setView(v: ViewPreset, animate = true) {
    const m = this.model;
    const neck = BASE_Y + m.neckTop;
    const mid = BASE_Y + m.h * 0.5;
    const views: Record<ViewPreset, [number[], number[]]> = {
      general: [[3.0, 2.75, 6.1], [0, 1.28, -0.1]],
      nozzle: [[0.95, neck + 0.42, 2.0], [0, neck + 0.24, 0]],
      top: [[0.12, neck + 2.6, 1.05], [0.06, neck - 0.1, -0.04]],
      chamber: [[1.55, mid + 0.42, 1.95], [0, mid + 0.02, 0]],
    };
    const [p, g] = views[v];
    this.view = v;
    this.onViewChange(v);
    const p1 = new THREE.Vector3(p[0], p[1], p[2]);
    const g1 = new THREE.Vector3(g[0], g[1], g[2]);
    if (!animate) {
      this.camera.position.copy(p1);
      this.controls.target.copy(g1);
      this.tween = null;
    } else this.tween = { t: 0, p0: this.camera.position.clone(), p1, g0: this.controls.target.clone(), g1 };
  }

  // ---------- действия ----------
  tool(name: "piezo" | "torch" | "pipette", on: boolean) {
    this.tools[name][1] = on ? 1 : 0;
  }
  sparkFx() {
    this.sparkT = 0.09;
  }
  pourFx(sec: number) {
    this.pourT = sec;
  }

  explode(kind: Failure, energy: number) {
    if (this.exploded) return;
    this.exploded = true;
    const id = this.cfg.container;
    const m = this.model;
    const cy = BASE_Y + m.h * 0.55;
    this.fireT = 0;
    this.fireSize = 0.6 + energy * 0.75;
    this.fireball.position.set(0, cy + 0.2, 0);
    (this.fireball.material as THREE.ShaderMaterial).uniforms.uSootF.value = FUELS[this.cfg.fuel].soot;
    if (kind === "melt") {
      this.shake = 0.15;
      for (let i = 0; i < 50; i++) this.sparks.emit((Math.random() - 0.5) * 0.5, cy, 0.3 * Math.random(), (Math.random() - 0.5) * 7, Math.random() * 7, Math.random() * 7, 0.5 + Math.random() * 0.8, 0.03);
      return;
    }
    this.shockT = 0;
    this.flash = 0.12;
    this.shake = 0.35 + energy * 0.7;
    this.props.scorch.opacity = 0.75;
    m.body.visible = false;
    const pow = 9 + energy * 18;
    const add = (o: THREE.Object3D, dir: THREE.Vector3, k: number) => {
      this.debris.add(o);
      this.shards.push({ o, v: dir.multiplyScalar(k), w: new THREE.Vector3((Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26), rest: id === "glass" ? 0.012 : 0.03 });
    };
    if (id === "glass") {
      const mat = new THREE.MeshPhysicalMaterial({ color: 0xcfe8df, transparent: true, opacity: 0.42, roughness: 0.05, side: THREE.DoubleSide, envMapIntensity: 2.4, specularIntensity: 1 });
      for (let i = 0; i < 95; i++) {
        const n = 3 + Math.floor(Math.random() * 3);
        const sh = new THREE.Shape();
        const sz = 0.035 + Math.pow(Math.random(), 2.2) * 0.17;
        for (let k = 0; k < n; k++) {
          const a = ((k + Math.random() * 0.5) / n) * Math.PI * 2;
          const q = sz * (0.6 + Math.random() * 0.6);
          if (k) sh.lineTo(Math.cos(a) * q, Math.sin(a) * q);
          else sh.moveTo(Math.cos(a) * q, Math.sin(a) * q);
        }
        const o = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: false }), mat);
        const a = Math.random() * Math.PI * 2;
        const y = BASE_Y + Math.random() * m.h;
        o.position.set(Math.cos(a) * m.r, y, Math.sin(a) * m.r);
        o.rotation.set(0, Math.PI / 2 - a, Math.random() * 3);
        add(o, new THREE.Vector3(Math.cos(a), 0.15 + Math.random() * 0.8, Math.sin(a)), pow * (0.35 + Math.random() * 0.75));
      }
    } else {
      const src = m.body.material as THREE.MeshStandardMaterial;
      const mat = new THREE.MeshStandardMaterial({ color: id === "alu" ? 0x9fa8a2 : 0xaaa79f, metalness: 0.95, roughness: 0.45, roughnessMap: src.roughnessMap, side: THREE.DoubleSide });
      const N = 9;
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * Math.PI * 2;
        const top = Math.random() > 0.35;
        const y0 = top ? m.h * 0.45 : 0.05;
        const pts: THREE.Vector2[] = [];
        for (let k = 0; k <= 8; k++) pts.push(new THREE.Vector2(m.r + 0.12 * Math.pow(k / 8, 2) * Math.random(), y0 + (k / 8) * m.h * (0.3 + Math.random() * 0.03)));
        const o = new THREE.Mesh(new THREE.LatheGeometry(pts, 8, a0, (Math.PI * 2) / N - 0.02), mat);
        o.geometry.center();
        const am = a0 + Math.PI / N;
        const dir = new THREE.Vector3(Math.sin(am), 0.25 + Math.random() * 0.7, Math.cos(am));
        o.position.set(dir.x * m.r, BASE_Y + y0 + m.h * 0.15, dir.z * m.r);
        o.castShadow = true;
        add(o, dir, pow * (0.3 + Math.random() * 0.5));
      }
    }
    // крышку отрывает целиком
    const lid = m.lid;
    const wp = lid.getWorldPosition(new THREE.Vector3());
    lid.removeFromParent();
    lid.position.copy(wp);
    add(lid, new THREE.Vector3(0.16, 1, 0.1), pow * 1.1);
    for (let i = 0; i < 130; i++) {
      const a = Math.random() * 6.3;
      const v = 6 + Math.random() * 22;
      this.sparks.emit(0, cy, 0, Math.cos(a) * v, Math.random() * v, Math.sin(a) * v, 0.3 + Math.random() * 0.9, 0.02 + Math.random() * 0.03);
    }
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.3;
      this.smoke.emit(Math.cos(a) * 0.3, cy + Math.random(), Math.sin(a) * 0.3, Math.cos(a) * 1.4, 1 + Math.random() * 1.6, Math.sin(a) * 1.4, 1.4 + Math.random() * 1.8, 0.5, 0.7);
    }
  }

  private clearDebris() {
    for (const s of this.shards) {
      s.o.removeFromParent();
      if (s.o instanceof THREE.Mesh) s.o.geometry.dispose();
    }
    this.shards = [];
    this.debris.clear();
  }

  // ---------- кадр ----------
  update(v: VisualState, s: SlowState, dt: number, simDt: number, real: number) {
    this.realT += dt;
    const p = this.props;
    const m = this.model;
    const c = this.cfg;
    const soot = FUELS[c.fuel].soot;
    const neckY = BASE_Y + m.neckTop;

    // автоподстройка разрешения под FPS
    this.fpsT += Math.min(1, real);
    this.fpsN++;
    if (this.fpsT > 1) {
      this.fps = this.fpsN / this.fpsT;
      this.fpsT = this.fpsN = 0;
      if (this.adaptive && this.fps < 46 && this.scale > 0.45) {
        this.scale = Math.max(0.45, this.scale * (this.fps < 28 ? 0.72 : 0.86));
        this.goodT = 0;
        this.resize();
      } else if (this.fps > 57 && this.scale < 1 && ++this.goodT > 5) {
        this.scale = Math.min(1, this.scale * 1.12);
        this.goodT = 0;
        this.resize();
      }
    }

    // камера
    if (this.tween) {
      const w = this.tween;
      w.t = Math.min(1, w.t + dt / 0.95);
      const k = ease(w.t);
      this.camera.position.lerpVectors(w.p0, w.p1, k);
      this.controls.target.lerpVectors(w.g0, w.g1, k);
      if (w.t >= 1) this.tween = null;
    }
    this.controls.update();
    const sx = this.shake * 0.05 * Math.sin(this.realT * 71);
    const sy = this.shake * 0.05 * Math.sin(this.realT * 93 + 1);
    this.shake *= Math.exp(-dt * 5);
    this.camera.position.x += sx;
    this.camera.position.y += sy;

    // состояние материалов
    this.heat.uTw.value.set(s.Tw[0], s.Tw[1], s.Tw[2]);
    this.heat.uTm.value.set(s.Tmax[0], s.Tmax[1], s.Tmax[2]);
    this.heat.uSoot.value = s.soot;
    this.heat.uCrack.value = c.container === "glass" ? s.damage : 0;
    if (s.failure === "melt") this.heat.uMelt.value = Math.min(0.62, this.heat.uMelt.value + simDt * 0.55);

    // пламя
    const cu = this.chamber.uniforms;
    cu.uTime.value = v.time;
    cu.uFl.value = v.fl;
    cu.uQ.value = 1.5 * (1 - Math.exp(-Math.pow(v.heat / 9000, 0.7) * 0.85));
    cu.uPhi.value = v.phi;
    cu.uIn.value = v.inflow;
    cu.uSootF.value = soot;
    cu.uVap.value = s.vapour;
    cu.uT.value = v.T;
    this.chamberMesh.visible = !s.failure || s.failure === "melt";
    const pu = this.plume.uniforms;
    const d = (pu.uJet.value as THREE.DataTexture).image.data as unknown as Float32Array;
    let glow = 0;
    let lift = 0;
    for (let i = 0; i < JET_N; i++) {
      d[i * 4] = v.jetH[i];
      d[i * 4 + 1] = v.jetF[i];
      d[i * 4 + 2] = v.jetV[i];
      glow += v.jetH[i];
      lift += v.jetH[i] * i;
    }
    pu.uJet.value.needsUpdate = true;
    pu.uTime.value = v.time;
    pu.uNpr.value = v.npr;
    // смещение турбулентности — интеграл скорости, иначе при разгоне узор рвётся на полосы
    this.scroll = (this.scroll + (4 + Math.min(26, v.jetV[3] * 0.09)) * (v.time - this.scrollT)) % 4096;
    this.scrollT = v.time;
    pu.uScroll.value = this.scroll;
    pu.uExt.value = v.ext;
    pu.uSootF.value = soot * Math.min(1, Math.max(0, v.phi - 0.7));
    glow /= JET_N;
    this.plumeMesh.position.y = neckY;
    this.plumeMesh.visible = glow > 0.0005 || v.ext > 0.01;

    // свет от пламени
    const k = 1 - Math.exp(-dt * 45);
    this.lightLP[0] += (Math.min(1.6, glow * 7 + v.ext * 0.9) - this.lightLP[0]) * k;
    this.lightLP[1] += (1.1 * (1 - Math.exp(-v.heat / 8000)) - this.lightLP[1]) * k;
    const hY = lift / Math.max(1e-3, glow * JET_N * JET_N);
    this.flameLight.position.set(0, neckY + 0.6 + hY * 2.4, 0.05);
    this.flameLight.intensity = this.lightLP[0] * 5.5 * (1 + 0.1 * Math.sin(this.realT * 47));
    this.blueLight.position.set(0, BASE_Y + m.h * 0.6, 0);
    this.blueLight.intensity = c.container === "glass" || this.cutaway ? this.lightLP[1] * 6 : this.lightLP[1] * 0.6;

    // стробоскоп: лампа горит мягко, без резких полноэкранных вспышек
    if (s.flash) this.strobeGlow = 1;
    this.strobeGlow *= Math.exp(-dt * 9);
    const lamp = s.strobe ? 0.35 + 0.65 * this.strobeGlow : 0;
    p.strobeFace.color.setRGB(0.12 + lamp * 5, 0.13 + lamp * 5.6, 0.15 + lamp * 6.6);
    p.strobeLight.intensity = lamp * 26;
    this.dim += ((s.strobe ? 0.3 : 1) - this.dim) * Math.min(1, dt * 5);
    this.key.intensity = 170 * this.dim;
    this.fill.intensity = 0.8 * this.dim;
    this.scene.environmentIntensity = 0.75 * (0.45 + 0.55 * this.dim);

    // жидкость
    const f = FUELS[c.fuel];
    const lvl = f.liquid ? (s.mL / f.rho / (Math.PI * (m.r / S) ** 2)) * S : 0;
    this.liquid.visible = lvl > 0.0004 && !this.exploded;
    this.liquid.scale.set(m.r * 0.955, Math.max(0.008, lvl), m.r * 0.955);
    this.liquid.rotation.set(s.shaking ? Math.sin(this.realT * 31) * 0.22 : 0, 0, s.shaking ? Math.cos(this.realT * 27) * 0.22 : 0);
    if (s.shaking) this.liquid.scale.y = lvl + 0.06;

    // взбалтывание
    const sh = this.stopper.visible ? 1 : 0;
    this.stopper.visible = s.shaking;
    const targetY = BASE_Y + (s.shaking ? 0.5 + Math.sin(this.realT * 34) * 0.12 : 0);
    this.jar.position.y += (targetY - this.jar.position.y) * Math.min(1, dt * (sh ? 22 : 14));
    this.jar.position.x += ((s.shaking ? Math.sin(this.realT * 21) * 0.07 : 0) - this.jar.position.x) * Math.min(1, dt * 24);
    this.jar.rotation.z += ((s.shaking ? Math.sin(this.realT * 29) * 0.22 : 0) - this.jar.rotation.z) * Math.min(1, dt * 24);
    this.wires.visible = this.probeGroup.visible = !s.shaking && Math.abs(this.jar.position.y - BASE_Y) < 0.05 && !this.exploded;

    p.airHose.visible = s.air > 0;
    this.updateTools(dt, s, m.D, neckY, v.time);

    // приборы
    p.platform.position.y = -Math.min(0.012, Math.max(0, s.thrustG) * 0.00003);
    p.lcdForce.set(s.thrustG >= 1000 ? s.thrustG.toFixed(0) : s.thrustG.toFixed(1));
    p.lcdTemp.set(s.pyroC.toFixed(0));
    const dot = new THREE.Vector3(m.outerR * 0.62 + 0.004, BASE_Y + m.h * 0.68, m.outerR * 0.785 + 0.004);
    p.pyroDot.position.copy(dot);
    const hp = p.pyroHead.getWorldPosition(new THREE.Vector3());
    p.pyroHead.lookAt(dot);
    p.pyroBeam.position.lerpVectors(hp, dot, 0.5);
    p.pyroBeam.scale.z = hp.distanceTo(dot) - 0.3;
    p.pyroBeam.position.lerpVectors(hp, dot, 0.56);
    p.pyroBeam.lookAt(dot);
    p.pyroDot.visible = p.pyroBeam.visible = !this.exploded && !s.shaking;
    p.valve.rotation.z = -s.gas * 26000;
    this.fanV += ((s.cooling ? 34 : 0) - this.fanV) * Math.min(1, dt * 1.6);
    p.fanBlades.rotation.z += this.fanV * dt;

    // дым богатой смеси
    this.smokeAcc += s.smoke * dt * 14;
    while (this.smokeAcc > 1) {
      this.smokeAcc--;
      this.smoke.emit((Math.random() - 0.5) * 0.2, neckY + 1.3 + Math.random() * 1.2, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.7, 2 + Math.random(), (Math.random() - 0.5) * 0.7, 1.5 + Math.random(), 0.3, 0.75);
    }
    this.smoke.update(simDt);
    this.sparks.update(simDt);
    this.updateDebris(simDt);

    // взрыв
    if (this.fireT < 1) {
      this.fireT = Math.min(1, this.fireT + simDt / 0.65);
      const e = 1 - Math.pow(1 - this.fireT, 3);
      this.fireball.scale.setScalar(this.fireSize * (0.35 + 1.25 * e));
      this.fireball.position.y += simDt * 1.4;
      const fu = (this.fireball.material as THREE.ShaderMaterial).uniforms;
      fu.uT.value = this.fireT;
      fu.uTime.value = this.realT;
      this.flameLight.intensity += (1 - this.fireT) * 26;
    }
    this.fireball.visible = this.fireT < 1;
    this.shockT += simDt;
    this.flash *= Math.exp(-dt * 11);

    this.updateHaze(neckY, v, glow);
    this.renderer.info.reset();
    this.composer.render(dt);
    this.camera.position.x -= sx;
    this.camera.position.y -= sy;
    this.updateLabels(s);
  }

  private updateTools(dt: number, s: SlowState, D: number, neckY: number, time: number) {
    const p = this.props;
    this.tools.torch[1] = s.torch ? 1 : 0;
    for (const t of Object.values(this.tools)) t[0] += Math.sign(t[1] - t[0]) * Math.min(Math.abs(t[1] - t[0]), dt * 3.2);
    const place = (g: THREE.Object3D, t: number, rest: number[], rr: number[], act: number[], ar: number[]) => {
      const k = ease(t);
      const l = THREE.MathUtils.lerp;
      g.position.set(l(rest[0], act[0], k), l(rest[1], act[1], k) + Math.sin(k * Math.PI) * 0.45, l(rest[2], act[2], k));
      g.rotation.set(l(rr[0], ar[0], k), l(rr[1], ar[1], k), l(rr[2], ar[2], k));
    };
    place(p.piezo, this.tools.piezo[0], [0.75, 0.085, 2.0], [0, -0.25, Math.PI / 2], [D / 2 + 0.015, neckY + 0.02, 0.02], [0, -0.35, Math.PI * 0.57]);
    place(p.torch, this.tools.torch[0], [-3.2, 1.58, -0.2], [0, 0, 0], [-D / 2 - 0.14, neckY - 0.01, 0.06], [0, 0.35, -1.18]);
    place(p.pipette, this.tools.pipette[0], [0.9, 0.08, 1.45], [0, 0.18, -Math.PI / 2], [0, neckY + 0.12, 0], [0, 0, -0.12]);
    this.pourT -= dt;
    p.stream.visible = this.pourT > 0 && this.tools.pipette[0] > 0.95;
    p.stream.scale.y = this.model.neckTop + 0.05;
    p.torchFlame.visible = this.tools.torch[0] > 0.25;
    (p.torchFlame.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
    this.sparkT -= dt;
    p.sparkArc.visible = this.sparkT > 0;
    p.sparkArc.scale.set(0.4 + Math.random(), 0.4 + Math.random(), 0.4 + Math.random());
    p.spark.intensity = this.sparkT > 0 ? 5 : 0;
  }

  private updateDebris(dt: number) {
    for (const s of this.shards) {
      const o = s.o;
      if (s.v.lengthSq() < 0.01 && o.position.y < 0.2) continue;
      s.v.y -= 98 * dt;
      s.v.multiplyScalar(1 - Math.min(0.5, dt * 0.6));
      o.position.addScaledVector(s.v, dt);
      o.rotation.x += s.w.x * dt;
      o.rotation.y += s.w.y * dt;
      o.rotation.z += s.w.z * dt;
      if (o.position.z < -3.4) {
        o.position.z = -3.4;
        s.v.z *= -0.3;
      }
      const onBench = Math.abs(o.position.x) < 7.4 && o.position.z < 2.65;
      const fl = onBench ? 0 : -6;
      if (o.position.y < fl + s.rest) {
        o.position.y = fl + s.rest;
        s.v.y = Math.abs(s.v.y) > 6 ? -s.v.y * 0.28 : 0;
        s.v.x *= 0.62;
        s.v.z *= 0.62;
        s.w.multiplyScalar(0.55);
        if (s.v.lengthSq() < 5) {
          s.v.set(0, 0, 0);
          if (o !== this.model.lid) o.rotation.set(Math.PI / 2, 0, o.rotation.z);
          else o.rotation.set(0, o.rotation.y, 0);
        }
      }
    }
  }

  private updateHaze(neckY: number, v: VisualState, glow: number) {
    const u = this.haze.uniforms;
    const cam = this.camera;
    cam.updateMatrixWorld();
    const proj = (y: number, r: number, out: THREE.Vector2) => {
      const q = new THREE.Vector3(0, y, 0);
      const dist = Math.max(0.2, q.clone().applyMatrix4(cam.matrixWorldInverse).z * -1);
      q.project(cam);
      out.set(q.x * 0.5 + 0.5, q.y * 0.5 + 0.5);
      return r / (2 * dist * Math.tan((cam.fov * Math.PI) / 360));
    };
    u.uRa.value = proj(neckY + 0.02, this.model.D * 0.5 + 0.06, u.uA.value);
    u.uRb.value = proj(neckY + 3.6, 0.62, u.uB.value);
    u.uAspect.value = cam.aspect;
    const hot = Math.min(1, glow * 4 + v.ext * 0.5 + Math.max(0, (this.heat.uTw.value.z - 400) / 1500) + this.lightLP[1] * 0.35);
    u.uStrength.value += (hot - u.uStrength.value) * 0.12;
    u.uTime.value = v.time % 1000;
    u.uFlash.value = this.flash;
    u.uShockR.value = this.shockT < 0.5 ? this.shockT * 2.6 : -1;
  }

  private updateLabels(s: SlowState) {
    const show = (this.view === "top" || this.view === "nozzle") && !this.exploded && !s.shaking && !this.tween;
    this.model.probes.forEach((p, i) => {
      const el = this.labelEls[i];
      if (!el) return;
      const vis = show && !(this.view === "nozzle" && i > 0);
      el.style.opacity = vis ? "1" : "0";
      if (!vis) return;
      const q = p.clone();
      q.y += BASE_Y;
      q.project(this.camera);
      el.style.transform = `translate(${((q.x * 0.5 + 0.5) * this.w).toFixed(1)}px,${((-q.y * 0.5 + 0.5) * this.hpx).toFixed(1)}px)`;
    });
  }

  dispose() {
    this.ro.disconnect();
    this.controls.dispose();
    this.composer.dispose();
    this.envRT.dispose();
    this.model?.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry.dispose();
        for (const x of Array.isArray(o.material) ? o.material : [o.material]) x.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
