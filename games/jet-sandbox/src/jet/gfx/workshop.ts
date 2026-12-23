import * as THREE from "three";
import type { FuelId } from "../sim/data";
import { FUELS } from "../sim/data";
import { add, box, clickable, cyl, extrude, lathe, mesh, sphere, std, torus, tube } from "./build";
import * as T from "./textures";

export const BENCH_Y = 0.9;

export interface Workshop {
  root: THREE.Group;
  bottles: Record<FuelId, THREE.Group>;
  setDark(k: number): void;
  update(t: number): void;
  setShadows(size: number): void;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Стержень между двумя точками. */
function rod(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) {
  const d = b.clone().sub(a);
  const m = cyl(r, r, d.length(), mat, 12);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  parent.add(m);
  return m;
}

function wrench(L: number, s: number, mat: THREE.Material) {
  const sh = new THREE.Shape();
  const top = L / 2;
  const w = s * 0.55;
  const a = (d: number) => (d * Math.PI) / 180;
  sh.moveTo(-w, -top + s * 0.9);
  sh.lineTo(-w, top - s * 0.9);
  sh.absarc(0, top, s, a(240), a(118), true);
  sh.lineTo(-s * 0.34, top - s * 0.05);
  sh.lineTo(s * 0.34, top - s * 0.05);
  sh.absarc(0, top, s, a(62), a(-60), true);
  sh.lineTo(w, -top + s * 0.9);
  sh.absarc(0, -top, s, a(58), a(122), true);
  const hole = new THREE.Path();
  hole.absarc(0, -top, s * 0.55, 0, Math.PI * 2, false);
  sh.holes.push(hole);
  return extrude(sh, 0.006, mat, 0.0014);
}

export function buildBottle(fuel: FuelId, scratch: THREE.Texture) {
  const g = new THREE.Group();
  const f = FUELS[fuel];
  const bands: Record<FuelId, [string, string, THREE.ColorRepresentation]> = {
    methanol: ["#a3231c", "ЯД · огнеопасно", 0xe9eef0],
    ethanol: ["#1f5f9e", "96% · огнеопасно", 0x6b4a1c],
    isopropanol: ["#2c7a6b", "99% · огнеопасно", 0xdfe6ea],
    acetone: ["#6b3f8f", "растворитель", 0x8e969e],
    petrol: ["#b85a12", "АИ-92 · огнеопасно", 0xb3261e],
  };
  const [band, warn, body] = bands[fuel];
  const metal = fuel === "acetone";
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: body,
    roughness: metal ? 0.34 : fuel === "ethanol" ? 0.08 : 0.42,
    metalness: metal ? 0.9 : 0,
    roughnessMap: metal ? scratch : null,
    clearcoat: 0.5,
    clearcoatRoughness: 0.25,
  });
  g.add(
    lathe(
      [[0, 0], [0.032, 0], [0.036, 0.006], [0.036, 0.128], [0.033, 0.142], [0.018, 0.162], [0.0125, 0.168], [0.0125, 0.186], [0, 0.186]],
      bodyMat,
      40,
    ),
  );
  const label = mesh(
    new THREE.CylinderGeometry(0.0366, 0.0366, 0.072, 40, 1, true, -1.45, 2.9),
    std(0xffffff, 0.75, 0, { map: T.fuelLabel(f.name.toUpperCase(), f.formula, band, warn) }),
  );
  add(g, label, 0, 0.074, 0);
  const cap = add(g, cyl(0.0145, 0.0145, 0.02, std(fuel === "petrol" ? 0x222222 : band, 0.5), 24), 0, 0.195, 0);
  cap.name = "cap";
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    add(cap, box(0.0018, 0.017, 0.0018, cap.material as THREE.Material), Math.cos(a) * 0.0146, 0, Math.sin(a) * 0.0146);
  }
  clickable(g, "bottle:" + fuel, "Налить: " + f.name);
  return g;
}

