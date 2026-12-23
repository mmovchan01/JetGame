import * as THREE from "three";
import type { JarSim } from "../sim/jar";

export const pointScale = { value: 600 };

function material(map: THREE.Texture | null, blending: THREE.Blending) {
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uScale: pointScale },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec4 aColor;
      uniform float uScale;
      varying vec4 vColor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uScale / max(0.01, -mv.z);
        gl_Position = projectionMatrix * mv;
        vColor = aColor;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec4 vColor;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a;
        if (a * vColor.a < 0.01) discard;
        gl_FragColor = vec4(vColor.rgb, vColor.a * a);
      }`,
    transparent: true,
    depthWrite: false,
    blending,
  });
}

interface P {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
  s0: number;
  s1: number;
  color: THREE.Color;
  a: number;
  g: number;
  drag: number;
  floor: number;
}

/** Простая система частиц для искр, дыма, брызг и порошка. */
export class Particles {
  points: THREE.Points;
  private list: P[] = [];
  private pos: Float32Array;
  private size: Float32Array;
  private col: Float32Array;
  private max: number;

  constructor(max: number, map: THREE.Texture, blending: THREE.Blending) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.col = new Float32Array(max * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(g, material(map, blending));
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.raycast = () => {};
  }

  emit(o: Partial<P> & { p: THREE.Vector3; v: THREE.Vector3 }) {
    if (this.list.length >= this.max) this.list.shift();
    this.list.push({
      life: 0,
      max: 1,
      s0: 0.005,
      s1: 0.005,
      color: new THREE.Color(1, 1, 1),
      a: 1,
      g: 0,
      drag: 0,
      floor: -1,
      ...o,
      p: o.p.clone(),
      v: o.v.clone(),
    });
  }

  update(dt: number) {
    this.list = this.list.filter((q) => (q.life += dt) < q.max);
    this.list.forEach((q, i) => {
      q.v.y -= q.g * dt;
      q.v.multiplyScalar(Math.max(0, 1 - q.drag * dt));
      q.p.addScaledVector(q.v, dt);
      if (q.floor > 0 && q.p.y < q.floor) {
        q.p.y = q.floor;
        q.v.y *= -0.3;
        q.v.x *= 0.7;
        q.v.z *= 0.7;
      }
      const k = q.life / q.max;
      this.pos.set([q.p.x, q.p.y, q.p.z], i * 3);
      this.size[i] = q.s0 + (q.s1 - q.s0) * k;
      this.col.set([q.color.r, q.color.g, q.color.b, q.a * Math.min(1, k * 8) * (1 - k)], i * 4);
    });
    const g = this.points.geometry;
    g.setDrawRange(0, this.list.length);
    for (const n of ["position", "aSize", "aColor"]) g.attributes[n].needsUpdate = true;
  }

  clear() {
    this.list = [];
    this.points.geometry.setDrawRange(0, 0);
  }
}

const AIR = new THREE.Color(0.28, 0.55, 1.0);
const FUEL = new THREE.Color(0.3, 1.0, 0.28);
const HOT = new THREE.Color(2.4, 0.8, 0.12);
const COLD = new THREE.Color(0.62, 0.56, 0.52);

/** «Молекулы» внутри банки для режима рентгена. */
export class GasView {
  points: THREE.Points;
  private n = 1100;
  private pos = new Float32Array(this.n * 3);
  private vel = new Float32Array(this.n * 3);
  private type = new Uint8Array(this.n);
  private heat = new Float32Array(this.n);
  private out = new Float32Array(this.n); // >0 — улетела из банки
  private col = new Float32Array(this.n * 4);
  private size = new Float32Array(this.n);

  constructor(map: THREE.Texture) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, material(map, THREE.NormalBlending));
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
    this.points.visible = false;
    this.points.raycast = () => {};
  }

  reset(R: number, H: number) {
    for (let i = 0; i < this.n; i++) {
      this.place(i, R, H);
      this.type[i] = 0;
      this.heat[i] = this.out[i] = 0;
    }
  }

  private place(i: number, R: number, H: number) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * R * 0.95;
    this.pos.set([Math.cos(a) * r, 0.012 + Math.random() * (H - 0.016), Math.sin(a) * r], i * 3);
    this.vel.fill(0, i * 3, i * 3 + 3);
    this.out[i] = 0;
  }

  update(dt: number, sim: JarSim, R: number, H: number, lidTop: number) {
    const total = sim.n;
    const fFuel = Math.min(0.6, (sim.nFuel / total) * 2.6);
    const fBurn = Math.min(1 - fFuel, sim.nBurn / total);
    const want = [1 - fFuel - fBurn, fFuel, fBurn];
    const have = [0, 0, 0];
    for (let i = 0; i < this.n; i++) if (!this.out[i]) have[this.type[i]]++;
    const inside = have[0] + have[1] + have[2] || 1;
    const excess = have.map((h, k) => h / inside - want[k]);

    const v = sim.velocity;
    const rh = sim.cfg.hole / 2;
    const flow = Math.max(-5, Math.min(5, v * 0.055));
    const burning = sim.burning && sim.burnRate > 0.003;
    const inRate = v < -5 ? Math.min(0.2, -v * 0.0016) : 0;
    const maxStep = 0.007;
    const move = Math.min(dt, 0.02);

    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      let x = this.pos[k];
      let y = this.pos[k + 1];
      let z = this.pos[k + 2];
      let type = this.type[i];
      this.heat[i] = Math.max(0, this.heat[i] - move * 14);

      if (this.out[i]) {
        this.out[i] += dt;
        y += Math.min(maxStep, (0.5 + Math.abs(flow) * 0.4) * move);
        x += (Math.random() - 0.5) * 0.002;
        z += (Math.random() - 0.5) * 0.002;
        if (y > lidTop + sim.cfg.tube + 0.09 || this.out[i] > 0.6) {
          this.place(i, R, H);
          continue;
        }
      } else {
        // смена состава газа
        if (excess[type] > 0.004 && Math.random() < excess[type] * 0.5) {
          const to = excess.indexOf(Math.min(...excess));
          if (to !== type) {
            type = this.type[i] = to;
            if (to === 2) this.heat[i] = 1;
          }
        }
        if (burning && type !== 2 && Math.random() < 0.03) {
          this.heat[i] = 1;
          type = this.type[i] = 2;
        }
        if (inRate && Math.random() < inRate * 0.2) {
          // свежий воздух врывается через отверстие
          x = (Math.random() - 0.5) * rh;
          z = (Math.random() - 0.5) * rh;
          y = H - 0.004;
          type = this.type[i] = 0;
          this.heat[i] = 0;
          this.vel[k] = (Math.random() - 0.5) * 0.35;
          this.vel[k + 1] = flow * 0.5 - 0.2;
          this.vel[k + 2] = (Math.random() - 0.5) * 0.35;
        }
        const dx = -x;
        const dy = H - y;
        const dz = -z;
        const d2 = dx * dx + dy * dy + dz * dz + 1e-6;
        const d = Math.sqrt(d2);
        const pull = flow > 0 ? (flow * (rh * rh * 7)) / (d2 + rh * rh * 2) + flow * 0.03 : 0;
        const turb = sim.running ? 2.4 : 0.35;
        const damp = Math.max(0, 1 - move * 7);
        this.vel[k] = this.vel[k] * damp + (dx / d) * pull * 0.3 + (Math.random() - 0.5) * turb * move * 9;
        this.vel[k + 1] = this.vel[k + 1] * damp + (dy / d) * pull * 0.3 + (Math.random() - 0.5) * turb * move * 9;
        this.vel[k + 2] = this.vel[k + 2] * damp + (dz / d) * pull * 0.3 + (Math.random() - 0.5) * turb * move * 9;
        const sp = Math.hypot(this.vel[k], this.vel[k + 1], this.vel[k + 2]) * move;
        const s = sp > maxStep ? maxStep / sp : 1;
        x += this.vel[k] * move * s;
        y += this.vel[k + 1] * move * s;
        z += this.vel[k + 2] * move * s;
        const rr = Math.hypot(x, z);
        if (rr > R * 0.96) {
          x *= (R * 0.96) / rr;
          z *= (R * 0.96) / rr;
          this.vel[k] *= -0.4;
          this.vel[k + 2] *= -0.4;
        }
        if (y < 0.011) {
          y = 0.011;
          this.vel[k + 1] *= -0.4;
        }
        if (y > H - 0.002) {
          if (flow > 0.3 && rr < rh * 1.8 && sim.lidOn) {
            this.out[i] = 0.001;
            x *= 0.6;
            z *= 0.6;
          } else {
            y = H - 0.002;
            this.vel[k + 1] *= -0.4;
          }
        }
      }
      this.pos[k] = x;
      this.pos[k + 1] = y;
      this.pos[k + 2] = z;
      const h = this.heat[i];
      let c = AIR;
      let r = c.r;
      let g = c.g;
      let b = c.b;
      if (type === 1) {
        c = FUEL;
        r = c.r;
        g = c.g;
        b = c.b;
      } else if (type === 2) {
        r = COLD.r + (HOT.r - COLD.r) * h;
        g = COLD.g + (HOT.g - COLD.g) * h;
        b = COLD.b + (HOT.b - COLD.b) * h;
      }
      this.col.set([r, g, b, this.out[i] ? 0.5 : 0.85], i * 4);
      this.size[i] = type === 2 ? 0.0027 + h * 0.0018 : type === 1 ? 0.0031 : 0.0025;
    }
    const geo = this.points.geometry;
    for (const n of ["position", "aSize", "aColor"]) geo.attributes[n].needsUpdate = true;
  }
}
