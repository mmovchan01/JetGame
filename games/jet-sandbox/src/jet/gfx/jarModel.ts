import * as THREE from "three";
import { FUELS, VESSELS, type VesselId } from "../sim/data";
import type { JarConfig } from "../sim/jar";
import { add, clickable, disposeTree, lathe, mesh, std, torus, tube } from "./build";
import { BENCH_Y } from "./workshop";
import * as T from "./textures";

interface Debris {
  obj: THREE.Object3D;
  v: THREE.Vector3;
  w: THREE.Vector3;
  floor: number;
  rest: boolean;
}

const contactShadow = () => {
  const [c, g] = T.canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  gr.addColorStop(0, "rgba(0,0,0,0.62)");
  gr.addColorStop(0.55, "rgba(0,0,0,0.38)");
  gr.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return T.texture(c);
};

export class JarModel {
  /** Корень банки: дно в y = 0, ось по y. Наклоняется стендом. */
  group = new THREE.Group();
  body = new THREE.Group();
  lid = new THREE.Group();
  /** Узел в точке выхода струи — сюда крепятся пламя и зажигалка. */
  nozzle = new THREE.Object3D();
  debris = new THREE.Group();
  shadow: THREE.Mesh;

  private liquid: THREE.Mesh | null = null;
  private meniscus: THREE.Mesh | null = null;
  private drops: THREE.MeshPhysicalMaterial;
  private crackMat: THREE.MeshBasicMaterial;
  private sootMat: THREE.MeshBasicMaterial;
  private pieces: Debris[] = [];
  private puddle: THREE.Mesh | null = null;
  private lidLoose = false;
  private liqDepth = -1;
  private horizontal = false;

  cfg!: JarConfig;
  R = 0.04;
  H = 0.11;
  t = 0.003;
  rimY = 0.12;
  lidTop = 0.125;
  lowQuality = false;

  readonly glass: THREE.MeshPhysicalMaterial;
  private glassLow: THREE.MeshPhysicalMaterial;
  private liquidMat: THREE.MeshPhysicalMaterial;
  private copper: THREE.MeshStandardMaterial;
  private gold: THREE.MeshStandardMaterial;
  private tin: THREE.MeshStandardMaterial;
  private raw: THREE.MeshStandardMaterial;
  private labelMat: THREE.MeshStandardMaterial;
  private canLabelMat: THREE.MeshStandardMaterial;
  /** Материалы, которые разрезаются в режиме «рентген». */
  cuttable: THREE.Material[];

