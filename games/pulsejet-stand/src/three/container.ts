import * as THREE from "three";
import { CONTAINERS, type EngineConfig } from "../sim/configs";
import { heatify, type HeatUniforms } from "./shaders";
import { brushed, canLabel, glassWear } from "./textures";

/** 1 единица сцены = 10 см */
export const S = 10;

const V2 = (x: number, y: number) => new THREE.Vector2(x, y);

let shared: { brushed: THREE.Texture; scratch: THREE.Texture; wear: THREE.Texture; label: THREE.Texture } | null = null;
function maps() {
  shared ??= { brushed: brushed(true), scratch: brushed(false, 0.6), wear: glassWear(), label: canLabel() };
  return shared;
}

export interface ContainerModel {
  group: THREE.Group;
  /** подвижная часть: крышка с патрубком (улетает при разрыве) */
  lid: THREE.Group;
  body: THREE.Mesh;
  /** размеры в единицах сцены */
  r: number;
  h: number;
  D: number;
  lidY: number;
  neckTop: number;
  outerR: number;
  /** точки крепления термопар */
  probes: THREE.Vector3[];
  setCutaway(on: boolean): void;
  dispose(): void;
}

function lathe(pts: THREE.Vector2[], seg = 96) {
  const g = new THREE.LatheGeometry(pts, seg);
  g.computeVertexNormals();
  return g;
}

/** Острые кромки: дублируем вершину, чтобы нормали не сглаживались через ребро. */
function crisp(pts: THREE.Vector2[]) {
  const out: THREE.Vector2[] = [];
  pts.forEach((p, i) => {
    const a = pts[i - 1];
    const b = pts[i + 1];
    if (a && b) {
      const u = p.clone().sub(a);
      const v = b.clone().sub(p);
      const la = u.length();
      const lb = v.length();
      if (u.normalize().dot(v.normalize()) < 0.8) {
        const e = Math.min(0.006, la * 0.25, lb * 0.25);
        out.push(p.clone().addScaledVector(u, -e), p, p.clone().addScaledVector(v, e));
        return;
      }
    }
    out.push(p);
  });
  return out;
}

