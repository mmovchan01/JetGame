import * as THREE from "three";
import type { TurboSim } from "../sim/turbo";
import { add, box, clickable, cyl, lathe, mesh, std, torus, tube } from "./build";
import { Volume } from "./flame";
import { glowSteel, heatAttr } from "./pipeModel";
import * as T from "./textures";
import { BENCH_Y } from "./workshop";

/** Разрез корпуса: вырезан передний верхний сектор. */
const CUT_START = (100 * Math.PI) / 180;
const CUT_LEN = (250 * Math.PI) / 180;

/** Лопатка как поверхность: u — по потоку, v — от втулки к корпусу. */
function bladeGeo(fn: (u: number, v: number) => [number, number, number], nu = 18, nv = 8) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const [s, r, th] = fn(i / nu, j / nv);
      pos.push(r * Math.sin(th), s, r * Math.cos(th));
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ring(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, offset = 0) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  const o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    o.rotation.y = offset + (i / n) * Math.PI * 2;
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
  }
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export class TurboModel {
  group = new THREE.Group();
  cuttable: THREE.Material[] = [];
  light = new THREE.PointLight(0xff9a4a, 0, 2, 1.6);
  private spool = new THREE.Group();
  private starter = new THREE.Group();
  private liner: ReturnType<typeof glowSteel>;
  private wheel: ReturnType<typeof glowSteel>;
  private cone: ReturnType<typeof glowSteel>;
  private nozzle: ReturnType<typeof glowSteel>;
  private burner: Volume;
  private plume: Volume;
  private blurs: THREE.MeshBasicMaterial;
  private kerosene: THREE.Mesh;
  private setGauge: (t: string) => void;
  private angle = 0;
  private peak = 293;
  private scroll = 0;
  private debris: { o: THREE.Object3D; v: THREE.Vector3; w: number }[] = [];
  private broken = false;

  constructor(noise: THREE.Data3DTexture) {
    const scratch = T.scratchTex();
    const alu = std(0xc9ced4, 0.34, 0.95, { roughnessMap: scratch, side: THREE.DoubleSide });
    const milled = std(0xdde1e6, 0.2, 1, { roughnessMap: scratch, side: THREE.DoubleSide });
    const steel = std(0x9aa0a8, 0.38, 0.95, { roughnessMap: scratch, side: THREE.DoubleSide });
    const dark = std(0x2b2e34, 0.48, 0.75, { roughnessMap: scratch });
    const black = std(0x131315, 0.6);
    const brass = std(0xd0a654, 0.3, 1);
    const anod = std(0x1b4f8f, 0.3, 0.85, { side: THREE.DoubleSide });
    this.liner = glowSteel(scratch, 0x8d9096);
    this.wheel = glowSteel(scratch, 0x8b8f98);
    this.cone = glowSteel(scratch, 0xa7abb2);
    this.nozzle = glowSteel(scratch, 0xbfc3c8);

    const AXIS = 0.19;
    this.group.position.set(0, BENCH_Y, -0.02);
    /** Двигатель: локальная ось y — по потоку (в мире это −x). */
    const eng = add(this.group, new THREE.Group(), 0.16, AXIS, 0);
    eng.rotation.z = Math.PI / 2;
    // корпус греется от газа внутри; стенд и бак остаются холодными
    eng.userData.temp = () => 290 + (this.nozzle.uniforms.uTemp.value - 290) * 0.4;
    const cut = (pts: [number, number][], mat: THREE.Material, seg = 72) => {
      const m = lathe(pts, mat, seg, CUT_START, CUT_LEN);
      eng.add(m);
      return m;
    };
    const flange = (r: number, y: number, mat: THREE.Material, screws = 12) => {
      cut([[r - 0.002, y - 0.004], [r + 0.0045, y - 0.004], [r + 0.0045, y + 0.004], [r - 0.002, y + 0.004]], mat);
      for (let i = 0; i < screws; i++) {
        const a = CUT_START + ((i + 0.5) / screws) * CUT_LEN;
        add(eng, cyl(0.0022, 0.0022, 0.012, dark, 8), Math.sin(a) * (r + 0.0028), y, Math.cos(a) * (r + 0.0028));
      }
    };

    // входной раструб, корпус, сопло
    cut([[0.0705, -0.006], [0.0668, -0.012], [0.056, -0.006], [0.046, 0.012], [0.0395, 0.032], [0.0375, 0.044], [0.0415, 0.058], [0.0535, 0.07]], milled);
    cut([[0.0705, -0.006], [0.068, 0.018], [0.0625, 0.04], [0.0625, 0.07]], anod);
    cut([[0.0625, 0.07], [0.0625, 0.208]], alu);
    cut([[0.059, 0.072], [0.059, 0.206]], steel);
    flange(0.0625, 0.072, anod);
    flange(0.0625, 0.205, alu);
    const noz = cut([[0.059, 0.208], [0.0545, 0.232], [0.0445, 0.29], [0.0425, 0.292], [0.0415, 0.29]], this.nozzle.material);
    heatAttr(noz.geometry, (p) => 0.55 - ((p.y - 0.208) / 0.08) * 0.2);
    noz.userData.hot = () => this.nozzle.uniforms.uTemp.value;

    // вращающийся ротор
    eng.add(this.spool);
    const sp = this.spool;
    sp.add(lathe([[0.0001, 0.02], [0.004, 0.022], [0.0085, 0.031], [0.009, 0.038], [0.0105, 0.045]], steel, 40));
    sp.add(lathe([[0.0105, 0.045], [0.0135, 0.054], [0.02, 0.064], [0.032, 0.0725], [0.051, 0.0775], [0.052, 0.079], [0.012, 0.081]], milled, 64));
    const hub = (u: number) => [0.045 + 0.0325 * Math.sin(u * 1.5708), 0.0105 + 0.0415 * Math.pow(u, 2.2)];
    const shroud = (u: number) => [0.0405 + 0.0305 * Math.pow(u, 0.9), 0.0362 + 0.0158 * Math.pow(u, 2.6)];
    const impeller = (from: number) =>
      bladeGeo((t, v) => {
        const u = from + (1 - from) * t;
        const [hs, hr] = hub(u);
        const [ss, sr] = shroud(u);
        const sweep = Math.pow(1 - u, 2) * (0.55 + 0.6 * v);
        return [hs + (ss - hs) * v, hr + (Math.max(sr, hr) - hr) * v, sweep];
      });
    sp.add(ring(impeller(0), milled, 6));
    sp.add(ring(impeller(0.36), milled, 6, Math.PI / 6));
    add(sp, cyl(0.0072, 0.0072, 0.15, steel, 24), 0, 0.15, 0);
    add(sp, cyl(0.0098, 0.0098, 0.014, dark, 32), 0, 0.094, 0);
    add(sp, cyl(0.0098, 0.0098, 0.014, dark, 32), 0, 0.19, 0);
    // турбинное колесо
    const disk = lathe([[0.008, 0.214], [0.014, 0.215], [0.031, 0.218], [0.031, 0.227], [0.015, 0.232], [0.006, 0.236], [0.0001, 0.236]], this.wheel.material, 64);
    heatAttr(disk.geometry, (p) => 0.55 + 0.45 * (Math.hypot(p.x, p.z) / 0.031));
    disk.userData.hot = () => this.wheel.uniforms.uTemp.value;
    sp.add(disk);
    const tb = bladeGeo((u, v) => {
      const r = 0.0305 + 0.0165 * v;
      const twist = 0.55 + 0.35 * v;
      const x = u - 0.5;
      const camber = (0.25 - x * x) * 0.11;
      return [0.2225 + x * 0.011 * Math.cos(twist), r, (x * 0.011 * Math.sin(twist)) / r + camber / 1.0 * 0.08];
    }, 10, 6);
    heatAttr(tb, () => 1);
    const blades = ring(tb, this.wheel.material, 29);
    blades.userData.hot = () => this.wheel.uniforms.uTemp.value;
    sp.add(blades);

    // диски размытия на высоких оборотах
    this.blurs = new THREE.MeshBasicMaterial({ color: 0xb9c2cc, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
    for (const [r, y] of [[0.035, 0.047], [0.046, 0.2225]]) {
      const d = mesh(new THREE.RingGeometry(0.011, r, 48), this.blurs, false, false);
      d.rotation.x = Math.PI / 2;
      add(eng, d, 0, y, 0);
    }

    // диффузор с лопатками
    cut([[0.031, 0.0835], [0.059, 0.0835], [0.059, 0.0865], [0.031, 0.0865]], alu);
    const vane = bladeGeo((u, v) => [0.072 + v * 0.0115, 0.0535 + u * 0.0052, u * 0.5], 8, 2);
    eng.add(ring(vane, alu, 19));
    // вал в кожухе
    cut([[0.0165, 0.087], [0.0165, 0.198], [0.014, 0.198]], alu, 40);

    // кольцевая жаровая труба с отверстиями
    const [hc, hg] = T.canvas(1024, 256);
    hg.fillStyle = "#fff";
    hg.fillRect(0, 0, 1024, 256);
    hg.fillStyle = "#000";
    for (const [y, n, r] of [[52, 30, 9], [118, 18, 17], [188, 24, 13]]) {
      for (let i = 0; i < n; i++) {
        hg.beginPath();
        hg.arc(((i + 0.5) / n) * 1024, y, r, 0, 7);
        hg.fill();
      }
    }
    const holes = T.texture(hc, false);
    this.liner.material.alphaMap = holes;
    this.liner.material.alphaTest = 0.5;
    const outer = cut([[0.052, 0.102], [0.052, 0.182]], this.liner.material, 96);
    const inner = cut([[0.026, 0.102], [0.026, 0.182], [0.033, 0.196]], this.liner.material, 96);
    const front = cut([[0.026, 0.102], [0.03, 0.098], [0.048, 0.098], [0.052, 0.102]], steel);
    for (const m of [outer, inner]) {
      heatAttr(m.geometry, (p) => 0.45 + 0.5 * Math.sin(Math.min(1, Math.max(0, (p.y - 0.1) / 0.09)) * 2.6));
      m.userData.hot = () => this.liner.uniforms.uTemp.value;
    }
    front.name = "front";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      if (a < CUT_START || a > CUT_START + CUT_LEN) continue;
      const p = add(eng, new THREE.Group(), Math.sin(a) * 0.039, 0.098, Math.cos(a) * 0.039);
      add(p, cyl(0.0028, 0.0028, 0.042, brass, 8), 0, 0.012, 0);
    }
    const manifold = torus(0.043, 0.0022, brass, Math.PI * 2, 64);
    manifold.rotation.x = Math.PI / 2;
    add(eng, manifold, 0, 0.09, 0);

    // сопловой аппарат
    cut([[0.047, 0.198], [0.059, 0.198], [0.059, 0.21], [0.047, 0.21]], steel);
    const ngv = bladeGeo((u, v) => [0.199 + u * 0.012, 0.0315 + v * 0.016, -u * 0.22], 6, 3);
    heatAttr(ngv, () => 0.85);
    eng.add(ring(ngv, this.wheel.material, 17));

    // выхлопной конус
    const cone = lathe([[0.0305, 0.232], [0.027, 0.245], [0.017, 0.266], [0.006, 0.282], [0.0001, 0.284]], this.cone.material, 56);
    heatAttr(cone.geometry, (p) => 0.75 - ((p.y - 0.23) / 0.06) * 0.3);
    cone.userData.hot = () => this.cone.uniforms.uTemp.value;
    eng.add(cone);

    // стартер на входе
    eng.add(this.starter);
    add(this.starter, cyl(0.0125, 0.0125, 0.03, dark, 32), 0, -0.004, 0);
    add(this.starter, cyl(0.013, 0.013, 0.006, anod, 32), 0, -0.012, 0);
    add(this.starter, cyl(0.0045, 0.006, 0.008, brass, 16), 0, 0.015, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      const strut = add(eng, box(0.003, 0.008, 0.05, alu), Math.sin(a) * 0.036, -0.004, Math.cos(a) * 0.036);
      strut.rotation.y = a;
    }
    // свеча накала
    const glow = add(eng, new THREE.Group(), 0, 0.14, -0.064);
    add(glow, cyl(0.0055, 0.0055, 0.018, brass, 6)).rotation.x = Math.PI / 2;
    add(glow, cyl(0.0028, 0.0028, 0.014, black, 10), 0, 0, -0.014).rotation.x = Math.PI / 2;

    // пламя в камере и струя
    this.burner = new Volume("annulus", noise, 34);
    this.burner.setBox(0.052, 0.1);
    this.burner.u.uR.value = 0.05;
    this.burner.u.uHole.value = 0.028;
    this.burner.u.uH.value = 0.1;
    this.burner.mesh.position.y = 0.1;
    this.burner.colors([0.22, 0.34, 1], [1, 0.42, 0.06]);
    eng.add(this.burner.mesh);
    this.plume = new Volume("plume", noise, 26);
    this.plume.setBox(0.12, 0.75);
    this.plume.u.uHole.value = 0.04;
    this.plume.mesh.position.y = 0.291;
    this.plume.colors([0.35, 0.32, 1], [1, 0.34, 0.05], [0.5, 0.45, 1]);
    eng.add(this.plume.mesh);
    add(this.group, this.light, -0.05, AXIS + 0.1, 0.14);

    // стенд: профиль, стойки, хомуты, тензодатчик
    add(this.group, box(0.5, 0.03, 0.16, alu, 0.004), 0.02, 0.015, 0);
    for (const z of [-0.055, 0, 0.055]) add(this.group, box(0.502, 0.004, 0.012, black), 0.02, 0.031, z);
    for (const x of [0.06, -0.03]) {
      add(this.group, box(0.018, AXIS - 0.095, 0.11, anod, 0.003), x, (AXIS - 0.095) / 2 + 0.03, 0);
      const clamp = torus(0.0655, 0.004, anod, Math.PI, 56);
      clamp.rotation.set(0, Math.PI / 2, Math.PI);
      add(this.group, clamp, x, AXIS, 0);
    }
    add(this.group, box(0.03, 0.05, 0.06, milled, 0.004), -0.17, 0.056, 0);
    const [gc, gg] = T.canvas(256, 96);
    const gt = T.texture(gc);
    const disp = add(this.group, box(0.13, 0.055, 0.02, dark, 0.005), 0.19, 0.07, 0.1);
    disp.rotation.x = -0.4;
    add(disp, mesh(new THREE.PlaneGeometry(0.11, 0.042), new THREE.MeshBasicMaterial({ map: gt, toneMapped: false }), false, false), 0, 0, 0.0105);
    let last = "";
    this.setGauge = (text) => {
      if (text === last) return;
      last = text;
      gg.fillStyle = "#06140f";
      gg.fillRect(0, 0, 256, 96);
      gg.fillStyle = "#5dffa8";
      gg.textAlign = "right";
      gg.textBaseline = "middle";
      gg.font = '600 56px "IBM Plex Mono", monospace';
      gg.fillText(text, 196, 52);
      gg.font = '600 26px "IBM Plex Sans", sans-serif';
      gg.textAlign = "left";
      gg.fillText("Н", 212, 58);
      gt.needsUpdate = true;
    };
    this.setGauge("0.0");

    // топливный бак, насос, блок управления
    const tank = add(this.group, new THREE.Group(), 0.34, 0, -0.14);
    const plastic = new THREE.MeshPhysicalMaterial({ color: 0xeef4f2, roughness: 0.15, transparent: true, opacity: 0.22, clearcoat: 1, depthWrite: false });
    add(tank, box(0.11, 0.17, 0.08, plastic, 0.02), 0, 0.087, 0);
    this.kerosene = add(tank, box(0.102, 1, 0.072, new THREE.MeshPhysicalMaterial({ color: 0xd8b84a, roughness: 0.05, transparent: true, opacity: 0.6, depthWrite: false }), 0.014), 0, 0.08, 0);
    add(tank, cyl(0.016, 0.016, 0.02, black), 0.025, 0.18, 0);
    add(
      tank,
      mesh(new THREE.PlaneGeometry(0.08, 0.034), std(0xffffff, 0.7, 0, { map: T.textCanvas(256, 110, "#e9e4d6", (g) => { T.write(g, "КЕРОСИН", 128, 40, 40, "#222"); T.write(g, "ТС-1 + 5% масла", 128, 82, 24, "#555", 400); }) })),
      0, 0.12, 0.0412,
    );
    add(this.group, box(0.05, 0.035, 0.04, anod, 0.008), 0.24, 0.018, -0.14);
    add(this.group, cyl(0.014, 0.014, 0.04, dark), 0.24, 0.048, -0.14);
    const ecu = add(this.group, box(0.1, 0.032, 0.065, black, 0.006), -0.3, 0.016, 0.08);
    add(ecu, box(0.06, 0.001, 0.028, std(0xffffff, 0.6, 0, { map: T.textCanvas(256, 120, "#1b4f8f", (g) => T.write(g, "ECU · JET", 128, 62, 44, "#fff")) })), 0, 0.017, 0);
    clickable(ecu, "ecu", "Блок управления — автозапуск / стоп");
    add(this.group, tube([[0.31, 0.02, -0.12], [0.27, 0.03, -0.14]], 0.004, std(0xd9b24a, 0.3), 12));
    add(this.group, tube([[0.22, 0.03, -0.14], [0.13, 0.05, -0.12], [0.09, 0.13, -0.085], [0.07, AXIS + 0.025, -0.064]], 0.0035, std(0xd9b24a, 0.3), 48));
    add(this.group, tube([[-0.27, 0.025, 0.06], [-0.16, 0.04, 0.04], [-0.05, 0.1, -0.08], [0.02, AXIS, -0.078]], 0.003, black, 48));
    add(this.group, tube([[-0.27, 0.02, 0.09], [-0.05, 0.02, 0.13], [0.2, 0.02, 0.11], [0.2, 0.05, 0.1]], 0.0028, std(0x8a1f1a, 0.5), 48));
  }

  get volumes() {
    return [this.burner, this.plume];
  }

  get temps() {
    return { liner: this.liner.uniforms.uTemp.value, wheel: this.wheel.uniforms.uTemp.value, nozzle: this.nozzle.uniforms.uTemp.value };
  }

  reset() {
    this.peak = 293;
    this.broken = false;
    this.spool.visible = true;
    for (const d of this.debris) {
      this.group.remove(d.o);
      if (d.o instanceof THREE.Mesh) d.o.geometry.dispose();
    }
    this.debris = [];
  }

  /** Разрушение турбины: лопатки разлетаются. */
  destroy() {
    if (this.broken) return;
    this.broken = true;
    const mat = this.wheel.material;
    for (let i = 0; i < 24; i++) {
      const m = mesh(new THREE.BoxGeometry(0.003, 0.016, 0.009), mat);
      m.geometry.setAttribute("aHeat", new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count).fill(0.7), 1));
      m.position.set(-0.07, 0.19, 0);
      const a = Math.random() * Math.PI * 2;
      this.group.add(m);
      this.debris.push({ o: m, v: new THREE.Vector3(-Math.random() * 0.8, Math.sin(a) * 1.6 + 0.6, Math.cos(a) * 1.2), w: 8 + Math.random() * 20 });
    }
  }

  update(sim: TurboSim, dt: number, simDt: number, time: number) {
    const omega = (sim.rpm / 60) * Math.PI * 2;
    const step = omega * simDt;
    // выше полукруга за кадр лопатки всё равно сливаются — крутим медленнее и показываем размытие
    this.angle += Math.min(step, 0.33);
    this.spool.rotation.y = this.angle;
    this.blurs.opacity = Math.min(0.34, Math.max(0, step - 0.25) * 0.2);
    this.starter.position.y = sim.starter ? 0.008 : 0;
    if (sim.starter) this.starter.rotation.y += Math.min(0.3, omega * simDt + dt * 3);

    this.peak = Math.max(this.peak, sim.metal);
    const hot = sim.lit ? sim.T4 : sim.metal;
    const k = Math.min(1, dt * 3);
    const u = [this.liner, this.wheel, this.cone, this.nozzle];
    const target = [hot * 0.99, sim.lit ? (sim.T4 + sim.egt) / 2 + 40 : sim.metal, sim.metal * 1.02, sim.abOn ? sim.metal + 260 : sim.metal - 40];
    u.forEach((m, i) => {
      m.uniforms.uTemp.value += (target[i] - m.uniforms.uTemp.value) * k;
      m.uniforms.uPeak.value = this.peak;
    });

    this.scroll += simDt * 60 + dt * 0.4;
    const burn = sim.lit ? Math.min(1, 0.35 + sim.fuelFlow / 0.004) : 0;
    this.burner.u.uBurn.value = burn;
    this.burner.u.uScroll.value = this.scroll;
    this.burner.u.uTime.value = time;
    this.burner.mesh.visible = sim.lit;

    const flare = sim.surge > 0 ? 1 : 0;
    const startFlame = sim.lit && sim.n < 0.22 ? 0.55 : 0;
    const power = sim.abOn ? 1 : Math.max(flare, startFlame, sim.lit ? Math.max(0, sim.egt - 850) / 500 + sim.n * 0.055 : 0);
    this.plume.u.uPower.value = power;
    this.plume.u.uLen.value = sim.abOn ? 0.55 : flare ? 0.34 : startFlame ? 0.14 : 0.08 + sim.n * 0.2;
    this.plume.u.uDiamonds.value = sim.abOn ? 1 : 0;
    this.plume.u.uSoot.value = flare || startFlame ? 1 : 0.1;
    this.plume.u.uScroll.value = this.scroll * 1.4;
    this.plume.u.uTime.value = time;
    this.plume.mesh.visible = power > 0.01;
    this.light.intensity = (sim.lit ? 0.07 : 0) + (sim.abOn ? 0.45 : 0) + flare * 0.9 + startFlame * 0.25;
    this.plume.u.uBright.value = sim.abOn ? 16 : 26;

    this.kerosene.scale.y = Math.max(0.002, (sim.tankMl / 800) * 0.14);
    this.kerosene.position.y = 0.01 + this.kerosene.scale.y / 2;
    this.setGauge(Math.max(0, sim.thrust).toFixed(1));

    for (const d of this.debris) {
      if (d.o.position.y <= 0.008) continue;
      d.v.y -= 9.81 * dt;
      d.o.position.addScaledVector(d.v, dt);
      d.o.rotation.x += d.w * dt;
      d.o.rotation.z += d.w * 0.7 * dt;
      if (d.o.position.y < 0.008) d.o.position.y = 0.008;
    }
    if (this.broken) this.spool.visible = false;

    const shake = sim.surge > 0 ? 0.004 : sim.n * 0.00022;
    this.group.position.y = BENCH_Y + (Math.random() - 0.5) * shake;
  }
}
