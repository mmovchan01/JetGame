import * as THREE from "three";
import type { Failure } from "../sim/engine";
import type { Vessel } from "./Vessel";

/** Частицы: искры, дым, пары, огненные клубы. Один буфер, предумноженная альфа. */
export class Particles {
  points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private n = 420;
  private p = new Float32Array(this.n * 3);
  private v = new Float32Array(this.n * 3);
  private c = new Float32Array(this.n * 4);
  private s = new Float32Array(this.n);
  private life = new Float32Array(this.n);
  private max = new Float32Array(this.n);
  private s0 = new Float32Array(this.n);
  private kind = new Uint8Array(this.n);
  private head = 0;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aC", new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aS", new THREE.BufferAttribute(this.s, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { uK: { value: 800 } },
      vertexShader: `attribute vec4 aC; attribute float aS; varying vec4 vC; uniform float uK;
        void main(){ vC=aC; vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=min(420., aS*uK/max(.1,-mv.z)); }`,
      fragmentShader: `varying vec4 vC; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=1.-smoothstep(.0,1.,d); a*=a; if(a<.003) discard; gl_FragColor=vC*a; }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
  }

  emit(kind: "spark" | "fire" | "smoke" | "vapor", x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number) {
    const i = this.head;
    this.head = (this.head + 1) % this.n;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.s0[i] = size;
    this.life[i] = this.max[i] = life;
    this.kind[i] = kind === "spark" ? 0 : kind === "fire" ? 1 : kind === "smoke" ? 2 : 3;
  }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.s[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = Math.max(0, this.life[i] / this.max[i]);
      const k = this.kind[i];
      const j = i * 3;
      const drag = k === 0 ? 0.6 : 2.6;
      const f = Math.exp(-drag * dt);
      this.v[j] *= f;
      this.v[j + 1] = this.v[j + 1] * f + (k === 0 ? -22 : k === 1 ? 5 : 2.2) * dt;
      this.v[j + 2] *= f;
      this.p[j] += this.v[j] * dt;
      this.p[j + 1] += this.v[j + 1] * dt;
      this.p[j + 2] += this.v[j + 2] * dt;
      if (k === 0 && this.p[j + 1] < 0.02) {
        this.p[j + 1] = 0.02;
        this.v[j + 1] *= -0.4;
      }
      const o = i * 4;
      if (k === 0) {
        this.s[i] = this.s0[i];
        const b = t * 7;
        this.c.set([b, b * 0.55 * t, b * 0.18 * t * t, 0], o);
      } else if (k === 1) {
        this.s[i] = this.s0[i] * (1.7 - t * 0.9);
        const b = t * t * 1.0;
        this.c.set([b, b * (0.2 + 0.4 * t), b * 0.06 * t, 0.25 * t * (1 - t)], o);
      } else {
        this.s[i] = this.s0[i] * (2.2 - t * 1.3);
        const a = Math.min(1, (1 - t) * 6) * t * (k === 2 ? 0.3 : 0.1);
        const g = k === 2 ? 0.05 : 0.8;
        this.c.set([g * a, g * a, g * a, a], o);
      }
    }
    for (const n of ["position", "aC", "aS"]) this.points.geometry.attributes[n].needsUpdate = true;
  }
  clear() {
    this.life.fill(0);
  }
  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

interface Body {
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  s: THREE.Vector3;
  rest: boolean;
}

const BENCH = { x: 5.4, z: 2.9 };
const Q = new THREE.Quaternion();
const M = new THREE.Matrix4();

function integrate(b: Body, dt: number, r: number) {
  if (b.rest) return;
  b.v.y -= 98 * dt; // g в единицах сцены: 98 дм/с²
  b.v.multiplyScalar(Math.exp(-0.5 * dt));
  b.p.addScaledVector(b.v, dt);
  const wl = b.w.length();
  if (wl > 0.001) b.q.premultiply(Q.setFromAxisAngle(b.w.clone().divideScalar(wl), wl * dt));
  const on = Math.abs(b.p.x) < BENCH.x && Math.abs(b.p.z) < BENCH.z;
  if (on && b.p.y < r && b.v.y < 0) {
    b.p.y = r;
    b.v.y *= -0.32;
    b.v.x *= 0.62;
    b.v.z *= 0.62;
    b.w.multiplyScalar(0.55);
    if (b.v.length() < 1.6) {
      b.rest = true;
      // ложится плашмя
      const n = new THREE.Vector3(0, 1, 0).applyQuaternion(b.q);
      b.q.premultiply(Q.setFromUnitVectors(n, new THREE.Vector3(0, n.y < 0 ? -1 : 1, 0)));
    }
  }
  if (b.p.y < -14) b.rest = true;
}

/** Осколки и сорванная крышка: баллистика с отскоком от верстака. */
export class Debris {
  shards: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  private list: Body[] = [];
  private lid: Body | null = null;
  active = false;

  constructor() {
    const sh = new THREE.Shape();
    sh.moveTo(-0.5, -0.38);
    sh.lineTo(0.12, -0.52);
    sh.lineTo(0.55, -0.1);
    sh.lineTo(0.3, 0.46);
    sh.lineTo(-0.34, 0.5);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.16, bevelEnabled: false });
    g.translate(0, 0, -0.08);
    this.shards = new THREE.InstancedMesh(
      g,
      new THREE.MeshPhysicalMaterial({ color: 0x6f8f84, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.34, envMapIntensity: 2.2, side: THREE.DoubleSide }),
      190,
    );
    this.shards.count = 0;
    this.shards.frustumCulled = false;
    this.shards.castShadow = true;
  }

  explode(f: Failure, vs: Vessel, baseY: number) {
    this.active = true;
    const pw = Math.min(1, f.energy / 250);
    if (f.kind === "shatter") {
      this.list = [];
      const rows = 11, cols = 17;
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const a = ((i + Math.random() * 0.8) / cols) * Math.PI * 2;
          const y = ((j + 0.5 + (Math.random() - 0.5) * 0.6) / rows) * vs.H * 0.95;
          const n = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
          const sp = 5 + 16 * Math.random() * (0.4 + pw);
          this.list.push({
            p: n.clone().multiplyScalar(vs.R).setY(baseY + y),
            v: n.clone().multiplyScalar(sp).add(new THREE.Vector3((Math.random() - 0.5) * 5, 2 + Math.random() * 14 * (y / vs.H + 0.2), (Math.random() - 0.5) * 5)),
            q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n),
            w: new THREE.Vector3((Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26, (Math.random() - 0.5) * 26),
            s: new THREE.Vector3(0.05 + Math.random() ** 2 * 0.13, 0.05 + Math.random() ** 2 * 0.14, 0.17),
            rest: false,
          });
        }
      this.shards.count = this.list.length;
    }
    const up = f.kind === "melt" ? 0 : f.kind === "shatter" ? 9 : 34 + 30 * Math.min(1, f.pressure / 2.5e5);
    this.lid = {
      p: new THREE.Vector3(0, baseY + vs.lidTop, 0),
      v: new THREE.Vector3((Math.random() - 0.5) * up * 0.12 + 1.5, up, (Math.random() - 0.3) * up * 0.1 + 1),
      q: new THREE.Quaternion(),
      w: new THREE.Vector3((Math.random() - 0.5) * up * 0.7, up * 0.1, (Math.random() - 0.5) * up * 0.7),
      s: new THREE.Vector3(1, 1, 1),
      rest: f.kind === "melt",
    };
  }

  update(dt: number, vs: Vessel, baseY: number) {
    if (!this.active) return;
    this.list.forEach((b, i) => {
      integrate(b, dt, 0.02);
      this.shards.setMatrixAt(i, M.compose(b.p, b.q, b.s));
    });
    if (this.list.length) this.shards.instanceMatrix.needsUpdate = true;
    if (this.lid && !this.lid.rest) {
      integrate(this.lid, dt, 0.06);
      // крышка вращается вокруг собственного центра, а не вокруг донца банки
      vs.lidGroup.quaternion.copy(this.lid.q);
      const off = new THREE.Vector3(0, vs.lidTop, 0).applyQuaternion(this.lid.q);
      vs.lidGroup.position.copy(this.lid.p).sub(off);
      vs.lidGroup.position.y -= baseY;
    }
  }

  reset() {
    this.active = false;
    this.list = [];
    this.lid = null;
    this.shards.count = 0;
  }
  dispose() {
    this.shards.geometry.dispose();
    this.shards.material.dispose();
    this.shards.dispose();
  }
}
