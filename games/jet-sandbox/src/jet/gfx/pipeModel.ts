import * as THREE from "three";
import type { PipeSim } from "../sim/pipe";
import { add, box, clickable, cyl, lathe, mesh, sphere, std, torus, tube } from "./build";
import { Volume } from "./flame";
import * as T from "./textures";
import { BENCH_Y } from "./workshop";

/** Нержавейка, которая светится от нагрева и темнеет цветами побежалости. */
export function glowSteel(scratch: THREE.Texture, color = 0xbfc3c8) {
  const uniforms = { uTemp: { value: 293 }, uPeak: { value: 293 } };
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.38, metalness: 0.95, roughnessMap: scratch, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aHeat;\nvarying float vHeat;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHeat = aHeat;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTemp;\nuniform float uPeak;\nvarying float vHeat;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float peak = 293.0 + (uPeak - 293.0) * vHeat - 273.0;
        vec3 tint = vec3(1.0);
        tint = mix(tint, vec3(0.95, 0.76, 0.38), smoothstep(230.0, 340.0, peak));
        tint = mix(tint, vec3(0.55, 0.3, 0.55), smoothstep(360.0, 450.0, peak));
        tint = mix(tint, vec3(0.3, 0.42, 0.78), smoothstep(460.0, 540.0, peak));
        tint = mix(tint, vec3(0.42, 0.42, 0.44), smoothstep(580.0, 720.0, peak));
        diffuseColor.rgb *= tint;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float Tl = 293.0 + (uTemp - 293.0) * vHeat;
        float k = clamp((Tl - 790.0) / 520.0, 0.0, 1.0);
        vec3 glow = mix(vec3(0.35, 0.004, 0.0), vec3(1.0, 0.16, 0.01), smoothstep(0.0, 0.55, k));
        glow = mix(glow, vec3(1.0, 0.52, 0.13), smoothstep(0.55, 1.0, k));
        totalEmissiveRadiance += glow * pow(k, 1.35) * 4.2;`,
      );
  };
  return { material: m, uniforms };
}

/** Заполняет атрибут aHeat по положению вершины. */
export function heatAttr(geo: THREE.BufferGeometry, fn: (p: THREE.Vector3, i: number) => number) {
  const pos = geo.attributes.position;
  const arr = new Float32Array(pos.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) arr[i] = fn(v.fromBufferAttribute(pos, i), i);
  geo.setAttribute("aHeat", new THREE.BufferAttribute(arr, 1));
}

export class PipeModel {
  group = new THREE.Group();
  steelMats: THREE.Material[] = [];
  private hot: ReturnType<typeof glowSteel>;
  private tail: ReturnType<typeof glowSteel>;
  private intakeFlame: Volume;
  private tailFlame: Volume;
  private inner: Volume;
  private blower = new THREE.Group();
  private fan = new THREE.Group();
  private sparkLight = new THREE.PointLight(0x9fc4ff, 0, 0.5, 2);
  private sparkMesh: THREE.Mesh;
  private valve = new THREE.Group();
  private gauge: THREE.Mesh;
  private peak = 293;
  private peakTail = 293;
  private burnVis = 0;
  private scroll = 0;
  light = new THREE.PointLight(0xff8a3a, 0, 2.4, 1.6);
  cuttable: THREE.Material[] = [];
  private y0 = 0.17;

  constructor(noise: THREE.Data3DTexture) {
    const scratch = T.scratchTex();
    this.hot = glowSteel(scratch);
    this.tail = glowSteel(scratch);
    const steel = std(0xaeb3ba, 0.4, 0.95, { roughnessMap: scratch });
    const dark = std(0x26292f, 0.5, 0.7, { roughnessMap: scratch });
    const black = std(0x131315, 0.65);
    const brass = std(0xd0a654, 0.3, 1);
    this.cuttable = [this.hot.material, this.tail.material];
    const hotT = () => this.hot.uniforms.uTemp.value;
    const tailT = () => this.tail.uniforms.uTemp.value;
    const y0 = this.y0;
    this.group.position.set(0.02, BENCH_Y, -0.04);

    // камера сгорания (ось вдоль x, впуск слева)
    const camber = lathe(
      [[0.0235, 0], [0.026, 0.012], [0.056, 0.055], [0.058, 0.07], [0.058, 0.245], [0.056, 0.26], [0.0305, 0.34]],
      this.hot.material,
      64,
    );
    camber.rotation.z = -Math.PI / 2;
    heatAttr(camber.geometry, (p) => 0.55 + 0.45 * Math.sin(Math.min(1, Math.max(0, p.y / 0.3)) * Math.PI));
    camber.userData.hot = hotT;
    add(this.group, camber, -0.06, y0, 0);
    for (const [x, r] of [[-0.005, 0.0565], [0.195, 0.059]]) {
      const weld = torus(r, 0.0022, this.hot.material, Math.PI * 2, 64);
      weld.rotation.y = Math.PI / 2;
      heatAttr(weld.geometry, () => 0.75);
      weld.userData.hot = hotT;
      add(this.group, weld, x, y0, 0);
    }

    // выхлопная труба с U-образным коленом
    const R = 0.115;
    const x1 = 0.34;
    const pts: THREE.Vector3[] = [];
    for (let x = 0.28; x < x1; x += 0.02) pts.push(new THREE.Vector3(x, y0, 0));
    for (let i = 0; i <= 16; i++) {
      const a = -Math.PI / 2 + (i / 16) * Math.PI;
      pts.push(new THREE.Vector3(x1 + Math.cos(a) * R, y0 + R + Math.sin(a) * R, 0));
    }
    for (let x = x1 - 0.04; x >= -0.5; x -= 0.04) pts.push(new THREE.Vector3(x, y0 + 2 * R, 0));
    const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
    const segs = 200;
    const geo = new THREE.TubeGeometry(curve, segs, 0.03, 40, false);
    const pos = geo.attributes.position;
    const c = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      curve.getPointAt(u, c);
      const k = (0.0305 + 0.0125 * u) / 0.03;
      for (let j = 0; j <= 40; j++) {
        const idx = i * 41 + j;
        p.fromBufferAttribute(pos, idx).sub(c).multiplyScalar(k).add(c);
        pos.setXYZ(idx, p.x, p.y, p.z);
      }
    }
    geo.computeVertexNormals();
    heatAttr(geo, (_, i) => Math.max(0.12, 0.98 - (Math.floor(i / 41) / segs) * 1.05));
    const tailMesh = mesh(geo, this.tail.material);
    tailMesh.userData.hot = tailT;
    this.group.add(tailMesh);
    const lipT = torus(0.043, 0.0022, this.tail.material, Math.PI * 2, 48);
    lipT.rotation.y = Math.PI / 2;
    heatAttr(lipT.geometry, () => 0.14);
    lipT.userData.hot = tailT;
    add(this.group, lipT, pts[pts.length - 1].x, y0 + 2 * R, 0);

    // впускная труба
    const intake = lathe([[0.0335, 0], [0.026, 0.02], [0.0232, 0.05], [0.0232, 0.29]], this.hot.material, 48);
    intake.rotation.z = -Math.PI / 2;
    heatAttr(intake.geometry, (q) => 0.12 + 0.55 * Math.pow(q.y / 0.29, 2));
    intake.userData.hot = hotT;
    add(this.group, intake, -0.35, y0, 0);

    // перемычка и опоры
    add(this.group, box(0.02, 2 * R - 0.085, 0.008, dark), 0.06, y0 + R + 0.009, 0);
    add(this.group, box(0.02, 2 * R - 0.06, 0.008, dark), -0.24, y0 + R + 0.003, 0);
    add(this.group, box(0.6, 0.018, 0.12, dark, 0.004), -0.02, 0.009, 0);
    for (const [x, r] of [[0.11, 0.058], [-0.2, 0.0232]]) {
      add(this.group, box(0.014, y0 - r - 0.012, 0.05, steel, 0.003), x, (y0 - r - 0.012) / 2 + 0.014, 0);
      const saddle = torus(r + 0.0035, 0.0035, dark, Math.PI, 40);
      saddle.rotation.set(0, Math.PI / 2, Math.PI);
      add(this.group, saddle, x, y0, 0);
    }

    // свеча зажигания и провод
    const plug = add(this.group, new THREE.Group(), 0.06, y0 + 0.056, 0.012);
    plug.rotation.x = 0.55;
    add(plug, cyl(0.01, 0.01, 0.012, steel, 6), 0, 0.006, 0);
    add(plug, cyl(0.0065, 0.0065, 0.026, std(0xf2efe6, 0.25), 20), 0, 0.024, 0);
    add(plug, cyl(0.003, 0.003, 0.012, steel), 0, 0.043, 0);
    add(this.group, tube([[0.06, y0 + 0.095, 0.037], [0.11, y0 + 0.07, 0.09], [0.2, 0.06, 0.13], [0.22, 0.03, 0.16]], 0.0038, black, 40));
    const coil = add(this.group, box(0.07, 0.035, 0.05, std(0x1f3f6e, 0.4, 0.3), 0.006), 0.23, 0.018, 0.17);
    add(coil, cyl(0.007, 0.007, 0.008, std(0xc22a1e, 0.35)), 0.015, 0.02, 0);
    clickable(coil, "spark", "Катушка зажигания — искра");
    this.sparkMesh = sphere(0.006, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 6, 10) }));
    this.sparkMesh.visible = false;
    add(this.group, this.sparkMesh, 0.06, y0 + 0.045, 0);
    add(this.group, this.sparkLight, 0.06, y0 + 0.09, 0.05);

    // форсунка, шланг и баллон
    add(this.group, cyl(0.005, 0.005, 0.05, brass), 0.0, y0 - 0.06, 0.012).rotation.x = -0.25;
    add(this.group, cyl(0.009, 0.009, 0.014, brass, 6), 0.0, y0 - 0.087, 0.019);
    add(this.group, tube([[0, y0 - 0.092, 0.02], [-0.04, 0.035, 0.09], [-0.25, 0.028, 0.14], [-0.46, 0.03, 0.02], [-0.56, 0.19, -0.1], [-0.6, 0.3, -0.14]], 0.0062, black, 80));
    const tank = add(this.group, new THREE.Group(), -0.66, 0, -0.16);
    const tankMat = new THREE.MeshPhysicalMaterial({ color: 0xa8231a, roughness: 0.38, metalness: 0.2, clearcoat: 0.6 });
    add(tank, lathe([[0, 0], [0.075, 0], [0.078, 0.015], [0.078, 0.2], [0.07, 0.23], [0.045, 0.248], [0, 0.254]], tankMat, 48));
    add(tank, torus(0.052, 0.005, tankMat), 0, 0.27, 0).rotation.x = Math.PI / 2;
    add(tank, cyl(0.012, 0.012, 0.035, brass), 0, 0.265, 0);
    add(
      tank,
      mesh(new THREE.CylinderGeometry(0.0787, 0.0787, 0.08, 40, 1, true, -1.2, 2.4), std(0xffffff, 0.6, 0, {
        map: T.textCanvas(384, 160, "#e9e4d6", (g) => {
          T.write(g, "ПРОПАН", 192, 62, 64, "#b3261e");
          T.write(g, "огнеопасно · 5 л", 192, 122, 28, "#222", 400);
        }),
      })),
      0, 0.12, 0,
    );
    this.valve.position.set(0.06, 0.3, 0.02);
    tank.add(this.valve);
    const wheel = torus(0.022, 0.0036, std(0x1b1b1e, 0.5));
    wheel.rotation.x = Math.PI / 2;
    this.valve.add(wheel);
    add(this.valve, box(0.042, 0.004, 0.005, black));
    add(this.valve, box(0.005, 0.004, 0.042, black));
    add(tank, cyl(0.004, 0.004, 0.06, brass), 0.035, 0.286, 0.012).rotation.z = Math.PI / 2 - 0.25;
    this.gauge = add(tank, new THREE.Mesh(), -0.035, 0.292, 0.02);
    add(this.gauge, cyl(0.025, 0.025, 0.014, steel)).rotation.x = Math.PI / 2;
    add(this.gauge, mesh(new THREE.CircleGeometry(0.021, 32), std(0xf4f1e8, 0.4)), 0, 0, 0.0075);
    const needle = add(this.gauge, new THREE.Group(), 0, 0, 0.009);
    needle.name = "needle";
    add(needle, box(0.002, 0.017, 0.001, std(0xb3261e, 0.4)), 0, 0.0075, 0);
    clickable(tank, "pipeHelp", "Баллон с пропаном — регулируйте газ ползунком");

    // воздуходувка для пуска
    this.blower.position.set(-0.52, y0, 0);
    this.group.add(this.blower);
    const blue = std(0x1f6fb2, 0.4, 0.2);
    const body = add(this.blower, cyl(0.05, 0.05, 0.08, blue, 40), -0.04, 0, 0);
    body.rotation.z = Math.PI / 2;
    const nozzle = add(this.blower, cyl(0.016, 0.03, 0.09, blue, 32), 0.044, 0, 0);
    nozzle.rotation.z = -Math.PI / 2;
    for (let i = 0; i < 9; i++) add(this.blower, torus(0.045 - i * 0.004, 0.0012, black), -0.081, 0, 0).rotation.y = Math.PI / 2;
    this.fan.position.set(-0.083, 0, 0);
    this.blower.add(this.fan);
    for (let i = 0; i < 5; i++) {
      const bl = add(this.fan, box(0.002, 0.04, 0.013, steel), 0, 0, 0);
      bl.geometry.translate(0, 0.022, 0);
      bl.rotation.x = (i / 5) * Math.PI * 2;
    }
    add(this.blower, box(0.035, y0 - 0.02, 0.035, dark, 0.008), -0.05, -(y0 - 0.02) / 2 - 0.02, 0);
    add(this.blower, box(0.09, 0.016, 0.09, dark, 0.006), -0.05, -y0 + 0.008, 0);
    clickable(this.blower, "blower", "Воздуходувка — продувка при пуске");

    // пламя
    this.intakeFlame = new Volume("plume", noise, 52);
    this.tailFlame = new Volume("plume", noise, 52);
    this.inner = new Volume("chamber", noise, 46);
    for (const [f, x, y, hole, len] of [[this.intakeFlame, -0.352, y0, 0.022, 0.2], [this.tailFlame, -0.51, y0 + 2 * R, 0.033, 0.4]] as const) {
      f.setBox(0.09, len);
      f.u.uHole.value = hole;
      f.mesh.rotation.z = Math.PI / 2;
      f.mesh.position.set(x, y, 0);
      f.colors([0.2, 0.35, 1], [1, 0.42, 0.08], [0.3, 0.5, 1]);
      this.group.add(f.mesh);
    }
    this.inner.setBox(0.055, 0.25);
    this.inner.u.uR.value = 0.055;
    this.inner.u.uH.value = 0.25;
    this.inner.u.uHole.value = 0.02;
    this.inner.mesh.rotation.z = Math.PI / 2;
    this.inner.mesh.position.set(0.2, y0, 0);
    this.inner.colors([0.3, 0.45, 1], [1, 0.45, 0.1]);
    this.group.add(this.inner.mesh);
    add(this.group, this.light, -0.2, y0 + 0.16, 0.14);
  }

  get volumes() {
    return [this.intakeFlame, this.tailFlame, this.inner];
  }

  get temps() {
    return { hot: this.hot.uniforms.uTemp.value, tail: this.tail.uniforms.uTemp.value };
  }

  reset() {
    this.peak = this.peakTail = 293;
  }

  update(sim: PipeSim, dt: number, simDt: number, time: number, xray: boolean) {
    this.peak = Math.max(this.peak, sim.metal);
    this.peakTail = Math.max(this.peakTail, sim.metalTail);
    this.hot.uniforms.uTemp.value = sim.metal;
    this.hot.uniforms.uPeak.value = this.peak;
    this.tail.uniforms.uTemp.value = sim.metalTail * 1.06;
    this.tail.uniforms.uPeak.value = this.peakTail;

    this.burnVis = Math.max(Math.min(1, sim.burnRate / 0.25), this.burnVis * Math.exp(-simDt * 700));
    const b = sim.running ? this.burnVis : 0;
    this.scroll += simDt * 30 + dt * 0.3;
    const rich = Math.min(1, Math.max(0, (sim.gas - 0.6) * 2.2));
    const set = (f: Volume, out: number, len: number) => {
      const k = Math.min(1, Math.max(0, out) / 260);
      f.u.uPower.value = sim.running ? Math.min(1.3, k * 1.1 + b * 0.35) : 0;
      f.u.uLen.value = len * (0.25 + 0.75 * k);
      f.u.uSoot.value = rich * 0.6;
      f.u.uScroll.value = this.scroll;
      f.u.uTime.value = time;
      f.mesh.visible = f.u.uPower.value > 0.01;
    };
    set(this.intakeFlame, sim.vIn, 0.14);
    set(this.tailFlame, sim.vTail, 0.34);
    this.inner.mesh.visible = xray && sim.running;
    this.inner.u.uBurn.value = b;
    this.inner.u.uFront.value = 1 - b * 0.8;
    this.inner.u.uGlow.value = Math.min(1, Math.max(0, (sim.T - 500) / 900));
    this.inner.u.uTime.value = time;
    this.light.intensity = sim.running ? 0.25 + b * 0.9 + Math.max(0, sim.metal - 850) * 0.002 : Math.max(0, sim.metal - 900) * 0.002;

    const spark = sim.spark && Math.floor(time * 26) % 2 === 0;
    this.sparkMesh.visible = spark && xray;
    this.sparkLight.intensity = spark ? 0.12 : 0;
    this.fan.rotation.x += sim.blower ? dt * 38 : 0;
    const target = sim.blower ? -0.47 : -0.56;
    this.blower.position.x += (target - this.blower.position.x) * Math.min(1, dt * 6);
    this.valve.rotation.y = -sim.gas * Math.PI * 3;
    const needle = this.gauge.getObjectByName("needle")!;
    needle.rotation.z = 2.1 - sim.gas * 3.6 + Math.sin(time * 40) * (sim.running ? 0.04 : 0);
    // лёгкая вибрация работающего двигателя
    this.group.position.y = BENCH_Y + (sim.running ? (Math.random() - 0.5) * 0.0007 : 0);
  }
}
