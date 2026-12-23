import * as THREE from "three";
import { WALL_NODES, type FailureKind, type PulseEngine } from "../sim/engine";
import { geometryOf, type EngineConfig } from "../sim/specs";
import { heatMaterial, type HeatUniforms } from "./heatMaterial";
import type { Flames } from "./flames";

const V2 = (x: number, y: number) => new THREE.Vector2(Math.max(0.0001, x), y);
/** плоскость разреза и шов банки смотрят на камеру общего вида */
const SEAM = 0.62;

export interface VesselTextures {
  scratchGlass: THREE.Texture;
  scratchMetal: THREE.Texture;
  brushed: THREE.Texture;
}

/** Банка, крышка с соплом, жидкость и термопары. Единица сцены = 10 см. */
export class Vessel {
  group = new THREE.Group();
  lidGroup = new THREE.Group();
  body!: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  private lid!: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private nozzle!: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private liquid: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshPhysicalMaterial>;
  private mats: Record<string, THREE.MeshPhysicalMaterial>;
  R = 0.4;
  H = 1.1;
  holeR = 0.07;
  /** верх крышки и срез сопла относительно донца */
  lidTop = 1.1;
  nozzleTop = 1.1;
  private kind: EngineConfig["container"] = "glass";
  private meltTarget = 0;
  private basePos: Float32Array | null = null;
  private crumple = 0;

