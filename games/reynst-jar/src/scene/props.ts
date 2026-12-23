import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { scratchTexture, tagTexture, wallTexture, woodTextures } from "./textures";

/** высота, на которой стоит донце банки */
export const BASE_Y = 0.46;

type Mat = THREE.MeshStandardMaterial;
const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  return o;
}

export interface Pick {
  obj: THREE.Object3D;
  label: string;
  action: string;
}

/** Мастерская: стена, верстак, стенд с тензобалкой, приборы и расходники. */
export class Props {
  group = new THREE.Group();
  picks: Pick[] = [];
  platform = new THREE.Group();
  valve!: THREE.Object3D;
  private screen!: CanvasRenderingContext2D;
  private screenTex!: THREE.CanvasTexture;
  pyro = new THREE.Group();
  laser!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  dot!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  strobeFace!: THREE.MeshStandardMaterial;
  private clamps: THREE.Group[] = [];
  gasHose: THREE.Mesh;
  airHose: THREE.Mesh;
  private wires: THREE.Mesh[] = [];
  private beads: THREE.Mesh[] = [];
  private brass: Mat;
  sensors = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  constructor(dot: THREE.Texture) {
    const g = this.group;
    const scr = scratchTexture(31, 150, 260);
    const wood = woodTextures();
    const steel = std({ color: 0x9aa09f, metalness: 0.95, roughness: 0.62, roughnessMap: scr });
    const alu = std({ color: 0xc6cbcc, metalness: 1, roughness: 0.5, roughnessMap: scratchTexture(8, 140, 420, 0.95) });
    const dark = std({ color: 0x1d2220, metalness: 0.3, roughness: 0.6 });
    const enamel = std({ color: 0x8fa39a, metalness: 0.15, roughness: 0.45, roughnessMap: scr });
    const rubber = std({ color: 0x16181a, roughness: 0.85 });
    this.brass = std({ color: 0xc79a45, metalness: 1, roughness: 0.32 });

    // стена и верстак
    const wall = mesh(new THREE.PlaneGeometry(20, 10), std({ map: wallTexture(), roughness: 0.82 }), 0, 3.4, -3.4);
    wall.castShadow = false;
    g.add(wall);
    const bench = mesh(
      new RoundedBoxGeometry(11.4, 0.42, 6, 2, 0.05),
      std({ map: wood.map, roughnessMap: wood.rough, bumpMap: wood.rough, bumpScale: 0.6, roughness: 1 }),
      0, -0.21, -0.1,
    );
    g.add(bench);
    // полка с инструментом на стене
    const rail = mesh(new THREE.BoxGeometry(6.6, 0.09, 0.07), steel, 0.4, 3.05, -3.3);
    g.add(rail);
    const hang = (x: number, parts: THREE.Mesh[]) => {
      const t = new THREE.Group();
      t.add(...parts);
      t.position.set(x, 3.02, -3.24);
      t.rotation.z = (x % 0.7) * 0.05;
      g.add(t);
    };
    const wrench = (x: number, l: number) => {
      const jaw = new THREE.TorusGeometry(0.09 * l, 0.045 * l, 8, 18, 4.6);
      const a = mesh(jaw, steel, 0, -0.1, 0);
      a.rotation.z = 2.4;
      hang(x, [a, mesh(new RoundedBoxGeometry(0.07 * l, 0.85 * l, 0.035, 2, 0.015), steel, 0, -0.1 - 0.5 * l, 0), mesh(new THREE.TorusGeometry(0.075 * l, 0.035 * l, 8, 18), steel, 0, -0.13 - 0.98 * l, 0)]);
    };
    [1.25, 1.05, 0.88, 0.74].forEach((l, i) => wrench(-2.3 + i * 0.42, l));
    const redPl = std({ color: 0xa63a22, roughness: 0.4 });
    const ylPl = std({ color: 0xc99a2a, roughness: 0.4 });
    [redPl, ylPl, redPl].forEach((m, i) =>
      hang(-0.2 + i * 0.36, [mesh(new THREE.CapsuleGeometry(0.06, 0.24, 6, 14), m, 0, -0.2, 0), mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.62, 10), steel, 0, -0.66, 0)]),
    );
    hang(1.55, [mesh(new RoundedBoxGeometry(0.5, 0.17, 0.17, 2, 0.03), steel, 0, -0.12, 0), mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.05, 12), std({ color: 0x8a5a30, roughness: 0.7 }), 0, -0.6, 0)]);
    const coil = mesh(new THREE.TorusGeometry(0.33, 0.055, 10, 40), rubber, 2.55, 2.66, -3.25);
    const coil2 = mesh(new THREE.TorusGeometry(0.31, 0.05, 10, 40), rubber, 2.58, 2.62, -3.17);
    g.add(coil, coil2);

    // --- стенд: плита, тензобалка с вырезом «гантель», платформа
    const plate = mesh(new RoundedBoxGeometry(2.1, 0.09, 1.25, 3, 0.03), enamel, 0, 0.045, 0);
    g.add(plate);
    for (const [x, z] of [[-0.95, -0.52], [0.95, -0.52], [-0.95, 0.52], [0.95, 0.52]])
      g.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 6), steel, x, 0.1, z));
    const sh = new THREE.Shape();
    sh.moveTo(-0.6, -0.1);
    sh.lineTo(0.6, -0.1);
    sh.lineTo(0.6, 0.1);
    sh.lineTo(-0.6, 0.1);
    for (const x of [-0.12, 0.12]) {
      const h = new THREE.Path();
      h.absarc(x, 0, 0.068, 0, Math.PI * 2, true);
      sh.holes.push(h);
    }
    const slot = new THREE.Path();
    slot.moveTo(-0.055, -0.022);
    slot.lineTo(-0.055, 0.022);
    slot.lineTo(0.055, 0.022);
    slot.lineTo(0.055, -0.022);
    sh.holes.push(slot);
    const beam = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.24, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 24 }), alu, 0, 0.24, 0.24);
    g.add(beam);
    g.add(mesh(new THREE.BoxGeometry(0.26, 0.06, 0.26), steel, -0.46, 0.115, 0.36));
    const gauge = std({ color: 0xb87333, roughness: 0.4, metalness: 0.2 });
    g.add(mesh(new THREE.BoxGeometry(0.13, 0.006, 0.12), gauge, -0.12, 0.353, 0.36), mesh(new THREE.BoxGeometry(0.13, 0.006, 0.12), gauge, 0.12, 0.353, 0.36));
    [0xb02a20, 0x111111, 0x2f7d3c, 0xd8d8d0].forEach((c, i) => {
      const cu = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.14, 0.36, 0.33 + i * 0.02), new THREE.Vector3(-0.5, 0.38, 0.5 + i * 0.015), new THREE.Vector3(-0.85, 0.16, 0.44 + i * 0.012), new THREE.Vector3(-1.35, 0.12, 0.16 + i * 0.012)]);
      g.add(mesh(new THREE.TubeGeometry(cu, 24, 0.008, 6), std({ color: c, roughness: 0.6 })));
    });
    const p = this.platform;
    p.add(mesh(new THREE.BoxGeometry(0.2, 0.05, 0.6), steel, 0.44, 0.365, 0.2));
    p.add(mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.05, 48), steel, 0, BASE_Y - 0.045, 0));
    p.add(mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.018, 48), rubber, 0, BASE_Y - 0.012, 0));
    for (let i = 0; i < 3; i++) {
      const c = new THREE.Group();
      c.add(mesh(new RoundedBoxGeometry(0.09, 0.26, 0.035, 2, 0.01), steel, 0, 0.1, 0.035));
      const s = mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.16, 10), this.brass, 0, 0.17, 0.05);
      s.rotation.x = Math.PI / 2;
      c.add(s);
      const kn = mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.035, 14), dark, 0, 0.17, 0.14);
      kn.rotation.x = Math.PI / 2;
      c.add(kn);
      this.clamps.push(c);
      p.add(c);
    }
    g.add(p);

    // --- индикатор стенда
    const box = new THREE.Group();
    box.add(mesh(new RoundedBoxGeometry(0.98, 0.56, 0.42, 3, 0.045), enamel, 0, 0.28, 0));
    const cv = document.createElement("canvas");
    cv.width = 384;
    cv.height = 160;
    this.screen = cv.getContext("2d")!;
    this.screenTex = new THREE.CanvasTexture(cv);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const face = mesh(new THREE.PlaneGeometry(0.8, 0.333), new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }), 0, 0.34, 0.2125);
    face.castShadow = false;
    box.add(face);
    for (let i = 0; i < 3; i++) {
      const k = mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.045, 16), dark, -0.3 + i * 0.13, 0.095, 0.22);
      k.rotation.x = Math.PI / 2;
      box.add(k);
    }
    box.position.set(-1.5, 0, 0.14);
    box.rotation.y = 0.46;
    box.scale.setScalar(0.82);
    g.add(box);

    // --- пирометр на штативе
    const py = this.pyro;
    const gun = new THREE.Group();
    const bodyP = mesh(new THREE.CapsuleGeometry(0.1, 0.32, 8, 18), ylPl, 0.22, 0, 0);
    bodyP.rotation.z = Math.PI / 2;
    const nose = mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.09, 20), dark, -0.05, 0, 0);
    nose.rotation.z = Math.PI / 2;
    const grip = mesh(new RoundedBoxGeometry(0.11, 0.34, 0.1, 3, 0.03), dark, 0.3, -0.22, 0);
    grip.rotation.z = -0.25;
    gun.add(bodyP, nose, grip);
    py.add(gun);
    const rod = mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.4, 12), steel, 1.62, 1.2, -0.28);
    g.add(rod, mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.05, 28), dark, 1.62, 0.025, -0.28));
    py.position.set(1.3, 1, -0.24);
    g.add(py);
    this.laser = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1, 6).rotateZ(Math.PI / 2).translate(-0.5, 0, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.05, 0.04), transparent: true, opacity: 0.28, depthWrite: false }));
    this.dot = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.075), new THREE.MeshBasicMaterial({ map: dot, alphaMap: dot, color: new THREE.Color(6, 0.3, 0.25), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.dot.renderOrder = 12;
    g.add(this.laser, this.dot);

    // --- стробоскоп
    const lamp = new THREE.Group();
    const can = mesh(new THREE.CylinderGeometry(0.2, 0.13, 0.3, 28), dark);
    can.rotation.z = -Math.PI / 2;
    this.strobeFace = std({ color: 0xdfe6ea, emissive: 0xdfeaff, emissiveIntensity: 0, roughness: 0.2 });
    const glass = mesh(new THREE.CircleGeometry(0.18, 28), this.strobeFace, 0.152, 0, 0);
    glass.rotation.y = Math.PI / 2;
    lamp.add(can, glass);
    lamp.position.set(-1.72, 1.62, -0.5);
    lamp.rotation.y = -0.28;
    lamp.rotation.z = -0.12;
    g.add(lamp, mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 12), steel, -1.76, 0.8, -0.5), mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.05, 28), dark, -1.76, 0.025, -0.5));

    // --- баллон бутана с вентилем
    const gas = new THREE.Group();
    gas.add(mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.86, 36), std({ color: 0x2c5d8a, metalness: 0.4, roughness: 0.38, roughnessMap: scr }), 0, 0.46, 0));
    const dome = mesh(new THREE.SphereGeometry(0.27, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), std({ color: 0xb9bdbb, metalness: 0.9, roughness: 0.4 }), 0, 0.89, 0);
    dome.scale.y = 0.45;
    gas.add(dome, mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.2, 14), this.brass, 0, 1.08, 0));
    const tag = mesh(new THREE.CylinderGeometry(0.274, 0.274, 0.38, 36, 1, true, -0.75, 1.5), std({ map: tagTexture(["БУТАН", "огнеопасно"], "#e4dfc9", "#23405c"), roughness: 0.6 }), 0, 0.5, 0);
    gas.add(tag);
    const v = new THREE.Group();
    const wheel = mesh(new THREE.TorusGeometry(0.085, 0.02, 10, 28), redPl);
    wheel.rotation.x = Math.PI / 2;
    v.add(wheel);
    for (let i = 0; i < 2; i++) {
      const s = mesh(new THREE.BoxGeometry(0.17, 0.018, 0.022), redPl);
      s.rotation.y = (i * Math.PI) / 2;
      v.add(s);
    }
    v.position.y = 1.2;
    gas.add(v);
    this.valve = v;
    gas.position.set(-1.3, 0, -1.55);
    gas.rotation.y = 0.35;
    g.add(gas);
    this.picks.push({ obj: gas, label: "Впрыснуть бутан", action: "fill:butane" });

    // --- бутылка спирта и канистра бензина
    const ipa = new THREE.Group();
    const bp = [[0, 0], [0.2, 0], [0.215, 0.03], [0.215, 0.62], [0.2, 0.7], [0.08, 0.8], [0.075, 0.88]].map(([x, y]) => new THREE.Vector2(x, y));
    ipa.add(mesh(new THREE.LatheGeometry(bp, 36), new THREE.MeshPhysicalMaterial({ color: 0xe9eef0, roughness: 0.35, clearcoat: 0.4 })));
    ipa.add(mesh(new THREE.CylinderGeometry(0.092, 0.092, 0.13, 20), std({ color: 0x2a5ea8, roughness: 0.5 }), 0, 0.93, 0));
    ipa.add(mesh(new THREE.CylinderGeometry(0.2185, 0.2185, 0.36, 36, 1, true, -0.85, 1.7), std({ map: tagTexture(["СПИРТ", "изопропиловый"], "#dfe9f2", "#1f4f94"), roughness: 0.55 }), 0, 0.33, 0));
    ipa.position.set(0.98, 0, -1.28);
    ipa.rotation.y = 0.3;
    g.add(ipa);
    this.picks.push({ obj: ipa, label: "Залить спирт", action: "fill:ipa" });
    const can2 = new THREE.Group();
    can2.add(mesh(new RoundedBoxGeometry(0.62, 0.8, 0.3, 3, 0.05), std({ color: 0xa8321f, metalness: 0.35, roughness: 0.42, roughnessMap: scr }), 0, 0.4, 0));
    const hd = mesh(new THREE.TorusGeometry(0.12, 0.028, 8, 20, Math.PI), std({ color: 0xa8321f, metalness: 0.35, roughness: 0.42 }), 0.08, 0.8, 0);
    can2.add(hd, mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 14), dark, -0.2, 0.84, 0));
    const t2 = mesh(new THREE.PlaneGeometry(0.42, 0.27), std({ map: tagTexture(["АИ-92"], "#e4dfc9", "#7e1f12"), roughness: 0.6 }), 0, 0.42, 0.153);
    t2.castShadow = false;
    can2.add(t2);
    can2.position.set(1.62, 0, -1.55);
    can2.rotation.y = -0.12;
    g.add(can2);
    this.picks.push({ obj: can2, label: "Залить бензин", action: "fill:gasoline" });

    this.gasHose = mesh(new THREE.BufferGeometry(), std({ color: 0xb06a1c, roughness: 0.55 }));
    this.airHose = mesh(new THREE.BufferGeometry(), std({ color: 0x2d6fa3, roughness: 0.5 }));
    g.add(this.gasHose, this.airHose);
    for (let i = 0; i < 4; i++) {
      const w = mesh(new THREE.BufferGeometry(), std({ color: [0xd6b52c, 0xd6b52c, 0xc94a2a, 0xc94a2a][i], roughness: 0.6 }));
      const b = mesh(new THREE.SphereGeometry(0.02, 12, 8), this.brass);
      this.wires.push(w);
      this.beads.push(b);
      g.add(w, b);
    }
  }

  /** перекладка шлангов, термопар и упоров под размеры банки */
  layout(R: number, H: number, lidTop: number, holeR: number) {
    const y = BASE_Y;
    this.clamps.forEach((c, i) => {
      const a = 0.25 + (i * Math.PI * 2) / 3;
      c.position.set(Math.sin(a) * (R + 0.02), y, Math.cos(a) * (R + 0.02));
      c.rotation.y = a;
    });
    const P = (x: number, yy: number, z: number) => new THREE.Vector3(x, yy, z);
    const tube = (m: THREE.Mesh, pts: THREE.Vector3[], r: number, n = 48) => {
      m.geometry.dispose();
      m.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "centripetal"), n, r, 8);
    };
    const rl = Math.min(R * 0.72, Math.max(holeR + 0.1, R * 0.6));
    const top = y + lidTop;
    const ga = -2.35;
    const gx = Math.sin(ga) * rl, gz = Math.cos(ga) * rl;
    tube(this.gasHose, [P(gx, top - 0.02, gz), P(gx, top + 0.12, gz), P(gx * 1.7, top + 0.2, gz * 1.9), P(-0.95, top * 0.75, -1.15), P(-1.12, 1.2, -1.45), P(-1.28, 1.08, -1.53)], 0.026);
    const aa = 2.45;
    const ax = Math.sin(aa) * rl, az = Math.cos(aa) * rl;
    tube(this.airHose, [P(ax, top - 0.02, az), P(ax, top + 0.14, az), P(ax * 1.9, top + 0.22, az * 2.1), P(0.62, 0.9, -1.6), P(0.55, 0.06, -2.2), P(1.4, 0.05, -2.75)], 0.04);
    // T1 у отверстия, T2 край крышки, T3 плечо, T4 середина стенки
    const s = this.sensors;
    const a1 = 0.95, a2 = -0.35, a3 = -1.05, a4 = -1.75;
    s[0].set(Math.sin(a1) * (holeR + 0.1), top + 0.024, Math.cos(a1) * (holeR + 0.1));
    s[1].set(Math.sin(a2) * R * 0.74, top + 0.02, Math.cos(a2) * R * 0.74);
    s[2].set(Math.sin(a3) * (R + 0.012), y + H * 0.76, Math.cos(a3) * (R + 0.012));
    s[3].set(Math.sin(a4) * (R + 0.012), y + H * 0.42, Math.cos(a4) * (R + 0.012));
    s.forEach((p, i) => {
      this.beads[i].position.copy(p);
      const d = P(p.x, 0, p.z).normalize();
      const end = P(-1.52 + i * 0.03, 0.4 - i * 0.05, -0.02);
      const mid = i < 2 ? P(p.x + d.x * 0.35 - 0.12, top + 0.13, p.z + d.z * 0.3) : P(p.x - 0.3, p.y - 0.02, p.z + 0.12);
      const pts = i < 2 ? [p.clone(), P(p.x + d.x * 0.08, p.y + 0.05, p.z + d.z * 0.08), mid, P(-0.86, top * 0.74, 0.3 + i * 0.06), P(-1.32, 0.72, 0.06), end] : [p.clone(), P(p.x + d.x * 0.09, p.y + 0.01, p.z + d.z * 0.09), mid, P(-1.2, 0.66, 0.1), end];
      tube(this.wires[i], pts, 0.009, 40);
    });
  }

  attached(lid: boolean, wall: boolean, gas: boolean, air: boolean) {
    this.wires.forEach((w, i) => (w.visible = i > 1 ? wall : lid));
    this.beads.forEach((b, i) => (b.visible = i > 1 ? wall : lid));
    this.gasHose.visible = gas;
    this.airHose.visible = air;
  }

  aim(R: number, H: number, k: number) {
    const y = BASE_Y + H * (0.06 + 0.8 * k);
    this.pyro.position.y = y + 0.02;
    const from = new THREE.Vector3(1.22, y + 0.02, -0.24);
    const dir = new THREE.Vector3(1, 0, -0.19).normalize();
    const to = dir.clone().multiplyScalar(R + 0.006).setY(y);
    this.pyro.rotation.y = 0.19;
    const d = from.clone().sub(to);
    this.laser.position.copy(from);
    this.laser.scale.x = d.length();
    this.laser.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.clone().normalize());
    this.dot.position.copy(to);
    this.dot.lookAt(to.clone().add(dir));
  }

  drawScreen(thrust: string, hz: string, temp: string, bad: boolean) {
    const g = this.screen;
    g.fillStyle = bad ? "#2a0d08" : "#0f1a14";
    g.fillRect(0, 0, 384, 160);
    g.fillStyle = bad ? "#ff7a55" : "#b9f58c";
    g.textBaseline = "alphabetic";
    g.textAlign = "right";
    g.font = "700 82px 'PT Sans Narrow', 'Arial Narrow', sans-serif";
    g.fillText(thrust, 300, 84);
    g.font = "400 34px 'PT Sans Narrow', 'Arial Narrow', sans-serif";
    g.textAlign = "left";
    g.fillText("г", 312, 84);
    g.fillText(hz, 24, 138);
    g.textAlign = "right";
    g.fillText(temp, 360, 138);
    this.screenTex.needsUpdate = true;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const mt = m.material as THREE.MeshStandardMaterial;
      mt.map?.dispose();
      mt.roughnessMap?.dispose();
      mt.dispose();
    });
  }
}

