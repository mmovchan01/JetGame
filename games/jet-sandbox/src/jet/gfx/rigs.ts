import * as THREE from "three";
import { add, box, clickable, cyl, lathe, mesh, sphere, std, torus, tube } from "./build";
import * as T from "./textures";
import { BENCH_Y } from "./workshop";

export const TRACK = { start: -0.62, end: 0.9, z: 0.08 };

export function buildRigs() {
  const scratch = T.scratchTex();
  const steel = std(0xc2c7cf, 0.36, 0.95, { roughnessMap: scratch });
  const dark = std(0x23262c, 0.5, 0.6, { roughnessMap: scratch });
  const black = std(0x121214, 0.6);
  const red = new THREE.MeshPhysicalMaterial({ color: 0xc22a1e, roughness: 0.3, clearcoat: 0.7 });
  const white = new THREE.MeshPhysicalMaterial({ color: 0xe9e7e0, roughness: 0.28, clearcoat: 0.6 });
  const water = new THREE.MeshPhysicalMaterial({ color: 0x9fd4ee, roughness: 0.02, transparent: true, opacity: 0.45, clearcoat: 1, envMapIntensity: 2.2, depthWrite: false });
  const clear = new THREE.MeshPhysicalMaterial({ color: 0xe6f4f8, roughness: 0.06, transparent: true, opacity: 0.2, clearcoat: 1, envMapIntensity: 2, depthWrite: false, side: THREE.DoubleSide });

  // ---------- керамическая плитка ----------
  const tile = new THREE.Group();
  add(tile, box(0.2, 0.01, 0.2, new THREE.MeshPhysicalMaterial({
    map: T.textCanvas(256, 256, "#d7d2c4", () => {}, 2.2),
    roughness: 0.22,
    clearcoat: 0.8,
  }), 0.003), 0, 0.005, 0);

  // ---------- весы ----------
  const scale = new THREE.Group();
  add(scale, box(0.21, 0.034, 0.24, white, 0.012), 0, 0.022, 0.012);
  for (const x of [-0.085, 0.085]) for (const z of [-0.085, 0.11]) add(scale, cyl(0.01, 0.012, 0.006, black), x, 0.003, z);
  add(scale, cyl(0.02, 0.02, 0.008, black), 0, 0.042, -0.012);
  add(scale, cyl(0.086, 0.086, 0.006, steel, 64), 0, 0.048, -0.012);
  const [lcdC, lcd] = T.canvas(256, 96);
  const lcdTex = T.texture(lcdC);
  const screen = mesh(new THREE.PlaneGeometry(0.088, 0.031), new THREE.MeshBasicMaterial({ map: lcdTex, toneMapped: false }), false, false);
  screen.rotation.x = -1.05;
  add(scale, screen, -0.022, 0.0408, 0.117);
  add(scale, box(0.096, 0.006, 0.039, black, 0.002), -0.022, 0.0368, 0.1155).rotation.x = 0.52;
  const tare = add(scale, cyl(0.012, 0.012, 0.007, red), 0.058, 0.042, 0.11);
  add(scale, cyl(0.009, 0.009, 0.007, dark), 0.086, 0.042, 0.11);
  clickable(tare, "tare", "Обнулить весы (тара)");
  let lcdText = "";
  const setReading = (text: string) => {
    if (text === lcdText) return;
    lcdText = text;
    lcd.fillStyle = "#a9c7a0";
    lcd.fillRect(0, 0, 256, 96);
    lcd.fillStyle = "#14240f";
    lcd.font = '600 58px "IBM Plex Mono", monospace';
    lcd.textAlign = "right";
    lcd.textBaseline = "middle";
    lcd.fillText(text, 236, 52);
    lcd.font = '600 18px "IBM Plex Sans", sans-serif';
    lcd.textAlign = "left";
    lcd.fillText("ТЯГА гс", 10, 16);
    lcdTex.needsUpdate = true;
  };
  setReading("0.0");

  // ---------- рельсы и тележка ----------
  const track = new THREE.Group();
  const x0 = TRACK.start - 0.14;
  const x1 = TRACK.end + 0.14;
  const len = x1 - x0;
  const mid = (x0 + x1) / 2;
  for (const z of [-0.052, 0.052]) {
    add(track, box(len, 0.007, 0.007, steel), mid, 0.0095, z);
    add(track, box(len, 0.004, 0.016, steel), mid, 0.008, z);
  }
  const sleeper = std(0x6e4a2e, 0.75);
  for (let x = x0 + 0.04; x < x1; x += 0.115) add(track, box(0.024, 0.006, 0.145, sleeper, 0.001), x, 0.003, 0);
  for (const x of [x0, x1]) {
    add(track, box(0.02, 0.05, 0.14, dark, 0.004), x, 0.028, 0);
    add(track, box(0.012, 0.028, 0.1, black, 0.004), x + (x === x0 ? 0.015 : -0.015), 0.032, 0);
  }
  const marks = mesh(new THREE.PlaneGeometry(TRACK.end - TRACK.start, 0.03), std(0xffffff, 0.5, 0.1, { map: T.rulerTex(Math.round((TRACK.end - TRACK.start) * 100)) }), false, true);
  marks.rotation.x = -Math.PI / 2;
  add(track, marks, (TRACK.start + TRACK.end) / 2, 0.0022, 0.092);
  track.position.set(0, BENCH_Y, TRACK.z);

  const cart = new THREE.Group();
  const wheels: THREE.Object3D[] = [];
  add(cart, box(0.17, 0.007, 0.088, steel, 0.002), 0, 0.04, 0);
  for (const x of [-0.062, 0.062]) {
    add(cart, cyl(0.0035, 0.0035, 0.118, dark, 12), x, 0.031, 0).rotation.x = Math.PI / 2;
    for (const z of [-0.052, 0.052]) {
      const w = add(cart, new THREE.Group(), x, 0.031, z);
      add(w, cyl(0.018, 0.018, 0.008, black, 40)).rotation.x = Math.PI / 2;
      add(w, cyl(0.009, 0.009, 0.01, steel, 24)).rotation.x = Math.PI / 2;
      add(w, box(0.0028, 0.03, 0.0102, steel));
      add(w, box(0.03, 0.0028, 0.0102, steel));
      wheels.push(w);
    }
  }
  const cradle = new THREE.Group();
  cart.add(cradle);
  cart.position.set(TRACK.start, BENCH_Y, TRACK.z);
  clickable(cart, "cartReset", "Вернуть тележку на старт");

  /** Ложемент и хомуты под размер банки (ось банки вдоль x). */
  const fitCradle = (R: number, H: number) => {
    for (const c of [...cradle.children]) {
      cradle.remove(c);
      c.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    }
    const axis = 0.052 + R;
    for (const x of [-H * 0.28, H * 0.28]) {
      for (const s of [-1, 1]) {
        const block = add(cradle, box(0.014, 0.022, 0.03, sleeper, 0.002), x, 0.052, s * R * 0.62);
        block.rotation.x = -s * 0.55;
      }
      const strap = torus(R + 0.0035, 0.0018, steel, Math.PI, 40);
      strap.rotation.y = Math.PI / 2;
      add(cradle, strap, x, axis, 0);
      for (const s of [-1, 1]) add(cradle, box(0.01, axis - 0.044, 0.003, steel), x, 0.044 + (axis - 0.044) / 2, s * (R + 0.0035));
    }
    return axis;
  };

  // ---------- длинная зажигалка (носик смотрит по +x) ----------
  const lighter = new THREE.Group();
  add(lighter, box(0.082, 0.02, 0.03, red, 0.008), -0.122, 0, 0);
  add(lighter, box(0.03, 0.026, 0.024, black, 0.006), -0.072, -0.002, 0);
  add(lighter, tube([[-0.095, -0.01, 0], [-0.082, -0.026, 0], [-0.06, -0.014, 0]], 0.0035, black, 20));
  add(lighter, cyl(0.0042, 0.0042, 0.058, steel, 16), -0.03, 0, 0).rotation.z = Math.PI / 2;
  add(lighter, cyl(0.0055, 0.0055, 0.01, dark, 16), 0, 0, 0).rotation.z = Math.PI / 2;
  const lighterTip = add(lighter, new THREE.Object3D(), 0.006, 0, 0);
  clickable(lighter, "ignite", "Зажигалка — поджечь");

  // ---------- колпачок-гаситель ----------
  const cup = new THREE.Group();
  add(cup, lathe([[0.031, 0], [0.033, 0.002], [0.03, 0.04], [0.022, 0.047], [0, 0.049]], std(0xd0d4da, 0.26, 0.95, { roughnessMap: scratch, side: THREE.DoubleSide }), 40));
  add(cup, sphere(0.008, black), 0, 0.054, 0);
  clickable(cup, "cover", "Колпачок — накрыть отверстие");

  // ---------- бутылка с водой ----------
  const flask = new THREE.Group();
  const shell = new THREE.MeshPhysicalMaterial({ color: 0x8fc8ee, roughness: 0.15, transparent: true, opacity: 0.55, clearcoat: 1, depthWrite: false });
  add(flask, lathe([[0, 0], [0.03, 0], [0.033, 0.008], [0.033, 0.11], [0.02, 0.135], [0.012, 0.14], [0.012, 0.15]], shell, 32));
  add(flask, cyl(0.029, 0.029, 0.075, water), 0, 0.042, 0);
  add(flask, cyl(0.014, 0.014, 0.014, std(0x1f5f9e, 0.4)), 0, 0.156, 0);
  add(flask, cyl(0.003, 0.006, 0.03, white, 12), 0, 0.176, 0);
  const flaskTip = add(flask, new THREE.Object3D(), 0, 0.192, 0);
  clickable(flask, "splash", "Бутылка — облить водой");

  // ---------- лоток с водой ----------
  const bath = new THREE.Group();
  const tray = mesh(new THREE.CylinderGeometry(1, 0.94, 0.03, 64, 1, true), clear, false, false);
  add(bath, tray, 0, 0.026, 0);
  add(bath, cyl(0.945, 0.945, 0.005, white, 64), 0, 0.012, 0);
  const rim = torus(1, 0.022, white, Math.PI * 2, 72);
  rim.rotation.x = Math.PI / 2;
  add(bath, rim, 0, 0.041, 0);
  const surface = mesh(new THREE.CircleGeometry(0.985, 64), water, false, false);
  surface.rotation.x = -Math.PI / 2;
  add(bath, surface, 0, 0.034, 0);

  // ---------- капельница ----------
  const drip = new THREE.Group();
  add(drip, box(0.1, 0.012, 0.09, dark, 0.004), 0, 0.006, 0);
  add(drip, cyl(0.005, 0.005, 0.3, steel), -0.025, 0.16, 0);
  add(drip, box(0.05, 0.012, 0.016, dark), -0.002, 0.27, 0);
  add(drip, cyl(0.02, 0.02, 0.085, clear, 32), 0.03, 0.27, 0);
  add(drip, cyl(0.0185, 0.0185, 0.052, water), 0.03, 0.256, 0);
  add(drip, cyl(0.021, 0.021, 0.006, red), 0.03, 0.315, 0);
  add(drip, cyl(0.004, 0.008, 0.022, clear, 16), 0.03, 0.217, 0);
  add(drip, cyl(0.007, 0.007, 0.012, red, 16), 0.03, 0.2, 0);
  const hoseMat = new THREE.MeshPhysicalMaterial({ color: 0xd9ecf2, roughness: 0.1, transparent: true, opacity: 0.55, clearcoat: 1 });
  let hose: THREE.Mesh | null = null;
  /** Шланг от капельницы к крышке (координаты мира). */
  const setHose = (target: THREE.Vector3 | null) => {
    if (hose) {
      drip.remove(hose);
      hose.geometry.dispose();
      hose = null;
    }
    if (!target) return;
    const a = new THREE.Vector3(0.03, 0.194, 0);
    const b = drip.worldToLocal(target.clone());
    hose = tube(
      [a.toArray(), [a.x + (b.x - a.x) * 0.2, a.y - 0.05, b.z * 0.2], [b.x - (b.x - a.x) * 0.2, b.y + 0.045, b.z * 0.85], b.toArray()],
      0.0025,
      hoseMat,
      48,
    );
    drip.add(hose);
  };

  return { tile, scale, setReading, track, cart, wheels, fitCradle, lighter, lighterTip, cup, flask, flaskTip, bath, drip, setHose };
}