export function buildWorkshop(): Workshop {
  const root = new THREE.Group();
  const scratch = T.scratchTex();
  const wood = T.woodTex();
  const concrete = T.concreteTex();
  const brick = T.brickTex();

  const steel = std(0xb9bec6, 0.45, 0.95, { roughnessMap: scratch });
  const dark = std(0x2a2d33, 0.55, 0.7, { roughnessMap: scratch });
  const black = std(0x141416, 0.65);
  const woodPlain = std(0xc59a6c, 0.6, 0, { map: wood.map });
  const red = new THREE.MeshPhysicalMaterial({ color: 0xa81f16, roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.2 });
  const copper = std(0xc8814f, 0.32, 1, { roughnessMap: scratch });

  // ---------- пол и стены ----------
  for (const t of [concrete.map, concrete.roughnessMap, concrete.normalMap]) t.repeat.set(3.2, 2.6);
  const floor = mesh(new THREE.PlaneGeometry(8, 6), new THREE.MeshStandardMaterial({ ...concrete, roughness: 1 }), false, true);
  floor.rotation.x = -Math.PI / 2;
  add(root, floor, 0, 0, 1.2);
  for (const t of [brick.map, brick.roughnessMap, brick.normalMap]) t.repeat.set(7, 3.2);
  const wall = mesh(new THREE.PlaneGeometry(7, 3.2), new THREE.MeshStandardMaterial({ ...brick, roughness: 1, color: 0xc9c2bc }), false, true);
  add(root, wall, 0, 1.6, -0.62);
  const plaster = std(0x6f766c, 0.92, 0, { normalMap: concrete.normalMap, normalScale: new THREE.Vector2(0.35, 0.35) });
  for (const [x, ry] of [[-1.95, Math.PI / 2], [2.3, -Math.PI / 2]]) {
    const w = mesh(new THREE.PlaneGeometry(5, 3.2), plaster, false, true);
    w.rotation.y = ry;
    add(root, w, x, 1.6, 1.85);
    const skirting = box(0.03, 0.1, 5, dark);
    add(root, skirting, x + Math.sign(-x) * 0.015, 0.05, 1.85);
  }

  // ---------- верстак ----------
  const benchMat = new THREE.MeshStandardMaterial({ ...wood, roughness: 0.95 });
  add(root, box(2.5, 0.055, 0.86, benchMat, 0.006), 0, BENCH_Y - 0.0275, 0.01);
  add(root, box(2.42, 0.07, 0.025, woodPlain, 0.004), 0, BENCH_Y - 0.09, 0.39);
  for (const x of [-1.16, 1.16]) {
    for (const z of [-0.34, 0.36]) {
      add(root, box(0.05, BENCH_Y - 0.055, 0.05, dark, 0.006), x, (BENCH_Y - 0.055) / 2, z);
      add(root, box(0.09, 0.008, 0.09, dark), x, 0.004, z);
    }
    add(root, box(0.035, 0.035, 0.7, dark, 0.004), x, 0.18, 0.01);
  }
  add(root, box(2.32, 0.025, 0.66, woodPlain, 0.004), 0, 0.21, 0.01);
  // тумба с ящиками
  const cab = add(root, new THREE.Group(), 0.82, 0.58, 0.04);
  add(cab, box(0.56, 0.5, 0.66, std(0x2f4a5a, 0.45, 0.5, { roughnessMap: scratch }), 0.01));
  for (let i = 0; i < 3; i++) {
    add(cab, box(0.52, 0.14, 0.012, std(0x38586a, 0.4, 0.5, { roughnessMap: scratch }), 0.004), 0, 0.16 - i * 0.16, 0.336);
    add(cab, box(0.18, 0.018, 0.018, steel, 0.006), 0, 0.2 - i * 0.16, 0.352);
  }
  // коробки на нижней полке
  const cardboard = std(0xa57c4e, 0.9);
  for (const [x, w, h] of [[-0.8, 0.36, 0.22], [-0.36, 0.3, 0.16], [0.08, 0.4, 0.28]]) {
    const b = add(root, box(w, h, 0.4, cardboard, 0.008), x, 0.225 + h / 2, 0.02);
    b.rotation.y = T.range(-0.08, 0.08);
    add(b, box(0.07, h * 0.42, 0.002, std(0xc9b186, 0.5)), 0, h * 0.29, 0.201);
  }

  // ---------- перфопанель с инструментами ----------
  const peg = T.pegboardTex();
  peg.repeat.set(4, 2);
  add(root, box(1.42, 0.68, 0.016, std(0xffffff, 0.75, 0, { map: peg })), -0.34, 1.42, -0.605);
  for (const y of [1.765, 1.075]) add(root, box(1.45, 0.025, 0.025, woodPlain, 0.004), -0.34, y, -0.597);
  const zT = -0.58;
  const hook = (x: number, y: number) => rod(root, V(x, y, -0.6), V(x, y + 0.004, zT + 0.008), 0.0028, steel);

  // молоток
  const hammer = add(root, new THREE.Group(), -0.93, 1.4, zT);
  add(hammer, lathe([[0, -0.17], [0.016, -0.168], [0.018, -0.12], [0.0115, -0.02], [0.013, 0.12], [0, 0.125]], woodPlain, 20));
  add(hammer, box(0.075, 0.034, 0.03, dark, 0.006), 0.012, 0.135, 0);
  add(hammer, cyl(0.018, 0.018, 0.02, steel), 0.056, 0.135, 0).rotation.z = Math.PI / 2;
  add(hammer, tube([[-0.02, 0.14, 0], [-0.05, 0.136, 0], [-0.075, 0.115, 0]], 0.008, dark, 16));
  hook(-0.93, 1.5);
  // гаечные ключи
  [0.25, 0.215, 0.185, 0.16].forEach((L, i) => {
    add(root, wrench(L, 0.026 - i * 0.0028, steel), -0.77 + i * 0.075, 1.56 - L / 2, zT);
    hook(-0.77 + i * 0.075, 1.57);
  });
  // отвёртки
  [0xd9a21b, 0xb3261e, 0x1f5f9e, 0x2c7a4b].forEach((c, i) => {
    const s = add(root, new THREE.Group(), -0.44 + i * 0.065, 1.55, zT + 0.008);
    const grip = std(c, 0.35);
    add(s, lathe([[0, -0.045], [0.011, -0.043], [0.016, -0.02], [0.0135, 0.035], [0.015, 0.045], [0, 0.05]], grip, 12));
    add(s, cyl(0.008, 0.008, 0.012, black, 16), 0, -0.05, 0);
    add(s, cyl(0.0035, 0.0035, 0.11 - i * 0.012, steel, 10), 0, -0.11 + i * 0.006, 0);
    add(root, box(0.04, 0.006, 0.02, dark), -0.44 + i * 0.065, 1.505, zT - 0.008);
  });
  // пассатижи
  const pliers = add(root, new THREE.Group(), -0.09, 1.45, zT);
  for (const s of [-1, 1]) {
    add(pliers, tube([[s * 0.004, 0, s * 0.003], [s * 0.02, -0.045, s * 0.003], [s * 0.027, -0.12, 0]], 0.008, red, 20));
    add(pliers, tube([[s * 0.004, 0, -s * 0.003], [-s * 0.011, 0.035, -s * 0.003], [-s * 0.004, 0.08, 0]], 0.0055, dark, 16));
  }
  add(pliers, cyl(0.011, 0.011, 0.014, steel), 0, 0, 0).rotation.x = Math.PI / 2;
  hook(-0.09, 1.54);
  // ножовка
  const blade = new THREE.Shape();
  blade.moveTo(0, 0);
  for (let i = 0; i < 40; i++) {
    blade.lineTo((i + 0.5) * 0.0092, -0.008);
    blade.lineTo((i + 1) * 0.0092, 0);
  }
  blade.lineTo(0.368, 0.035);
  blade.lineTo(0, 0.085);
  const saw = add(root, new THREE.Group(), 0.04, 1.23, zT);
  add(saw, extrude(blade, 0.0015, steel, 0));
  const grip = new THREE.Shape();
  grip.moveTo(-0.09, -0.01);
  grip.lineTo(0.02, 0);
  grip.lineTo(0.02, 0.095);
  grip.lineTo(-0.075, 0.12);
  grip.quadraticCurveTo(-0.11, 0.06, -0.09, -0.01);
  const gh = new THREE.Path();
  gh.absellipse(-0.04, 0.055, 0.028, 0.038, 0, Math.PI * 2, false, -0.25);
  grip.holes.push(gh);
  add(saw, extrude(grip, 0.022, woodPlain, 0.004));
  // рулетка и моток проволоки
  const tape = add(root, new THREE.Group(), 0.14, 1.6, zT + 0.006);
  add(tape, box(0.08, 0.075, 0.035, std(0xe2b43c, 0.35), 0.02));
  add(tape, cyl(0.026, 0.026, 0.038, black), 0, 0, 0).rotation.x = Math.PI / 2;
  hook(0.14, 1.65);
  const coil = add(root, new THREE.Group(), 0.29, 1.53, zT);
  for (let i = 0; i < 7; i++) add(coil, torus(0.055 + T.range(-0.004, 0.004), 0.0022, copper), T.range(-0.004, 0.004), T.range(-0.004, 0.004), i * 0.003 - 0.008);
  hook(0.29, 1.58);

  // ---------- полки ----------
  for (const y of [1.33, 1.66]) {
    add(root, box(0.9, 0.022, 0.17, woodPlain, 0.004), 0.93, y, -0.53);
    for (const x of [0.55, 1.31]) {
      rod(root, V(x, y - 0.012, -0.47), V(x, y - 0.12, -0.61), 0.006, dark);
      rod(root, V(x, y - 0.012, -0.61), V(x, y - 0.13, -0.61), 0.006, dark);
    }
  }
  const glassy = new THREE.MeshPhysicalMaterial({ color: 0xcfe3e0, roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false });
  const screwGeo = new THREE.CylinderGeometry(0.0022, 0.001, 0.026, 6);
  [[0.6, 1.341], [0.71, 1.341], [0.82, 1.341]].forEach(([x, y], j) => {
    const n = 90;
    const screws = new THREE.InstancedMesh(screwGeo, j === 1 ? copper : steel, n);
    const m = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const a = T.rnd() * 6.3;
      const r = Math.sqrt(T.rnd()) * 0.032;
      m.position.set(Math.cos(a) * r, 0.006 + T.rnd() * (0.035 + j * 0.012), Math.sin(a) * r);
      m.rotation.set(T.range(-1.5, 1.5), 0, T.range(-1.5, 1.5));
      m.updateMatrix();
      screws.setMatrixAt(i, m.matrix);
    }
    screws.castShadow = true;
    add(root, screws, x, y, -0.53);
    add(root, lathe([[0, 0], [0.038, 0], [0.042, 0.005], [0.042, 0.095], [0.034, 0.108], [0.034, 0.118]], glassy, 32), x, y, -0.53);
    add(root, cyl(0.037, 0.037, 0.016, std(0xc7a24a, 0.35, 0.85)), x, y + 0.124, -0.53);
  });
  const paint = (x: number, y: number, c: number, label: string) => {
    add(root, cyl(0.058, 0.058, 0.12, steel), x, y + 0.06, -0.53);
    add(
      root,
      mesh(
        new THREE.CylinderGeometry(0.0587, 0.0587, 0.085, 32, 1, true, -1.6, 3.2),
        std(0xffffff, 0.7, 0, {
          map: T.textCanvas(256, 128, "#e8e2d2", (g) => {
            g.fillStyle = "#" + c.toString(16).padStart(6, "0");
            g.fillRect(0, 0, 256, 50);
            T.write(g, label, 128, 84, 36, "#222");
          }),
        }),
      ),
      x, y + 0.058, -0.53,
    );
    for (const h of [0.004, 0.118]) add(root, torus(0.058, 0.0035, steel), x, y + h, -0.53).rotation.x = Math.PI / 2;
  };
  paint(0.98, 1.341, 0x2e6da4, "ЭМАЛЬ");
  paint(1.12, 1.341, 0x9a3b2e, "ГРУНТ");
  paint(0.62, 1.671, 0x4d7a33, "КРАСКА");
  const crate = add(root, box(0.26, 0.11, 0.14, cardboard, 0.006), 0.86, 1.727, -0.53);
  add(
    crate,
    mesh(new THREE.PlaneGeometry(0.15, 0.06), std(0xffffff, 0.8, 0, { map: T.textCanvas(256, 100, "#eee6d0", (g) => T.write(g, "МЕТИЗЫ", 128, 52, 48, "#222")) })),
    0, 0, 0.0705,
  );
  add(root, cyl(0.036, 0.036, 0.15, std(0x565c66, 0.4, 0.9, { roughnessMap: scratch })), 1.12, 1.746, -0.53);
  add(root, lathe([[0, 0], [0.04, 0], [0.04, 0.09], [0.012, 0.125], [0.006, 0.17], [0, 0.17]], std(0x2c7a4b, 0.3, 0.4), 24), 1.26, 1.671, -0.53);

  // ---------- настольная лампа ----------
  const lampBase = V(-0.86, BENCH_Y, -0.25);
  const elbow = V(-0.96, 1.46, -0.26);
  const head = V(-0.62, 1.66, 0.04);
  const lampMat = new THREE.MeshPhysicalMaterial({ color: 0x1f4d43, roughness: 0.35, metalness: 0.5, clearcoat: 0.6 });
  add(root, cyl(0.085, 0.095, 0.026, lampMat, 40), lampBase.x, BENCH_Y + 0.013, lampBase.z);
  for (const o of [-0.014, 0.014]) {
    rod(root, lampBase.clone().add(V(0, 0.03, o)), elbow.clone().add(V(0, 0, o)), 0.006, lampMat);
    rod(root, elbow.clone().add(V(0, 0, o)), head.clone().add(V(-0.06, 0.03, o)), 0.006, lampMat);
  }
  for (const p of [lampBase.clone().add(V(0, 0.035, 0)), elbow]) add(root, sphere(0.022, dark), p.x, p.y, p.z);
  const shade = add(root, new THREE.Group(), head.x, head.y, head.z);
  const aim = V(0.02, BENCH_Y + 0.02, 0.06);
  const dir = aim.clone().sub(head).normalize();
  shade.quaternion.setFromUnitVectors(V(0, -1, 0), dir);
  const shadeMat = lampMat.clone();
  shadeMat.side = THREE.DoubleSide;
  add(shade, lathe([[0.02, 0.075], [0.034, 0.068], [0.05, 0.035], [0.082, -0.03]], shadeMat, 40));
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff2d8, emissive: 0xffd9a0, emissiveIntensity: 4 });
  add(shade, sphere(0.028, bulbMat), 0, 0.008, 0);
  rod(root, head.clone().add(V(-0.06, 0.03, 0)), head.clone().addScaledVector(dir, -0.07), 0.009, dark);

  // ---------- тиски ----------
  const vise = add(root, new THREE.Group(), -1.02, BENCH_Y, 0.3);
  const viseMat = std(0x2d4f7c, 0.45, 0.75, { roughnessMap: scratch });
  add(vise, cyl(0.065, 0.075, 0.035, viseMat), 0, 0.018, 0);
  add(vise, box(0.19, 0.045, 0.07, viseMat, 0.012), 0.015, 0.055, 0);
  for (const x of [-0.055, 0.035]) {
    add(vise, box(0.035, 0.085, 0.11, viseMat, 0.01), x, 0.11, 0);
    add(vise, box(0.008, 0.028, 0.11, steel), x + (x < 0 ? 0.021 : -0.021), 0.14, 0);
  }
  add(vise, cyl(0.014, 0.014, 0.13, steel), 0.11, 0.075, 0).rotation.z = Math.PI / 2;
  for (let i = 0; i < 12; i++) add(vise, torus(0.0145, 0.0018, dark), 0.062 + i * 0.007, 0.075, 0).rotation.y = Math.PI / 2;
  add(vise, cyl(0.022, 0.022, 0.025, viseMat), 0.182, 0.075, 0).rotation.z = Math.PI / 2;
  rod(vise, V(0.186, 0.13, 0.02), V(0.186, 0.02, -0.01), 0.006, steel);
  add(vise, sphere(0.01, steel), 0.186, 0.133, 0.021);
  add(vise, sphere(0.01, steel), 0.186, 0.017, -0.011);

  // ---------- мелочи на верстаке ----------
  const book = add(root, new THREE.Group(), -0.52, BENCH_Y, 0.25);
  book.rotation.y = 0.28;
  add(book, box(0.165, 0.012, 0.225, std(0x5a2f22, 0.6), 0.003), 0, 0.006, 0);
  const page = mesh(new THREE.PlaneGeometry(0.155, 0.212), std(0xffffff, 0.9, 0, { map: T.notebookTex() }), false, true);
  page.rotation.x = -Math.PI / 2;
  add(book, page, 0.002, 0.0123, 0);
  const pencil = add(root, new THREE.Group(), -0.38, BENCH_Y + 0.0045, 0.27);
  pencil.rotation.set(Math.PI / 2, 0, 0.5);
  add(pencil, cyl(0.0042, 0.0042, 0.15, std(0xd9a21b, 0.4), 6));
  add(pencil, cyl(0.0042, 0.0004, 0.018, woodPlain, 6), 0, -0.084, 0);
  add(pencil, cyl(0.0044, 0.0044, 0.012, std(0xd9817a, 0.7), 12), 0, 0.081, 0);
  const matches = add(root, new THREE.Group(), -0.29, BENCH_Y + 0.009, 0.31);
  matches.rotation.y = -0.4;
  add(
    matches,
    box(0.053, 0.017, 0.037, [black, black, std(0xffffff, 0.8, 0, { map: T.textCanvas(256, 180, "#d9c27a", (g) => { T.write(g, "СПИЧКИ", 128, 70, 50, "#7a1f16"); T.write(g, "ГОСТ 1820", 128, 128, 26, "#333", 400); }) }), black, black, black]),
  );
  const ruler = box(0.32, 0.0025, 0.032, std(0xffffff, 0.45, 0.2, { map: T.rulerTex(30) }));
  add(root, ruler, 0.14, BENCH_Y + 0.0015, 0.34).rotation.y = -0.07;
  const gog = add(root, new THREE.Group(), 0.47, BENCH_Y + 0.028, 0.29);
  gog.rotation.y = -0.35;
  const lens = new THREE.MeshPhysicalMaterial({ color: 0xbfe6ff, roughness: 0.03, transparent: true, opacity: 0.3, clearcoat: 1, depthWrite: false });
  for (const x of [-0.034, 0.034]) {
    add(gog, torus(0.028, 0.006, black), x, 0, 0);
    add(gog, mesh(new THREE.CircleGeometry(0.028, 32), lens, false, false), x, 0, 0);
  }
  add(gog, tube([[-0.062, 0, 0], [-0.075, -0.01, -0.07], [0, -0.022, -0.11], [0.075, -0.01, -0.07], [0.062, 0, 0]], 0.0045, red, 40));
  add(gog, box(0.012, 0.007, 0.006, black), 0, 0.004, 0);

  // ---------- огнетушитель, плакаты, канистра ----------
  const ext = add(root, new THREE.Group(), 1.52, 0.98, -0.53);
  add(ext, lathe([[0, -0.22], [0.07, -0.22], [0.075, -0.2], [0.075, 0.15], [0.06, 0.19], [0.022, 0.21], [0, 0.21]], red, 40));
  add(ext, mesh(new THREE.CylinderGeometry(0.0757, 0.0757, 0.17, 32, 1, true, -1.3, 2.6), std(0xffffff, 0.6, 0, {
    map: T.textCanvas(384, 300, "#f0ece0", (g) => {
      T.write(g, "ОП-4", 192, 80, 92, "#b3261e");
      T.write(g, "ОГНЕТУШИТЕЛЬ", 192, 170, 38, "#222", 600, 360);
      T.write(g, "порошковый", 192, 224, 30, "#444", 400);
    }),
  })), 0, 0, 0);
  add(ext, cyl(0.02, 0.02, 0.05, dark), 0, 0.23, 0);
  add(ext, box(0.1, 0.012, 0.022, black, 0.004), 0.03, 0.27, 0);
  add(ext, box(0.08, 0.01, 0.018, black, 0.004), 0.03, 0.245, 0);
  add(ext, tube([[-0.02, 0.23, 0], [-0.1, 0.22, 0.02], [-0.11, 0.08, 0.05], [-0.085, -0.05, 0.05]], 0.009, black, 40));
  add(ext, cyl(0.015, 0.009, 0.06, black), -0.083, -0.08, 0.05);
  add(ext, box(0.17, 0.025, 0.01, dark), 0, 0.06, -0.078);

  const poster = (map: THREE.Texture, w: number, h: number, x: number, y: number, tilt: number) => {
    const p = mesh(new THREE.PlaneGeometry(w, h), std(0xffffff, 0.85, 0, { map }), false, true);
    p.rotation.z = tilt;
    add(root, p, x, y, -0.612);
    for (const [dx, dy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) add(p, sphere(0.007, red), dx * (w / 2 - 0.018), dy * (h / 2 - 0.018), 0.004);
  };
  poster(T.safetyPoster(), 0.36, 0.506, -1.36, 1.45, 0.025);
  poster(T.blueprint(), 0.62, 0.446, -0.02, 2.1, -0.015);

  // окно с вечерним городом
  const win = add(root, new THREE.Group(), -1.945, 1.55, 0.35);
  win.rotation.y = Math.PI / 2;
  const skyMat = new THREE.MeshBasicMaterial({ map: T.skyTex(), color: 0xffffff });
  add(win, mesh(new THREE.PlaneGeometry(0.9, 0.8), skyMat, false, false), 0, 0, 0.002);
  const frame = std(0xd8d2c4, 0.55);
  for (const [w, h, x, y] of [[0.98, 0.05, 0, 0.42], [0.98, 0.05, 0, -0.42], [0.05, 0.86, -0.47, 0], [0.05, 0.86, 0.47, 0], [0.025, 0.8, 0, 0], [0.9, 0.025, 0, 0.08]]) {
    add(win, box(w, h, 0.045, frame, 0.006), x, y, 0.022);
  }
  add(win, box(1.08, 0.035, 0.12, frame, 0.008), 0, -0.46, 0.06);
  add(win, lathe([[0, 0], [0.035, 0], [0.046, 0.075], [0.05, 0.08], [0, 0.08]], std(0xb35a34, 0.8), 24), 0.28, -0.442, 0.07);
  for (let i = 0; i < 16; i++) {
    const leaf = add(win, sphere(0.032, std(new THREE.Color().setHSL(0.3, 0.45, T.range(0.18, 0.32)), 0.55)), 0.28 + T.range(-0.05, 0.05), -0.33 + T.range(-0.03, 0.08), 0.07 + T.range(-0.03, 0.03));
    leaf.scale.set(1, 0.25, 0.55);
    leaf.rotation.set(T.range(-1, 1), T.range(0, 3), T.range(-1, 1));
  }

  const can = add(root, new THREE.Group(), 1.62, 0, 0.18);
  can.rotation.y = -0.5;
  const canMat = std(0x4a5c33, 0.45, 0.6, { roughnessMap: scratch });
  add(can, box(0.3, 0.38, 0.15, canMat, 0.035), 0, 0.2, 0);
  for (const z of [-0.078, 0.078]) {
    rod(can, V(-0.11, 0.07, z), V(0.11, 0.32, z), 0.009, canMat);
    rod(can, V(0.11, 0.07, z), V(-0.11, 0.32, z), 0.009, canMat);
  }
  add(can, tube([[-0.08, 0.39, 0], [-0.07, 0.43, 0], [0.04, 0.43, 0], [0.05, 0.39, 0]], 0.012, canMat, 24));
  add(can, cyl(0.022, 0.022, 0.04, dark), 0.11, 0.41, 0);

  // ---------- бутыли с топливом ----------
  const tray = add(root, box(0.5, 0.012, 0.13, std(0x33363c, 0.5, 0.7, { roughnessMap: scratch }), 0.005), 0.8, BENCH_Y + 0.006, -0.3);
  tray.receiveShadow = true;
  const bottles = {} as Record<FuelId, THREE.Group>;
  (["methanol", "ethanol", "isopropanol", "acetone", "petrol"] as FuelId[]).forEach((id, i) => {
    const b = buildBottle(id, scratch);
    b.rotation.y = -0.12;
    bottles[id] = add(root, b, 0.61 + i * 0.095, BENCH_Y + 0.012, -0.3);
  });

  // ---------- свет ----------
  const hemi = new THREE.HemisphereLight(0x9fb0d0, 0x3b2c20, 0.5);
  root.add(hemi);
  const lamp = new THREE.SpotLight(0xffd4a0, 2.7, 5, 0.78, 0.65, 1.6);
  lamp.position.copy(head).addScaledVector(dir, 0.03);
  lamp.target.position.copy(aim);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -0.00015;
  lamp.shadow.normalBias = 0.0025;
  lamp.shadow.camera.near = 0.06;
  lamp.shadow.camera.far = 3;
  root.add(lamp, lamp.target);
  const fill = new THREE.DirectionalLight(0xcdd9ff, 0.45);
  fill.position.set(1.4, 2.1, 1.7);
  fill.target.position.set(0, BENCH_Y, 0);
  root.add(fill, fill.target);
  const moon = new THREE.DirectionalLight(0x7f95e8, 0.5);
  moon.position.set(-2.2, 1.9, 0.6);
  moon.target.position.set(0, 0.9, 0);
  root.add(moon, moon.target);
  const ceiling = new THREE.PointLight(0xffe7c8, 1.15, 7, 1.6);
  ceiling.position.set(0.55, 2.35, 0.75);
  root.add(ceiling);

  // ---------- пылинки в свете лампы ----------
  const N = 420;
  const dp = new Float32Array(N * 3);
  const base = new Float32Array(N * 3);
  const side = V(0, 0, 1).cross(dir).normalize();
  const up = side.clone().cross(dir);
  for (let i = 0; i < N; i++) {
    const t = T.range(0.1, 0.95);
    const r = Math.sqrt(T.rnd()) * (0.05 + t * 0.5);
    const a = T.rnd() * 6.3;
    const p = head.clone().addScaledVector(dir, t).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
    base.set([p.x, p.y, p.z], i * 3);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dp, 3));
  const dustMat = new THREE.PointsMaterial({ size: 0.0028, map: T.softDot(), color: 0xffe2b8, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  root.add(dust);

  const lights: [THREE.Light, number][] = [[hemi, 0.5], [lamp, 2.7], [fill, 0.45], [moon, 0.5], [ceiling, 1.15]];
  const floorLevel = [0.04, 0, 0.012, 0.16, 0];

  return {
    root,
    bottles,
    setDark(k) {
      lights.forEach(([l, v], i) => (l.intensity = v * (1 - k * (1 - floorLevel[i]))));
      bulbMat.emissiveIntensity = 4 * (1 - k);
      skyMat.color.setScalar(1 - k * 0.72);
      dustMat.opacity = 0.45 * (1 - k);
    },
    setShadows(size) {
      lamp.shadow.mapSize.set(size || 512, size || 512);
      lamp.shadow.map?.dispose();
      lamp.shadow.map = null;
      lamp.castShadow = size > 0;
    },
    update(t) {
      for (let i = 0; i < N; i++) {
        const k = i * 3;
        dp[k] = base[k] + Math.sin(t * 0.13 + i) * 0.02;
        dp[k + 1] = base[k + 1] + Math.sin(t * 0.09 + i * 2.7) * 0.025;
        dp[k + 2] = base[k + 2] + Math.cos(t * 0.11 + i * 1.3) * 0.02;
      }
      dustGeo.attributes.position.needsUpdate = true;
    },
  };
}
