import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export const std = (color: THREE.ColorRepresentation, roughness = 0.6, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export function add<T extends THREE.Object3D>(parent: THREE.Object3D, obj: T, x = 0, y = 0, z = 0): T {
  obj.position.set(x, y, z);
  parent.add(obj);
  return obj;
}

export function mesh(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], cast = true, receive = true) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

export const box = (w: number, h: number, d: number, mat: THREE.Material | THREE.Material[], r = 0) =>
  mesh(r > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)) : new THREE.BoxGeometry(w, h, d), mat);

export const cyl = (rt: number, rb: number, h: number, mat: THREE.Material | THREE.Material[], seg = 32, open = false) =>
  mesh(new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), mat);

export const sphere = (r: number, mat: THREE.Material, seg = 24) => mesh(new THREE.SphereGeometry(r, seg, seg / 2), mat);

export const torus = (r: number, tube: number, mat: THREE.Material, arc = Math.PI * 2, seg = 48) =>
  mesh(new THREE.TorusGeometry(r, tube, 10, seg, arc), mat);

export const lathe = (pts: [number, number][], mat: THREE.Material, seg = 64, start = 0, length = Math.PI * 2) =>
  mesh(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg, start, length), mat);

export const tube = (pts: [number, number, number][], radius: number, mat: THREE.Material, seg = 64, closed = false) =>
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed, "catmullrom", 0.3), seg, radius, 14, closed), mat);

export function extrude(shape: THREE.Shape, depth: number, mat: THREE.Material, bevel = 0.001) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 16,
  });
  g.translate(0, 0, -depth / 2);
  return mesh(g, mat);
}

/** Освобождает геометрии поддерева (материалы и текстуры общие). */
export function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    if (c instanceof THREE.Mesh || c instanceof THREE.Points) c.geometry.dispose();
  });
}

/** Пометка объекта как кликабельного. */
export function clickable(o: THREE.Object3D, action: string, label: string) {
  o.userData.action = action;
  o.userData.label = label;
  return o;
}