export function buildContainer(cfg: EngineConfig, u: HeatUniforms, clip: THREE.Plane[]): ContainerModel {
  const spec = CONTAINERS[cfg.container];
  const size = spec.sizes[cfg.size];
  const r = size.r * S;
  const h = size.h * S;
  const D = (cfg.holeMm / 1000) * S;
  const L = (cfg.neckMm / 1000) * S;
  const m = maps();
  const group = new THREE.Group();
  const lid = new THREE.Group();
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  let bodyMat: THREE.MeshStandardMaterial;
  let bodyGeo: THREE.BufferGeometry;
  let outerR = r + 0.02;
  let lidR = r;

  if (cfg.container === "glass") {
    const t = 0.028;
    const R = r + t;
    outerR = R;
    lidR = r * 0.88;
    const nk = r * 0.86;
    const pts = [V2(0, 0.022), V2(R * 0.7, 0.018), V2(R * 0.84, 0), V2(R * 0.94, 0.012), V2(R, 0.07)];
    // едва заметная волнистость ручной отливки
    for (let i = 1; i < 14; i++) pts.push(V2(R + Math.sin(i * 1.9) * 0.0016, 0.07 + ((h * 0.8 - 0.07) * i) / 14));
    pts.push(V2(R, h * 0.8), V2(R * 0.985, h * 0.835), V2(R * 0.94, h * 0.868), V2(nk + t, h * 0.895), V2(nk + t, h * 0.925));
    for (let i = 0; i < 4; i++) pts.push(V2(nk + t + (i % 2 ? 0.014 : 0), h * (0.93 + i * 0.014)));
    pts.push(V2(nk + t, h * 0.985), V2(nk + t * 0.5, h), V2(nk, h * 0.99), V2(nk, h * 0.9), V2(r * 0.93, h * 0.865), V2(r * 0.975, h * 0.825), V2(r, h * 0.78));
    pts.push(V2(r, 0.1), V2(r * 0.95, 0.055), V2(r * 0.8, 0.045), V2(0, 0.055));
    bodyGeo = lathe(pts, 128);
    const g = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
      transmission: 1,
      thickness: 0.09,
      ior: 1.52,
      attenuationColor: new THREE.Color(0xa9d8c4),
      attenuationDistance: 1.1,
      roughnessMap: m.wear,
      bumpMap: m.wear,
      bumpScale: 0.35,
      specularIntensity: 1,
      envMapIntensity: 1.5,
    });
    g.depthWrite = false;
    bodyMat = g;
    heatify(bodyMat, u, "body", { glass: true });
  } else if (cfg.container === "alu") {
    outerR = r + 0.004;
    lidR = r * 0.86;
    const pts = [V2(0, 0.075), V2(r * 0.5, 0.06), V2(r * 0.72, 0.012), V2(r * 0.77, 0), V2(r * 0.82, 0.012), V2(r * 0.97, 0.1), V2(r, 0.15)];
    for (let i = 1; i < 10; i++) pts.push(V2(r, 0.15 + ((h * 0.86 - 0.15) * i) / 10));
    pts.push(V2(r, h * 0.86), V2(r * 0.97, h * 0.905), V2(r * 0.87, h * 0.975), V2(lidR, h * 0.985), V2(lidR + 0.012, h * 0.995), V2(lidR, h * 1.004));
    bodyGeo = lathe(pts, 96);
    // печать — только на цилиндрической части, UV по высоте
    const pos = bodyGeo.attributes.position;
    const uv = bodyGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) uv.setY(i, THREE.MathUtils.clamp((pos.getY(i) / h - 0.09) / 0.8, 0.002, 0.998));
    bodyMat = new THREE.MeshPhysicalMaterial({
      map: m.label,
      metalness: 0.85,
      roughness: 0.42,
      roughnessMap: m.brushed,
      bumpMap: m.scratch,
      bumpScale: 0.25,
      clearcoat: 0.5,
      clearcoatRoughness: 0.25,
      side: THREE.DoubleSide,
      envMapIntensity: 1.3,
    });
    heatify(bodyMat, u, "body", { paint: true });
  } else {
    outerR = r + 0.02;
    const pts = [V2(0, 0.03), V2(r * 0.6, 0.03), V2(r * 0.63, 0.018), V2(r * 0.93, 0.018), V2(r * 0.95, 0), V2(r + 0.022, 0), V2(r + 0.024, 0.026), V2(r, 0.034), V2(r, h * 0.16)];
    // зиги (рёбра жёсткости) консервной банки
    const ribs = Math.max(5, Math.round(h * 9));
    const y0 = h * 0.18;
    const y1 = h * 0.82;
    for (let i = 0; i <= ribs * 8; i++) {
      const k = i / (ribs * 8);
      pts.push(V2(r - 0.011 * (0.5 - 0.5 * Math.cos(k * ribs * Math.PI * 2)), y0 + (y1 - y0) * k));
    }
    pts.push(V2(r, h * 0.84), V2(r, h - 0.034), V2(r + 0.022, h - 0.03), V2(r + 0.024, h), V2(r + 0.01, h + 0.008), V2(r, h));
    bodyGeo = lathe(crisp(pts), 128);
    bodyMat = new THREE.MeshStandardMaterial({
      color: 0xc7c8c4,
      metalness: 1,
      roughness: 0.5,
      roughnessMap: m.brushed,
      bumpMap: m.scratch,
      bumpScale: 0.4,
      side: THREE.DoubleSide,
      envMapIntensity: 1.35,
    });
    heatify(bodyMat, u, "body", { temper: true });
  }
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = cfg.container !== "glass";
  body.receiveShadow = true;
  body.renderOrder = 1;
  group.add(body);
  mats.push(bodyMat);
  geos.push(bodyGeo);

  // ---------- крышка с отверстием и патрубком ----------
  const wall = 0.012;
  const hr = D / 2;
  const top = 0.012;
  let lp: THREE.Vector2[];
  if (cfg.container === "glass") {
    const R = lidR + 0.062;
    const sk = 0.135;
    lp = [V2(R - 0.012, -sk), V2(R + 0.006, -sk), V2(R + 0.006, -sk + 0.018), V2(R, -sk + 0.024), V2(R, -0.012), V2(R - 0.014, top), V2(R - 0.05, top), V2(R - 0.062, top - 0.007), V2(hr + wall + 0.012, top - 0.007)];
  } else {
    const R = cfg.container === "alu" ? lidR : r - 0.004;
    lp = [V2(R, 0.006), V2(R - 0.012, 0.008), V2(R - 0.022, -0.028), V2(R - 0.05, -0.028), V2(R - 0.065, -0.016), V2(hr + wall + 0.012, -0.016)];
  }
  const yT = lp[lp.length - 1].y;
  if (L > 0.001) lp.push(V2(hr + wall + 0.004, yT + 0.006), V2(hr + wall, yT + 0.014), V2(hr + wall, yT + L), V2(hr, yT + L), V2(hr, yT - 0.02));
  else lp.push(V2(hr + 0.008, yT + 0.002), V2(hr, yT + 0.004), V2(hr, yT - 0.012));
  const lidGeo = lathe(crisp(lp), 96);
  const lidMat = new THREE.MeshStandardMaterial({
    color: cfg.container === "glass" ? 0xd8c9a0 : 0xc9cac7,
    metalness: 1,
    roughness: 0.46,
    roughnessMap: m.brushed,
    bumpMap: m.scratch,
    bumpScale: 0.35,
    side: THREE.DoubleSide,
    envMapIntensity: 1.35,
  });
  heatify(lidMat, u, "lid", { temper: cfg.container !== "alu" });
  const lidMesh = new THREE.Mesh(lidGeo, lidMat);
  lidMesh.castShadow = true;
  lidMesh.receiveShadow = true;
  lid.add(lidMesh);
  mats.push(lidMat);
  geos.push(lidGeo);

  if (cfg.container === "glass") {
    // накатка по юбке крышки
    const kn = new THREE.InstancedMesh(new THREE.BoxGeometry(0.008, 0.085, 0.012), lidMat, 72);
    const o = new THREE.Object3D();
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      o.position.set(Math.cos(a) * (lidR + 0.063), -0.062, Math.sin(a) * (lidR + 0.063));
      o.rotation.y = -a;
      o.updateMatrix();
      kn.setMatrixAt(i, o.matrix);
    }
    lid.add(kn);
    geos.push(kn.geometry);
  }
  lid.position.y = h;
  group.add(lid);

  const lidY = h + yT;
  const neckTop = lidY + L;
  const pr = Math.min(lidR * 0.72, hr + wall + (lidR - hr) * 0.45);
  const ang = 0.75;
  const probes = [
    new THREE.Vector3(Math.cos(ang) * pr, lidY + 0.012, -Math.sin(ang) * pr),
    new THREE.Vector3(outerR * Math.cos(0.5), h * 0.72, -outerR * Math.sin(0.5)),
    new THREE.Vector3(outerR * Math.cos(0.25), h * 0.2, -outerR * Math.sin(0.25)),
  ];

  return {
    group,
    lid,
    body,
    r,
    h,
    D,
    lidY,
    neckTop,
    outerR,
    probes,
    setCutaway(on) {
      if (cfg.container === "glass") return;
      bodyMat.clippingPlanes = on ? clip : null;
      bodyMat.clipIntersection = true;
      bodyMat.needsUpdate = true;
    },
    dispose() {
      mats.forEach((x) => x.dispose());
      geos.forEach((x) => x.dispose());
    },
  };
}