const ease = (t: number) => t * t * (3 - 2 * t);

/** Ручной инструмент: точка (0,0,0) совпадает с рабочим кончиком. */
export class Tool {
  group = new THREE.Group();
  k = 0;
  private q0 = new THREE.Quaternion();
  private q1 = new THREE.Quaternion();
  private p = new THREE.Vector3();
  constructor(private rest: THREE.Vector3, restE: THREE.Euler, workE: THREE.Euler) {
    this.q0.setFromEuler(restE);
    this.q1.setFromEuler(workE);
    this.pose(0, rest);
  }
  pose(k: number, work: THREE.Vector3) {
    const e = ease(Math.max(0, Math.min(1, k)));
    this.p.lerpVectors(this.rest, work, e);
    this.p.y += Math.sin(e * Math.PI) * 0.55;
    this.group.position.copy(this.p);
    this.group.quaternion.slerpQuaternions(this.q0, this.q1, e);
  }
}

export function makeTools() {
  const steel = std({ color: 0xb9bebd, metalness: 1, roughness: 0.3 });
  const dark = std({ color: 0x1c2022, roughness: 0.55 });
  const red = std({ color: 0xb2341f, roughness: 0.4 });

  // пьезозажигалка с длинным носиком
  const piezo = new Tool(new THREE.Vector3(0.55, 0.05, 1.42), new THREE.Euler(0, -0.35, 0), new THREE.Euler(0, -0.6, 0.42));
  const tip = mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.62, 14), steel, 0.31, 0, 0);
  tip.rotation.z = Math.PI / 2;
  const h = mesh(new THREE.CapsuleGeometry(0.062, 0.5, 8, 18), red, 0.92, -0.005, 0);
  h.rotation.z = Math.PI / 2;
  h.scale.z = 0.72;
  piezo.group.add(tip, h, mesh(new RoundedBoxGeometry(0.14, 0.05, 0.06, 2, 0.015), dark, 0.78, 0.062, 0));

  // газовая горелка
  const torch = new Tool(new THREE.Vector3(1.3, 0.13, 0.98), new THREE.Euler(0, -0.25, 0), new THREE.Euler(0, 0.5, 0.36));
  const nz = mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.24, 20, 1, true), steel, 0.12, 0, 0);
  nz.rotation.z = Math.PI / 2;
  const pipe = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.3, 12), std({ color: 0xc79a45, metalness: 1, roughness: 0.32 }), 0.36, 0, 0);
  pipe.rotation.z = Math.PI / 2;
  const cart = mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.62, 28), std({ color: 0x3b5f4a, metalness: 0.4, roughness: 0.4 }), 0.86, 0, 0);
  cart.rotation.z = Math.PI / 2;
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.05, 0.42, 20, 1, true).rotateZ(Math.PI / 2).translate(-0.21, 0, 0),
    new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uK: { value: 0 } },
      vertexShader: "varying vec3 vN2; varying float vX; varying vec3 vV; void main(){ vX=-position.x/.42; vN2=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }",
      fragmentShader:
        "varying vec3 vN2; varying float vX; varying vec3 vV; uniform float uT,uK; void main(){ float f=abs(dot(vN2,vV)); float fl=.85+.15*sin(uT*61.+vX*20.); vec3 c=mix(vec3(.10,.32,1.),vec3(.45,.35,1.),vX)*(1.2+2.*(1.-vX))*(.3+f)*(1.-vX)*fl; c+=vec3(.6,.85,1.)*(1.-smoothstep(.0,.35,vX))*f*1.6; gl_FragColor=vec4(c*uK,0.); }",
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    }),
  );
  torch.group.add(nz, pipe, cart, mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.05, 14), dark, 0.44, 0.05, 0), flame);

  // шприц для топлива
  const syringe = new Tool(new THREE.Vector3(-0.42, 0.075, 1.5), new THREE.Euler(0, 0.35, Math.PI / 2 + Math.PI), new THREE.Euler(0, 0, 0));
  const barrel = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.46, 24, 1, true), new THREE.MeshPhysicalMaterial({ color: 0xe6f1f2, transparent: true, opacity: 0.35, roughness: 0.1, side: THREE.DoubleSide }), 0, 0.5, 0);
  const fluid = mesh(new THREE.CylinderGeometry(0.068, 0.068, 1, 20).translate(0, 0.5, 0), std({ color: 0xffffff, roughness: 0.15, transparent: true, opacity: 0.75 }), 0, 0.28, 0);
  const plunger = new THREE.Group();
  plunger.add(mesh(new THREE.CylinderGeometry(0.069, 0.069, 0.05, 20), dark), mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.44, 10), std({ color: 0xdfe5e5, roughness: 0.5 }), 0, 0.22, 0), mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 20), std({ color: 0xdfe5e5, roughness: 0.5 }), 0, 0.45, 0));
  syringe.group.add(
    mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.24, 8), steel, 0, 0.12, 0), mesh(new THREE.CylinderGeometry(0.03, 0.014, 0.05, 14), std({ color: 0x3f8f7a, roughness: 0.5 }), 0, 0.25, 0),
    barrel, fluid, plunger, mesh(new THREE.BoxGeometry(0.24, 0.018, 0.09), std({ color: 0xdfe5e5, roughness: 0.5 }), 0, 0.735, 0),
  );
  return { piezo, torch, syringe, torchFlame: flame, fluid, plunger };
}