  constructor() {
    const scratch = T.scratchTex();
    this.glass = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transmission: 1,
      roughness: 0.025,
      thickness: 0.007,
      ior: 1.5,
      attenuationColor: new THREE.Color(0xbfe6d6),
      attenuationDistance: 0.06,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.7,
      specularIntensity: 1,
      depthWrite: false,
    });
    this.glassLow = new THREE.MeshPhysicalMaterial({
      color: 0xbfded4,
      transparent: true,
      opacity: 0.2,
      roughness: 0.03,
      clearcoat: 1,
      envMapIntensity: 2.6,
      depthWrite: false,
    });
    this.liquidMat = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.42, roughness: 0.02, ior: 1.36, clearcoat: 1, envMapIntensity: 1.3, depthWrite: false });
    const drop = T.dropletTex();
    drop.normalMap.repeat.set(2, 1);
    drop.alphaMap.repeat.set(2, 1);
    this.drops = new THREE.MeshPhysicalMaterial({
      color: 0xe8f6ff,
      transparent: true,
      opacity: 0,
      roughness: 0.04,
      normalMap: drop.normalMap,
      alphaMap: drop.alphaMap,
      envMapIntensity: 3,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.crackMat = new THREE.MeshBasicMaterial({ map: T.crackTex(), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.copper = std(0xcf8350, 0.3, 1, { roughnessMap: scratch, side: THREE.DoubleSide });
    this.gold = std(0xd2a850, 0.36, 0.92, { roughnessMap: scratch, side: THREE.DoubleSide });
    this.tin = std(0xc3c8ce, 0.34, 0.95, { roughnessMap: scratch, side: THREE.DoubleSide });
    this.raw = std(0x8f949c, 0.5, 1);
    this.labelMat = std(0xffffff, 0.8, 0, { map: T.jamLabel(), side: THREE.DoubleSide });
    this.canLabelMat = std(0xffffff, 0.55, 0.1, { map: T.canLabel(), side: THREE.DoubleSide });
    this.sootMat = new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, opacity: 0, depthWrite: false });
    this.shadow = mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, opacity: 0.85, depthWrite: false }), false, false);
    this.shadow.rotation.x = -Math.PI / 2;
    this.cuttable = [this.glass, this.glassLow, this.liquidMat, this.drops, this.crackMat, this.tin, this.canLabelMat, this.labelMat, this.gold, this.copper, this.sootMat];
    this.group.add(this.body, this.lid, this.nozzle);
    clickable(this.body, "jar", "Банка — взболтать");
    clickable(this.lid, "jar", "Крышка с отверстием");
  }

  setQuality(low: boolean) {
    this.lowQuality = low;
    this.body.traverse((o) => {
      if (o instanceof THREE.Mesh && (o.material === this.glass || o.material === this.glassLow)) o.material = low ? this.glassLow : this.glass;
    });
  }

  build(cfg: JarConfig) {
    this.restore();
    this.cfg = { ...cfg };
    const v = VESSELS[cfg.vessel];
    const R = (this.R = v.radius);
    const H = (this.H = v.height);
    const t = (this.t = v.metal ? 0.0008 : v.wall);
    disposeTree(this.body);
    disposeTree(this.lid);
    this.body.clear();
    this.lid.clear();
    this.liquid = this.meniscus = null;
    this.liqDepth = -1;
    const rimY = (this.rimY = v.metal ? H : H + 0.012);
    this.lidTop = rimY + (v.metal ? 0.0015 : 0.0045);
    const Rn = v.metal ? R : R * 0.82;
    const Ro = R + t;
    const holeR = cfg.hole / 2;

    if (v.metal) this.buildCan(R, H);
    else {
      this.buildGlass(R, H, t, Rn, Ro, rimY, v.id);
      this.buildTwistLid(Rn + t + 0.0028, holeR, rimY);
    }
    this.buildHole(holeR);

    // трубка-резонатор
    if (cfg.tube > 0.001) {
      const y0 = this.lidTop;
      const y1 = y0 + cfg.tube;
      this.lid.add(lathe([[holeR + 0.0004, y0], [holeR + 0.0005, y1], [holeR + 0.0014, y1], [holeR + 0.0014, y0 + 0.004], [holeR + 0.005, y0 + 0.002], [holeR + 0.005, y0]], this.copper, 40));
    }
    if (cfg.diffuser) this.buildDiffuser(R, H, Rn, rimY);

    this.nozzle.position.set(0, this.lidTop + cfg.tube, 0);
    this.shadow.scale.setScalar(Ro * 3.3);
    this.setQuality(this.lowQuality);
  }

  private buildGlass(R: number, H: number, t: number, Rn: number, Ro: number, rimY: number, id: VesselId) {
    const pts: [number, number][] = [
      [0.0001, 0.0062], [Ro * 0.55, 0.0045], [Ro * 0.8, 0.001], [Ro * 0.93, 0], [Ro * 0.985, 0.0035], [Ro, 0.012],
      [Ro, H * 0.79], [Ro * 0.985, H * 0.845], [Ro * 0.94, H * 0.892], [Rn + t + 0.0015, H * 0.935], [Rn + t, H * 0.96],
      [Rn + t, rimY - 0.0045], [Rn + t + 0.0014, rimY - 0.0025], [Rn + t, rimY],
      [Rn, rimY], [Rn, H * 0.96], [Rn + 0.002, H * 0.928], [R * 0.94, H * 0.885], [R * 0.985, H * 0.84], [R, H * 0.785],
      [R, 0.015], [R - 0.0045, 0.01], [R * 0.75, 0.008], [0.0001, 0.0092],
    ];
    const shell = lathe(pts, this.glass, 72);
    shell.castShadow = false;
    this.body.add(shell);
    // резьба на горлышке и ободок у дна
    const helix: [number, number, number][] = [];
    for (let i = 0; i <= 80; i++) {
      const a = (i / 80) * Math.PI * 3.4;
      helix.push([Math.cos(a) * (Rn + t + 0.0004), H * 0.962 + (i / 80) * (rimY - H * 0.962 - 0.0035), Math.sin(a) * (Rn + t + 0.0004)]);
    }
    const thread = tube(helix, 0.0011, this.glass, 120);
    thread.castShadow = false;
    this.body.add(thread);
    for (const [r, y] of [[Ro * 0.9, 0.0012], [Ro - 0.0002, H * 0.795]]) {
      const ring = torus(r, 0.0009, this.glass, Math.PI * 2, 72);
      ring.rotation.x = Math.PI / 2;
      ring.castShadow = false;
      add(this.body, ring, 0, y, 0);
    }
    // этикетка на боку, чтобы не закрывать пламя
    const lh = H * (id === "j3" ? 0.3 : 0.34);
    const arc = 1.65;
    const label = mesh(new THREE.CylinderGeometry(Ro + 0.0005, Ro + 0.0005, lh, 48, 1, true, -2.45, arc), this.labelMat, false, true);
    add(this.body, label, 0, H * 0.2 + lh / 2, 0);
    // капли и трещины
    const drops = mesh(new THREE.CylinderGeometry(R - 0.0005, R - 0.0005, H * 0.66, 64, 1, true), this.drops, false, false);
    add(this.body, drops, 0, H * 0.45, 0);
    const crack = mesh(new THREE.CylinderGeometry(Ro + 0.0007, Ro + 0.0007, H * 0.78, 64, 1, true, -2.2, 4.4), this.crackMat, false, false);
    crack.name = "crack";
    crack.visible = false;
    add(this.body, crack, 0, H * 0.4, 0);
    this.buildLiquid(R);
  }

  private buildCan(R: number, H: number) {
    const pts: [number, number][] = [[0.0001, 0.003], [R * 0.9, 0.003], [R, 0.0005], [R + 0.0016, 0.002], [R + 0.0006, 0.005]];
    for (let i = 0; i <= 40; i++) {
      const y = 0.008 + (i / 40) * (H - 0.016);
      const rib = y < H * 0.18 || y > H * 0.82 ? Math.sin(i * 2.4) * 0.0006 : 0;
      pts.push([R + 0.0005 + rib, y]);
    }
    pts.push([R + 0.0006, H - 0.005], [R + 0.0016, H - 0.001], [R, H]);
    const shell = lathe(pts, this.tin, 72);
    this.body.add(shell);
    const label = mesh(new THREE.CylinderGeometry(R + 0.0013, R + 0.0013, H * 0.6, 64, 1, true), this.canLabelMat, false, true);
    add(this.body, label, 0, H * 0.5, 0);
    // крышка жестянки с пробитым отверстием
    this.lid.add(lathe([[R, H], [R * 0.93, H + 0.0016], [R * 0.86, H - 0.0006], [R * 0.6, H + 0.0006], [this.cfg.hole / 2 + 0.002, H + 0.0012], [this.cfg.hole / 2, H - 0.0005]], this.tin, 72));
    const rim = torus(R + 0.0005, 0.0015, this.tin, Math.PI * 2, 72);
    rim.rotation.x = Math.PI / 2;
    add(this.lid, rim, 0, H, 0);
    this.buildLiquid(R);
  }

  private buildTwistLid(Rl: number, holeR: number, rimY: number) {
    const side = new THREE.CylinderGeometry(Rl, Rl, 0.013, 360, 3, true);
    const p = side.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const y = p.getY(i);
      const a = Math.atan2(z, x);
      const k = y > 0.0055 || y < -0.0055 ? 1 : 1 + (Math.sin(a * 60) > 0.2 ? 0.014 : 0);
      p.setX(i, x * k);
      p.setZ(i, z * k);
    }
    side.computeVertexNormals();
    add(this.lid, mesh(side, this.gold), 0, rimY - 0.0032, 0);
    const y = rimY;
    this.lid.add(
      lathe(
        [
          [Rl, y + 0.0032], [Rl - 0.0012, y + 0.0046], [Rl * 0.9, y + 0.0048], [Rl * 0.85, y + 0.0036], [Rl * 0.72, y + 0.0036],
          [Rl * 0.66, y + 0.0047], [holeR + 0.003, y + 0.0046], [holeR, y + 0.0038],
        ],
        this.gold,
        72,
      ),
    );
    const lip = torus(Rl, 0.001, this.gold, Math.PI * 2, 72);
    lip.rotation.x = Math.PI / 2;
    add(this.lid, lip, 0, rimY - 0.0095, 0);
  }

  private buildHole(holeR: number) {
    // рваный край пробитого отверстия
    const geo = new THREE.TorusGeometry(holeR + 0.00035, 0.00055, 6, 90);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getY(i), p.getX(i));
      const jag = 1 + (Math.sin(a * 23) * 0.5 + Math.sin(a * 11 + 1)) * 0.018;
      p.setXYZ(i, p.getX(i) * jag, p.getY(i) * jag, p.getZ(i) * (1 + Math.sin(a * 17) * 0.8));
    }
    geo.computeVertexNormals();
    const burr = mesh(geo, this.raw);
    burr.rotation.x = Math.PI / 2;
    add(this.lid, burr, 0, this.lidTop - 0.0004, 0);
    const soot = mesh(new THREE.RingGeometry(holeR + 0.0008, holeR + 0.013, 48), this.sootMat, false, false);
    soot.rotation.x = -Math.PI / 2;
    add(this.lid, soot, 0, this.lidTop + 0.0004, 0);
    // чёрное нутро отверстия
    const inside = mesh(new THREE.CircleGeometry(holeR, 40), new THREE.MeshBasicMaterial({ color: 0x050302, transparent: true, opacity: 0.72, depthWrite: false }), false, false);
    inside.rotation.x = -Math.PI / 2;
    inside.name = "hole";
    add(this.lid, inside, 0, this.lidTop - 0.0009, 0);
  }

  private buildDiffuser(R: number, H: number, Rn: number, rimY: number) {
    const g = new THREE.Group();
    const y0 = H * 0.62;
    const y1 = H * 0.78;
    g.add(lathe([[R * 0.66, y0], [R * 0.42, y1], [R * 0.4, y1 - 0.0004], [R * 0.64, y0 - 0.0004], [R * 0.66, y0]], this.copper, 48));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      const c = Math.cos(a);
      const s = Math.sin(a);
      g.add(tube([[c * R * 0.44, y1 - 0.003, s * R * 0.44], [c * R * 0.62, H * 0.9, s * R * 0.62], [c * (Rn - 0.002), rimY, s * (Rn - 0.002)], [c * (Rn + 0.014), rimY + 0.002, s * (Rn + 0.014)], [c * (Rn + 0.018), rimY - 0.035, s * (Rn + 0.018)]], 0.0007, this.copper, 40));
    }
    this.body.add(g);
  }

  private buildLiquid(R: number) {
    const geo = new THREE.CylinderGeometry(R - 0.0009, R - 0.004, 1, 64);
    geo.translate(0, 0.5, 0);
    this.liquid = mesh(geo, this.liquidMat, false, false);
    this.liquid.renderOrder = 2;
    this.liquid.visible = false;
    this.body.add(this.liquid);
    this.meniscus = torus(R - 0.0012, 0.0007, this.liquidMat, Math.PI * 2, 72);
    this.meniscus.rotation.x = Math.PI / 2;
    this.meniscus.visible = false;
    this.body.add(this.meniscus);
  }

  /** Жидкость: стоячая банка — слой на дне, лежачая — лужица вдоль стенки. */
  setLiquid(ml: number, fuelColor: keyof typeof FUELS, horizontal: boolean, slosh: number, time: number) {
    const liq = this.liquid;
    if (!liq || !this.meniscus) return;
    this.liquidMat.color.set(FUELS[fuelColor].liquid);
    liq.visible = ml > 0.05;
    this.meniscus.visible = liq.visible && !horizontal;
    if (!liq.visible) return;
    const R = this.R;
    const depth = Math.max(0.0022, ((ml * 1e-6) / (Math.PI * R * R)) * 2.2);
    if (horizontal !== this.horizontal) {
      this.horizontal = horizontal;
      this.liqDepth = -1;
    }
    if (horizontal) {
      const d = Math.min(R * 0.7, Math.sqrt(depth * R) * 0.75);
      if (Math.abs(d - this.liqDepth) > 0.0004) {
        this.liqDepth = d;
        const a = Math.acos(1 - d / (R - 0.001));
        const shape = new THREE.Shape();
        for (let i = 0; i <= 24; i++) {
          const th = Math.PI - a + (2 * a * i) / 24;
          const x = Math.cos(th) * (R - 0.001);
          const z = Math.sin(th) * (R - 0.001);
          if (i === 0) shape.moveTo(x, z);
          else shape.lineTo(x, z);
        }
        const geo = new THREE.ExtrudeGeometry(shape, { depth: this.H * 0.76, bevelEnabled: false });
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, 0.012, 0);
        liq.geometry.dispose();
        liq.geometry = geo;
      }
      liq.position.set(0, 0, 0);
      liq.scale.set(1, 1, 1);
      liq.rotation.set(0, 0, 0);
    } else {
      if (this.liqDepth !== -1 || liq.geometry.type !== "CylinderGeometry") {
        this.liqDepth = -1;
        liq.geometry.dispose();
        const geo = new THREE.CylinderGeometry(R - 0.0009, R - 0.004, 1, 64);
        geo.translate(0, 0.5, 0);
        liq.geometry = geo;
      }
      liq.position.y = 0.0094;
      liq.scale.set(1, depth, 1);
      liq.rotation.set(Math.sin(time * 19) * slosh * 0.12, 0, Math.cos(time * 23) * slosh * 0.12);
      this.meniscus.position.y = 0.0094 + depth;
      this.meniscus.rotation.set(Math.PI / 2 + liq.rotation.x, liq.rotation.z, 0);
    }
  }

  setLook(wet: number, cracked: boolean, soot: number) {
    this.drops.opacity = Math.min(0.34, wet * 0.4);
    this.sootMat.opacity = Math.min(0.85, soot);
    const c = this.body.getObjectByName("crack");
    if (c) c.visible = cracked;
  }

  private launch(obj: THREE.Object3D, v: THREE.Vector3, spin: number, floor = BENCH_Y) {
    this.pieces.push({ obj, v, w: new THREE.Vector3(T.range(-spin, spin), T.range(-spin, spin), T.range(-spin, spin)), floor, rest: false });
  }

  /** Крышку срывает давлением. */
  popLid() {
    if (this.lidLoose) return;
    this.lidLoose = true;
    this.group.updateWorldMatrix(true, true);
    const turn = this.group.getWorldQuaternion(new THREE.Quaternion());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(turn);
    // переносим центр вращения в середину крышки
    const pivot = new THREE.Group();
    pivot.position.copy(this.group.localToWorld(new THREE.Vector3(0, this.rimY, 0)));
    pivot.quaternion.copy(turn);
    this.debris.add(pivot);
    pivot.updateWorldMatrix(true, false);
    pivot.attach(this.lid);
    const vel = up.multiplyScalar(T.range(1.7, 2.3)).add(new THREE.Vector3(T.range(0.12, 0.28), 0.2, T.range(0.05, 0.2)));
    this.launch(pivot, vel, 14);
  }

  shatter() {
    if (!this.body.visible || VESSELS[this.cfg.vessel].metal) return;
    this.group.updateWorldMatrix(true, true);
    const R = this.R + this.t;
    const H = this.rimY;
    const turn = this.group.getWorldQuaternion(new THREE.Quaternion());
    const bands = [[0.004, H * 0.34], [H * 0.34, H * 0.66], [H * 0.66, H]];
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xcdeee4, transparent: true, opacity: 0.34, roughness: 0.04, clearcoat: 1, envMapIntensity: 3, side: THREE.DoubleSide, depthWrite: false });
    for (const [y0, y1] of bands) {
      let a = T.rnd() * 6.28;
      const n = 6;
      for (let i = 0; i < n; i++) {
        const len = (Math.PI * 2) / n + T.range(-0.25, 0.25);
        const geo = new THREE.LatheGeometry(
          [new THREE.Vector2(R, y0 + T.range(-0.006, 0.006)), new THREE.Vector2(R, (y0 + y1) / 2), new THREE.Vector2(y1 >= H ? R * 0.84 : R, y1 + T.range(-0.008, 0.008))],
          6,
          a,
          y0 > H * 0.6 ? len : len * T.range(0.8, 1),
        );
        a += len;
        geo.computeBoundingBox();
        const c = geo.boundingBox!.getCenter(new THREE.Vector3());
        geo.translate(-c.x, -c.y, -c.z);
        const m = new THREE.Mesh(geo, mat);
        m.position.copy(this.group.localToWorld(c.clone()));
        m.quaternion.copy(turn);
        this.debris.add(m);
        const out = new THREE.Vector3(c.x, 0, c.z).normalize().multiplyScalar(T.range(0.15, 0.6)).applyQuaternion(turn);
        out.y += T.range(0, 0.7);
        this.launch(m, out, 9);
      }
    }
    this.body.visible = false;
    this.shadow.visible = false;
    if (!this.lidLoose) this.popLid();
    const puddle = mesh(
      new THREE.CircleGeometry(1, 48),
      new THREE.MeshPhysicalMaterial({ color: 0x9fb6c4, transparent: true, opacity: 0.4, roughness: 0.03, clearcoat: 1, envMapIntensity: 2.5, depthWrite: false }),
      false,
      true,
    );
    const pp = puddle.geometry.attributes.position;
    for (let i = 1; i < pp.count; i++) {
      const k = 1 + Math.sin(i * 0.9) * 0.16 + Math.sin(i * 0.37) * 0.14;
      pp.setXY(i, pp.getX(i) * k, pp.getY(i) * k);
    }
    puddle.rotation.x = -Math.PI / 2;
    const wp = this.group.getWorldPosition(new THREE.Vector3());
    puddle.position.set(wp.x, BENCH_Y + 0.0018, wp.z);
    puddle.scale.setScalar(0.01);
    this.debris.add(puddle);
    this.puddle = puddle;
  }

  /** Убирает осколки и возвращает крышку на место. */
  restore() {
    if (this.lidLoose) {
      this.group.add(this.lid);
      this.lid.position.set(0, 0, 0);
      this.lid.rotation.set(0, 0, 0);
      this.lidLoose = false;
    }
    for (const c of [...this.debris.children]) {
      this.debris.remove(c);
      disposeTree(c);
    }
    this.pieces = [];
    this.puddle = null;
    this.body.visible = true;
    this.shadow.visible = true;
  }

  get hasLid() {
    return !this.lidLoose;
  }

  update(dt: number, onHit: (speed: number) => void) {
    for (const p of this.pieces) {
      if (p.rest) continue;
      p.v.y -= 9.81 * dt;
      p.obj.position.addScaledVector(p.v, dt);
      p.obj.rotation.x += p.w.x * dt;
      p.obj.rotation.y += p.w.y * dt;
      p.obj.rotation.z += p.w.z * dt;
      const onBench = Math.abs(p.obj.position.x) < 1.25 && p.obj.position.z > -0.42 && p.obj.position.z < 0.44;
      const floor = (onBench ? p.floor : 0) + 0.006;
      if (p.obj.position.y < floor) {
        p.obj.position.y = floor;
        if (p.v.y < -0.3) onHit(-p.v.y);
        p.v.y *= -0.28;
        p.v.x *= 0.55;
        p.v.z *= 0.55;
        p.w.multiplyScalar(0.45);
        if (Math.abs(p.v.y) < 0.12 && Math.hypot(p.v.x, p.v.z) < 0.04) p.rest = true;
      }
    }
    if (this.puddle && this.puddle.scale.x < 0.11) this.puddle.scale.addScalar(dt * 0.12);
  }
}