  constructor(private u: HeatUniforms, private flames: Flames, tex: VesselTextures) {
    this.mats = {
      glass: heatMaterial(
        {
          color: 0xf4fbf8, roughness: 0.2, roughnessMap: tex.scratchGlass, metalness: 0, transmission: 1, thickness: 0.05, ior: 1.5,
          attenuationColor: new THREE.Color(0.72, 0.9, 0.82), attenuationDistance: 1.1, specularIntensity: 1, envMapIntensity: 1.25, side: THREE.DoubleSide,
        },
        "glass", u,
      ),
      alu: heatMaterial({ color: 0xd9dde0, metalness: 1, roughness: 0.62, roughnessMap: tex.brushed, clearcoat: 0.25, clearcoatRoughness: 0.3, side: THREE.DoubleSide }, "paint", u),
      tin: heatMaterial({ color: 0xc9ccc9, metalness: 1, roughness: 0.66, roughnessMap: tex.scratchMetal, side: THREE.DoubleSide }, "metal", u),
      lid: heatMaterial({ color: 0xcdbb8a, metalness: 1, roughness: 0.72, roughnessMap: tex.scratchMetal, side: THREE.DoubleSide }, "lid", u),
      lidPlain: heatMaterial({ color: 0xd2d4d4, metalness: 1, roughness: 0.66, roughnessMap: tex.brushed, side: THREE.DoubleSide }, "lid", u),
    };
    this.liquid = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 40).translate(0, 0.5, 0),
      new THREE.MeshPhysicalMaterial({
        roughness: 0.04, metalness: 0, clearcoat: 1, opacity: 0.4, transparent: false,
        blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.liquid.renderOrder = 4;
    this.liquid.position.y = 0.035;
    this.group.add(this.lidGroup, this.liquid, flames.chamber, flames.plume);
  }

  build(cfg: EngineConfig) {
    const g = geometryOf(cfg);
    const R = (this.R = g.R * 10);
    const H = (this.H = g.H * 10);
    const h = (this.holeR = (cfg.hole / 100) * 0.5);
    const tube = cfg.tube / 100;
    this.kind = cfg.container;
    this.body?.geometry.dispose();
    this.body?.removeFromParent();
    for (const m of [this.lid, this.nozzle]) {
      m?.geometry.dispose();
      m?.removeFromParent();
    }

    const pts: THREE.Vector2[] = [];
    let lidPts: THREE.Vector2[];
    let top: number;
    if (cfg.container === "glass") {
      pts.push(V2(0, 0.03), V2(R * 0.7, 0.03), V2(R * 0.78, 0), V2(R * 0.88, 0.0), V2(R * 0.96, 0.025), V2(R, 0.08));
      for (let i = 1; i <= 8; i++) pts.push(V2(R, 0.08 + ((H * 0.8 - 0.08) * i) / 8));
      for (let i = 1; i <= 6; i++) {
        const a = (i / 6) * Math.PI * 0.5;
        pts.push(V2(R * (0.86 + 0.14 * Math.cos(a)), H * 0.8 + H * 0.085 * Math.sin(a)));
      }
      pts.push(V2(R * 0.83, H * 0.9), V2(R * 0.83, H * 0.925), V2(R * 0.855, H * 0.935), V2(R * 0.83, H * 0.945), V2(R * 0.83, H * 0.965), V2(R * 0.855, H * 0.975), V2(R * 0.83, H * 0.985), V2(R * 0.83, H));
      top = H + 0.02;
      const Rl = R * 0.9;
      lidPts = [
        V2(h, top), V2(h + 0.02, top + 0.003), V2(Rl * 0.7, top), V2(Rl * 0.8, top - 0.004), V2(Rl * 0.84, top + 0.014), V2(Rl * 0.95, top + 0.014), V2(Rl * 0.99, top),
        V2(Rl, top - 0.02), V2(Rl, top - 0.12), V2(Rl * 1.015, top - 0.125), V2(Rl * 1.015, top - 0.14), V2(Rl * 0.985, top - 0.14),
      ];
    } else if (cfg.container === "alu") {
      pts.push(V2(0, 0.09), V2(R * 0.4, 0.075), V2(R * 0.62, 0.03), V2(R * 0.7, 0), V2(R * 0.76, 0.0), V2(R * 0.9, 0.06), V2(R, 0.15));
      for (let i = 1; i <= 26; i++) pts.push(V2(R, 0.15 + ((H * 0.87 - 0.15) * i) / 26));
      for (let i = 1; i <= 6; i++) {
        const a = i / 6;
        pts.push(V2(R * (1 - 0.19 * a * a * (3 - 2 * a)), H * (0.87 + 0.1 * a)));
      }
      pts.push(V2(R * 0.805, H * 0.985), V2(R * 0.83, H * 0.995), V2(R * 0.83, H + 0.006), V2(R * 0.8, H + 0.008));
      top = H - 0.02;
      lidPts = [V2(h, top), V2(h + 0.02, top + 0.002), V2(R * 0.62, top), V2(R * 0.68, top + 0.004), V2(R * 0.715, top - 0.025), V2(R * 0.74, top - 0.02), V2(R * 0.785, H + 0.012), V2(R * 0.83, H + 0.014), V2(R * 0.84, H)];
    } else {
      pts.push(V2(0, 0.02), V2(R * 0.9, 0.02), V2(R * 0.93, 0), V2(R * 1.025, 0), V2(R * 1.025, 0.03), V2(R, 0.036));
      const n = 60;
      for (let i = 1; i <= n; i++) {
        const y = 0.036 + ((H - 0.07) * i) / n;
        const s = y / H;
        const rib = s > 0.24 && s < 0.78 ? Math.pow(Math.sin(((s - 0.24) / 0.54) * Math.PI * 8), 2) * 0.02 : 0;
        pts.push(V2(R - rib, y));
      }
      pts.push(V2(R * 1.025, H - 0.025), V2(R * 1.03, H + 0.005), V2(R * 1.0, H + 0.012));
      top = H - 0.025;
      lidPts = [V2(h, top), V2(h + 0.02, top + 0.002), V2(R * 0.5, top), V2(R * 0.54, top + 0.01), V2(R * 0.6, top + 0.01), V2(R * 0.64, top), V2(R * 0.88, top), V2(R * 0.93, top - 0.01), V2(R * 0.95, H + 0.012), V2(R * 1.02, H + 0.016), V2(R * 1.035, H)];
    }
    this.lidTop = top;
    this.nozzleTop = top + Math.max(0.012, tube);

    this.body = new THREE.Mesh(new THREE.LatheGeometry(pts, 72, SEAM, Math.PI * 2), this.mats[cfg.container]);
    this.body.castShadow = cfg.container !== "glass";
    this.body.receiveShadow = true;
    const lidMat = cfg.container === "glass" ? this.mats.lid : this.mats.lidPlain;
    this.lid = new THREE.Mesh(new THREE.LatheGeometry(lidPts, 72), lidMat);
    this.lid.castShadow = this.lid.receiveShadow = true;
    const t = tube > 0 ? 0.014 : 0.006;
    const nt = this.nozzleTop;
    const fl = h + 0.075;
    const nz =
      tube > 0
        ? [V2(h, top - 0.03), V2(h, nt), V2(h + t * 0.5, nt + 0.004), V2(h + t, nt), V2(h + t, top + 0.022), V2(h + t + 0.01, top + 0.012), V2(fl, top + 0.01), V2(fl, top)]
        : [V2(h, top - 0.004), V2(h, top + 0.012), V2(h + 0.012, top + 0.014), V2(fl, top + 0.012), V2(fl, top)];
    this.nozzle = new THREE.Mesh(new THREE.LatheGeometry(nz, 48), this.mats.lidPlain);
    this.nozzle.castShadow = true;
    this.lidGroup.add(this.lid, this.nozzle);
    this.group.add(this.body);

    this.u.uH.value = H;
    this.u.uHoleR.value = h;
    this.flames.resize(R * 0.95, top - 0.01, h, this.nozzleTop);
    this.basePos = null;
  }

  reset() {
    this.u.uMelt.value = this.u.uCrack.value = 0;
    this.meltTarget = this.crumple = 0;
    this.body.visible = true;
    this.lidGroup.position.set(0, 0, 0);
    this.lidGroup.rotation.set(0, 0, 0);
  }

  fail(kind: FailureKind) {
    if (kind === "shatter") this.body.visible = false;
    if (kind === "melt") {
      this.meltTarget = 1;
      this.basePos = (this.body.geometry.attributes.position.array as Float32Array).slice();
    }
    if (kind === "rupture") this.tear();
  }

  /** разрыв по шву: лепестки жести отгибаются наружу */
  private tear() {
    const pos = this.body.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const r = Math.hypot(x, z);
      if (r < this.R * 0.5) continue;
      // вершины шва дублируются: первая и последняя образующие расходятся в разные стороны
      const ring = Math.floor(i / (pos.count / 73));
      const s = ring / 72;
      const side = s < 0.5 ? 1 : -1;
      const near = Math.exp(-Math.pow((s < 0.5 ? s : 1 - s) / 0.13, 2));
      const hh = Math.pow(Math.max(0, Math.sin((Math.min(1, y / this.H) * 0.86 + 0.1) * Math.PI)), 0.8);
      const wob = 0.8 + 0.35 * Math.sin(y * 21) + 0.2 * Math.sin(y * 47 + side);
      const k = near * hh * wob;
      const a = Math.atan2(x, z) + side * k * 0.75;
      const rr = r * (1 + 0.12 * hh + k * 0.42);
      pos.setXYZ(i, Math.sin(a) * rr, y, Math.cos(a) * rr);
    }
    pos.needsUpdate = true;
    this.body.geometry.computeVertexNormals();
  }

  private sag(k: number) {
    if (!this.basePos) return;
    const pos = this.body.geometry.attributes.position as THREE.BufferAttribute;
    const b = this.basePos;
    for (let i = 0; i < pos.count; i++) {
      const x = b[i * 3], y = b[i * 3 + 1], z = b[i * 3 + 2];
      const h = y / this.H;
      const a = Math.atan2(x, z);
      const w = k * Math.pow(Math.max(0, h - 0.15), 1.3);
      const wob = Math.sin(a * 3 + h * 9) * 0.5 + Math.sin(a * 7 - h * 14) * 0.3;
      const r = 1 + w * (0.16 * wob - 0.05);
      pos.setXYZ(i, x * r + w * 0.12, y - w * 0.26 * (1 + 0.6 * Math.cos(a)), z * r + w * 0.16);
    }
    pos.needsUpdate = true;
    this.body.geometry.computeVertexNormals();
    // крышка оседает вместе с размягчённой горловиной
    const th = 0.34 * k;
    this.lidGroup.rotation.x = th;
    this.lidGroup.position.set(0.1 * k, this.lidTop * (1 - Math.cos(th)) - 0.2 * k, 0.13 * k - this.lidTop * Math.sin(th));
  }

  update(e: PulseEngine, dt: number) {
    const d = this.u.uHeat.value.image.data as Float32Array;
    for (let i = 0; i < WALL_NODES; i++) {
      d[i * 4] = e.walls[i];
      d[i * 4 + 1] = e.wallsMax[i];
    }
    this.u.uHeat.value.needsUpdate = true;
    this.u.uLid.value.set(e.lidT, e.lidMax);
    this.u.uSoot.value = e.soot;
    if (this.kind === "glass" && !e.failed) this.u.uCrack.value = Math.max(0, (e.damage - 0.55) / 0.45);
    if (this.meltTarget > this.u.uMelt.value) {
      this.u.uMelt.value = Math.min(1, this.u.uMelt.value + dt * 0.8);
      this.crumple = Math.min(1, this.crumple + dt * 0.8);
      this.sag(this.crumple * (2 - this.crumple));
    }
    const ml = e.liquidMl;
    this.liquid.visible = ml > 0.02 && !e.failed;
    if (this.liquid.visible) {
      const h = Math.max(0.01, (ml * 1e-6) / (Math.PI * (this.R / 10) ** 2) * 10);
      this.liquid.scale.set(this.R * 0.94, h, this.R * 0.94);
      const c = e.fuel.color;
      const petrol = e.fuel.id === "gasoline";
      this.liquid.material.color.setRGB(c[0] * (petrol ? 0.7 : 0.12), c[1] * (petrol ? 0.45 : 0.14), c[2] * (petrol ? 0.2 : 0.16));
    }
  }

  dispose() {
    this.body?.geometry.dispose();
    this.lid?.geometry.dispose();
    this.nozzle?.geometry.dispose();
    this.liquid.geometry.dispose();
    this.liquid.material.dispose();
    Object.values(this.mats).forEach((m) => m.dispose());
  }
}
