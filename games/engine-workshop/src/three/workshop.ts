/**
 * Мастерская: процедурная 3D-сцена ночного гаража.
 * Никаких внешних ассетов — все текстуры и модели генерируются кодом.
 */
import * as THREE from 'three';
import type { LevelDef } from '../game/engines';

export interface Interactable {
  id: string;
  label: string;
  pos: THREE.Vector3;
}

export interface RenderState {
  fuelCmd: number;
  spark: boolean;
  running: boolean;
  flame: number;       // 0..1 интенсивность пламени
  flamePos: number;    // 0..1 положение пламени вдоль канала
  exhaust: number;     // 0..1 расход выхлопа
  exhaustTemp: number; // °C
  wallTemp: number;    // °C
  wallTint: string;
  soot: number;
  freq: number;
  pressure: number;
  thrust: number;
  egt: number;
  rpm: number;
  mach: number;
  choked: boolean;
  onStand: boolean;
  quality: 'low' | 'med' | 'high';
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, x: c.getContext('2d')! };
}

function woodTexture(): THREE.Texture {
  const { c, x } = makeCanvas(512, 512);
  x.fillStyle = '#4a3524';
  x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const y = Math.random() * 512;
    x.strokeStyle = `rgba(${30 + Math.random() * 60},${18 + Math.random() * 40},${8 + Math.random() * 25},${0.05 + Math.random() * 0.25})`;
    x.lineWidth = 0.6 + Math.random() * 2.4;
    x.beginPath();
    x.moveTo(0, y);
    for (let px = 0; px <= 512; px += 32) x.lineTo(px, y + Math.sin(px * 0.02 + i) * 3 + (Math.random() - 0.5) * 2);
    x.stroke();
  }
  // масляные пятна
  for (let i = 0; i < 14; i++) {
    const g = x.createRadialGradient(Math.random() * 512, Math.random() * 512, 2, Math.random() * 512, Math.random() * 512, 30 + Math.random() * 70);
    g.addColorStop(0, 'rgba(10,8,6,0.55)');
    g.addColorStop(1, 'rgba(10,8,6,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 512, 512);
  }
  // царапины
  for (let i = 0; i < 60; i++) {
    x.strokeStyle = `rgba(200,190,170,${0.03 + Math.random() * 0.09})`;
    x.lineWidth = 0.5;
    const sx = Math.random() * 512, sy = Math.random() * 512;
    x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + (Math.random() - 0.5) * 120, sy + (Math.random() - 0.5) * 40); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function concreteTexture(): THREE.Texture {
  const { c, x } = makeCanvas(512, 512);
  x.fillStyle = '#2b2b2d';
  x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    const v = 30 + Math.random() * 45;
    x.fillStyle = `rgba(${v},${v},${v + 3},${0.25 + Math.random() * 0.4})`;
    x.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  for (let i = 0; i < 8; i++) {
    x.strokeStyle = 'rgba(15,15,16,0.6)';
    x.lineWidth = 1 + Math.random() * 2;
    x.beginPath();
    x.moveTo(0, Math.random() * 512);
    x.bezierCurveTo(180, Math.random() * 512, 320, Math.random() * 512, 512, Math.random() * 512);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function metalTexture(): THREE.Texture {
  const { c, x } = makeCanvas(256, 256);
  x.fillStyle = '#6b6f74';
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const v = 60 + Math.random() * 120;
    x.fillStyle = `rgba(${v},${v},${v},0.25)`;
    x.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 12, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function radialSprite(inner: string, outer: string): THREE.Texture {
  const { c, x } = makeCanvas(128, 128);
  const g = x.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Workshop {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  clock = new THREE.Clock();
  private keys: Record<string, boolean> = {};
  private yaw = 0;
  private pitch = 0;
  private pos = new THREE.Vector3(0, 1.62, 2.4);
  private bob = 0;
  private ray = new THREE.Raycaster();
  private interactables: { id: string; label: string; obj: THREE.Object3D; r: number }[] = [];
  private engineGroup = new THREE.Group();
  private engineOnStand = false;
  private level: LevelDef | null = null;
  private flame: THREE.Sprite | null = null;
  private flameCore: THREE.Sprite | null = null;
  private exhaust: THREE.Mesh | null = null;
  private shimmer: THREE.Mesh | null = null;
  private diamonds: THREE.Mesh | null = null;
  private panelCanvas: HTMLCanvasElement;
  private panelTex: THREE.CanvasTexture;
  private panelCtx: CanvasRenderingContext2D;
  private glassMat: THREE.MeshPhysicalMaterial | null = null;
  private rimMat: THREE.MeshStandardMaterial | null = null;
  private partsGroup = new THREE.Group();
  private lampLight: THREE.SpotLight;
  private engineMeshes: THREE.Object3D[] = [];
  private lastStep = 0;
  onInteract: ((id: string) => void) | null = null;
  onFootstep: (() => void) | null = null;
  quality: 'low' | 'med' | 'high' = 'med';
  frameTimes: number[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.6;
    this.camera = new THREE.PerspectiveCamera(68, 1, 0.02, 60);
    this.camera.position.copy(this.pos);
    this.buildRoom();
    this.buildBench();
    this.buildStand();
    this.scene.add(this.engineGroup);
    this.scene.add(this.partsGroup);
    this.engineGroup.visible = false;

    // приборная панель стенда
    const { c, x } = makeCanvas(512, 320);
    this.panelCanvas = c;
    this.panelCtx = x;
    this.panelTex = new THREE.CanvasTexture(c);
    this.panelTex.colorSpace = THREE.SRGBColorSpace;
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.39),
      new THREE.MeshStandardMaterial({ map: this.panelTex, roughness: 0.55, metalness: 0.1, emissive: 0xffffff, emissiveMap: this.panelTex, emissiveIntensity: 0.35 }),
    );
    panel.position.set(0, 1.32, -0.62);
    panel.rotation.x = -0.32;
    panel.name = 'panel';
    this.scene.add(panel);
    this.drawPanel({
      fuelCmd: 0, spark: false, running: false, flame: 0, flamePos: 0, exhaust: 0,
      exhaustTemp: 20, wallTemp: 20, wallTint: '#8d949c', soot: 0, freq: 0,
      pressure: 101325, thrust: 0, egt: 20, rpm: 0, mach: 0, choked: false,
      onStand: false, quality: 'med',
    });

    this.lampLight = new THREE.SpotLight(0xffc98a, 26, 9, 0.72, 0.42, 1.6);
    this.lampLight.position.set(-0.35, 2.24, 0.35);
    this.lampLight.target.position.set(-0.35, 0.9, 0.1);
    this.lampLight.castShadow = true;
    this.lampLight.shadow.mapSize.set(1024, 1024);
    this.lampLight.shadow.bias = -0.002;
    this.scene.add(this.lampLight, this.lampLight.target);

    // свет над испытательным стендом
    const standLight = new THREE.PointLight(0xffe0b8, 6, 4, 1.6);
    standLight.position.set(1.4, 1.9, -0.2);
    this.scene.add(standLight);
  }

  // ---------- сцена ----------
  private buildRoom() {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 8),
      new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.94, metalness: 0.02 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x3a3a38, roughness: 0.95 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(9, 3.4), wallMat);
    back.position.set(0, 1.7, -1.9);
    back.receiveShadow = true;
    this.scene.add(back);
    const left = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.4), wallMat);
    left.position.set(-3.2, 1.7, 1);
    left.rotation.y = Math.PI / 2;
    this.scene.add(left);
    const right = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.4), wallMat);
    right.position.set(3.2, 1.7, 1);
    right.rotation.y = -Math.PI / 2;
    this.scene.add(right);
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(9, 8), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 1 }));
    ceiling.position.set(0, 3.35, 1);
    ceiling.rotation.x = Math.PI / 2;
    this.scene.add(ceiling);

    this.scene.add(new THREE.HemisphereLight(0x6d7890, 0x2a241e, 1.3));
    const fill = new THREE.PointLight(0x6f86b8, 5, 7, 2);
    fill.position.set(2.4, 2.1, 2.6);
    this.scene.add(fill);

    // подвесной рабочий светильник
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.19, 0.17, 24, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x2f3236, roughness: 0.55, metalness: 0.7, side: THREE.DoubleSide }),
    );
    shade.position.set(-0.35, 2.24, 0.35);
    this.scene.add(shade);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0 }),
    );
    bulb.position.set(-0.35, 2.17, 0.35);
    this.scene.add(bulb);
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.004, 1.1, 6),
      new THREE.MeshStandardMaterial({ color: 0x101010 }),
    );
    cord.position.set(-0.35, 2.87, 0.35);
    this.scene.add(cord);

    // стеллаж с банками
    const shelfMat = new THREE.MeshStandardMaterial({ map: metalTexture(), roughness: 0.75, metalness: 0.55 });
    for (let i = 0; i < 2; i++) {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.03, 0.34), shelfMat);
      shelf.position.set(2.0, 1.15 + i * 0.55, -1.6);
      shelf.castShadow = true;
      this.scene.add(shelf);
    }
    for (let i = 0; i < 7; i++) {
      const can = new THREE.Mesh(
        new THREE.CylinderGeometry(0.045, 0.045, 0.15 + Math.random() * 0.08, 14),
        new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.08 + Math.random() * 0.1, 0.35, 0.22), roughness: 0.6, metalness: 0.6 }),
      );
      can.position.set(1.1 + i * 0.3, 1.25 + (i % 2) * 0.55, -1.6);
      can.castShadow = true;
      this.scene.add(can);
    }
  }

  private buildBench() {
    const topMat = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.82, metalness: 0.05 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.06, 0.8), topMat);
    top.position.set(-0.35, 0.92, 0.35);
    top.castShadow = true; top.receiveShadow = true;
    this.scene.add(top);
    const legMat = new THREE.MeshStandardMaterial({ map: metalTexture(), roughness: 0.6, metalness: 0.75 });
    for (const dx of [-1.55, 0.85]) {
      for (const dz of [-0.28, 0.28]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.89, 0.05), legMat);
        leg.position.set(-0.35 + dx, 0.445, 0.35 + dz);
        leg.castShadow = true;
        this.scene.add(leg);
      }
    }
    const lower = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.03, 0.7), legMat);
    lower.position.set(-0.35, 0.28, 0.35);
    this.scene.add(lower);

    // кондуктор (сборочный стенд) на верстаке
    const jig = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.02, 0.34), new THREE.MeshStandardMaterial({ color: 0x3d4146, roughness: 0.5, metalness: 0.8 }));
    jig.position.set(-0.95, 0.97, 0.3);
    jig.castShadow = true;
    jig.name = 'jig';
    this.scene.add(jig);
    for (const dx of [-0.2, 0.2]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8), legMat);
      post.position.set(-0.95 + dx, 1.11, 0.44);
      this.scene.add(post);
    }
    this.interactables.push({ id: 'jig', label: 'кондуктор — установить деталь', obj: jig, r: 0.55 });

    // лоток с деталями
    const tray = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.03, 0.3), new THREE.MeshStandardMaterial({ color: 0x5a4a33, roughness: 0.9 }));
    tray.position.set(0.55, 0.96, 0.32);
    tray.receiveShadow = true;
    this.scene.add(tray);
    this.partsGroup.position.set(0, 0, 0);
  }

  private buildStand() {
    const mat = new THREE.MeshStandardMaterial({ map: metalTexture(), roughness: 0.55, metalness: 0.8 });
    const frame = new THREE.Group();
    // стойка
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.5, 0.09), mat);
    post.position.set(1.95, 0.75, -0.75);
    post.castShadow = true;
    frame.add(post);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.6), mat);
    base.position.set(1.95, 0.03, -0.75);
    base.receiveShadow = true;
    frame.add(base);
    // рама с датчиком тяги
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.06), mat);
    arm.position.set(1.72, 1.0, -0.4);
    frame.add(arm);
    const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 16), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.95 }));
    cell.position.set(1.95, 1.0, -0.36);
    frame.add(cell);
    // силовой щит (против отдачи)
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.02), new THREE.MeshStandardMaterial({ color: 0x30343a, roughness: 0.7, metalness: 0.6 }));
    plate.position.set(1.95, 1.0, -0.15);
    plate.castShadow = true;
    frame.add(plate);
    this.scene.add(frame);

    // пульт с приборами
    const desk = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.35), mat);
    desk.position.set(1.95, 1.1, -0.75);
    desk.rotation.x = 0.25;
    frame.add(desk);

    // органы управления: кнопка зажигания, регулятор подачи, рычаг
    this.makeControl('ignition', new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 18), new THREE.MeshStandardMaterial({ color: 0xb02a1e, roughness: 0.4, metalness: 0.2 })), new THREE.Vector3(1.78, 1.15, -0.62));
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.05, 20), new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.5, metalness: 0.6 }));
    this.makeControl('fuel', knob, new THREE.Vector3(2.05, 1.15, -0.62));
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.03), new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5, metalness: 0.7 }));
    this.makeControl('throttle', lever, new THREE.Vector3(2.22, 1.16, -0.62));
    this.makeControl('bleed', new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.025, 16), new THREE.MeshStandardMaterial({ color: 0x2f7d4f, roughness: 0.4 })), new THREE.Vector3(1.68, 1.14, -0.82));

    this.interactables.push({ id: 'stand', label: 'стенд — установить двигатель', obj: plate, r: 1.0 });
  }

  private makeControl(id: string, mesh: THREE.Mesh, pos: THREE.Vector3) {
    mesh.position.copy(pos);
    mesh.castShadow = true;
    mesh.name = id;
    this.scene.add(mesh);
    this.interactables.push({ id, label: id, obj: mesh, r: 0.42 });
  }

  // ---------- детали уровня ----------
  setLevel(level: LevelDef) {
    this.level = level;
    this.clearParts();
    const n = level.parts.length;
    level.parts.forEach((p, i) => {
      const g = this.makePartMesh(p.kind, p.name);
      const row = Math.floor(i / 4);
      const col = i % 4;
      g.position.set(0.28 + col * 0.19, 1.02, 0.26 + row * 0.12);
      g.rotation.y = rand(-0.4, 0.4);
      g.castShadow = true;
      g.userData.partId = p.id;
      g.userData.baseY = g.position.y;
      this.partsGroup.add(g);
      this.interactables.push({ id: `part:${p.id}`, label: p.name, obj: g, r: 0.4 });
    });
    void n;
  }

  private makePartMesh(kind: string, name: string): THREE.Group {
    const g = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ map: metalTexture(), roughness: 0.45, metalness: 0.9 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08d4a, roughness: 0.35, metalness: 0.95 });
    const plastic = new THREE.MeshStandardMaterial({ color: 0xd8d3c6, roughness: 0.7, metalness: 0.02 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xdfeef0, roughness: 0.06, metalness: 0, transmission: 0.92, thickness: 0.01, ior: 1.5 });
    switch (kind) {
      case 'jar': {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.105, 24, 1, true), glass);
        b.position.y = 0.055;
        g.add(b);
        const bot = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.006, 24), glass);
        bot.position.y = 0.003;
        g.add(bot);
        break;
      }
      case 'neck': {
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.06, 16), brass);
        t.rotation.z = Math.PI / 2;
        t.position.y = 0.02;
        g.add(t);
        const f = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 20), brass);
        f.position.y = 0.006;
        g.add(f);
        break;
      }
      case 'valve': {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.002, 0.038), brass);
        p.position.y = 0.012;
        g.add(p);
        const h = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 8), steel);
        h.rotation.z = Math.PI / 2;
        g.add(h);
        break;
      }
      case 'tube': {
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.34, 20, 1, true), plastic);
        t.rotation.z = Math.PI / 2;
        t.position.y = 0.02;
        g.add(t);
        break;
      }
      case 'flamechamber': {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 20), steel);
        c.position.y = 0.05;
        g.add(c);
        break;
      }
      case 'compressor': {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.07, 22), steel);
        c.position.y = 0.035;
        g.add(c);
        const vol = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.02, 10, 24), steel);
        vol.rotation.x = Math.PI / 2;
        vol.position.y = 0.035;
        g.add(vol);
        break;
      }
      case 'turbine': {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.06, 22), steel);
        c.position.y = 0.03;
        g.add(c);
        const v = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.018, 10, 24), steel);
        v.rotation.x = Math.PI / 2;
        v.position.y = 0.03;
        g.add(v);
        break;
      }
      case 'combustor': {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.12, 22), new THREE.MeshStandardMaterial({ color: 0x8d6a3c, roughness: 0.5, metalness: 0.85 }));
        c.position.y = 0.06;
        g.add(c);
        break;
      }
      case 'nozzle': {
        const n = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.026, 0.1, 22, 1, true), steel);
        n.rotation.z = Math.PI / 2;
        n.position.y = 0.02;
        g.add(n);
        break;
      }
      case 'injector': {
        const i = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.004, 0.06, 10), brass);
        i.position.y = 0.03;
        g.add(i);
        break;
      }
      case 'shaft': {
        const s = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.28, 12), steel);
        s.rotation.z = Math.PI / 2;
        s.position.y = 0.01;
        g.add(s);
        break;
      }
      case 'bearing': {
        const b = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.012, 10, 20), steel);
        b.rotation.x = Math.PI / 2;
        b.position.y = 0.014;
        g.add(b);
        break;
      }
      case 'fuel': {
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.13, 20), new THREE.MeshStandardMaterial({ color: 0xc23b28, roughness: 0.42, metalness: 0.35 }));
        c.position.y = 0.065;
        g.add(c);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.02, 12), steel);
        cap.position.y = 0.14;
        g.add(cap);
        break;
      }
      default: {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.04), steel);
        b.position.y = 0.02;
        g.add(b);
      }
    }
    g.userData.label = name;
    return g;
  }

  private clearParts() {
    for (const c of [...this.partsGroup.children]) this.partsGroup.remove(c);
    this.interactables = this.interactables.filter((i) => !i.id.startsWith('part:'));
  }

  removePart(id: string) {
    const obj = this.partsGroup.children.find((c) => c.userData.partId === id);
    if (obj) this.partsGroup.remove(obj);
    this.interactables = this.interactables.filter((i) => i.id !== `part:${id}`);
  }

  // ---------- двигатель ----------
  buildEngine(level: LevelDef, mounted: string[]) {
    this.clearEngine();
    this.engineGroup.clear();
    this.engineGroup.visible = true;
    const g = new THREE.Group();
    this.engineMeshes = [];
    const steel = new THREE.MeshStandardMaterial({ map: metalTexture(), roughness: 0.42, metalness: 0.9 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xb08d4a, roughness: 0.32, metalness: 0.95 });
    const plastic = new THREE.MeshStandardMaterial({ color: 0xded8c8, roughness: 0.65, metalness: 0.02 });
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xe6f2f4, roughness: 0.05, metalness: 0, transmission: 0.9, thickness: 0.012, ior: 1.5,
      transparent: true, opacity: 0.55,
    });
    this.glassMat = glass;
    const has = (id: string) => mounted.includes(id);

    if (level.kind === 'pulsejet' && level.id === 1) {
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.11, 26, 1, true), glass);
      jar.position.y = 0.055;
      g.add(jar);
      this.engineMeshes.push(jar);
      const bot = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.006, 26), glass);
      bot.position.y = 0.003;
      g.add(bot);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.06, 16), brass);
      neck.position.y = 0.135;
      g.add(neck);
      this.rimMat = new THREE.MeshStandardMaterial({ color: 0x8a8f95, roughness: 0.4, metalness: 0.9 });
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.004, 8, 26), this.rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.112;
      g.add(rim);
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.0015, 0.016), brass);
      flap.position.set(0.012, 0.162, 0);
      flap.rotation.z = 0.5;
      g.add(flap);
      this.exhaustOrigin = new THREE.Vector3(0.012, 0.168, 0);
      this.flameOrigin = new THREE.Vector3(0, 0.125, 0);
    } else if (level.kind === 'pulsejet' && level.id === 2) {
      const bend = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.02, 12, 24, Math.PI), plastic);
      bend.rotation.set(0, 0, 0);
      bend.position.set(0, 0.12, 0);
      g.add(bend);
      const leg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6, 20, 1, true), plastic);
      leg1.position.set(-0.06, 0.42, 0);
      g.add(leg1);
      const leg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.6, 20, 1, true), plastic);
      leg2.position.set(0.06, 0.42, 0);
      g.add(leg2);
      this.flameOrigin = new THREE.Vector3(0, 0.13, 0);
      this.exhaustOrigin = new THREE.Vector3(0.06, 0.73, 0);
      const inj = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.004, 0.04, 10), brass);
      inj.position.set(0, 0.15, 0);
      g.add(inj);
    } else if (level.kind === 'pulsejet') {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 24, 1, true), steel);
      body.position.y = 0.25;
      g.add(body);
      const bend = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.07, 12, 24, Math.PI), steel);
      bend.position.y = 0.5;
      g.add(bend);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 24, 1, true), steel);
      leg.position.y = 0.9;
      g.add(leg);
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.002, 0.05), brass);
      flap.position.set(0.05, 1.3, 0);
      g.add(flap);
      this.flameOrigin = new THREE.Vector3(0, 0.55, 0);
      this.exhaustOrigin = new THREE.Vector3(0, 1.34, 0);
    } else {
      // турбина/турбореактивный: корпус с осевым компрессором, камерой, турбиной, соплом
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.5, 24), steel);
      core.rotation.z = Math.PI / 2;
      core.position.y = 0.2;
      g.add(core);
      const comp = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.16, 24), steel);
      comp.rotation.z = Math.PI / 2;
      comp.position.set(-0.3, 0.2, 0);
      g.add(comp);
      const turb = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.14, 24), new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: 0.55, metalness: 0.85 }));
      turb.rotation.z = Math.PI / 2;
      turb.position.set(0.28, 0.2, 0);
      g.add(turb);
      const noz = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.045, 0.22, 24, 1, true), steel);
      noz.rotation.z = Math.PI / 2;
      noz.position.set(0.46, 0.2, 0);
      g.add(noz);
      const inj = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.004, 0.05, 10), brass);
      inj.position.set(0.05, 0.29, 0);
      g.add(inj);
      this.flameOrigin = new THREE.Vector3(0.05, 0.22, 0);
      this.exhaustOrigin = new THREE.Vector3(0.58, 0.2, 0);
      this.spinner = turb;
    }

    // пламя
    const flameTex = radialSprite('rgba(190,225,255,0.95)', 'rgba(60,120,255,0.55)');
    this.flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flame.scale.setScalar(0.08);
    g.add(this.flame);
    this.flameCore = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialSprite('rgba(255,255,255,0.9)', 'rgba(255,170,60,0.5)'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flameCore.scale.setScalar(0.04);
    g.add(this.flameCore);

    // выхлоп
    const jet = new THREE.Mesh(
      new THREE.ConeGeometry(0.05, 0.5, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x6b8fb5, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    jet.rotation.z = -Math.PI / 2;
    g.add(jet);
    this.exhaust = jet;

    // ударные скачки (только для турбореактивного при сверхзвуковом истечении)
    const dia = new THREE.Mesh(
      new THREE.ConeGeometry(0.035, 0.16, 18, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    dia.rotation.z = -Math.PI / 2;
    g.add(dia);
    this.diamonds = dia;

    // марево нагрева
    const shim = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.34),
      new THREE.MeshBasicMaterial({ map: radialSprite('rgba(255,210,150,0.0)', 'rgba(255,190,120,0.25)'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    g.add(shim);
    this.shimmer = shim;

    this.engineGroup.add(g);
    this.engineInner = g;
    this.setEngineOnStand(this.engineOnStand);
  }

  private engineInner: THREE.Group | null = null;
  private exhaustOrigin = new THREE.Vector3();
  private flameOrigin = new THREE.Vector3();
  private spinner: THREE.Mesh | null = null;

  private clearEngine() {
    this.engineMeshes = [];
  }

  setEngineOnStand(on: boolean) {
    this.engineOnStand = on;
    if (!this.engineInner) return;
    this.engineInner.position.set(on ? 1.95 : -0.95, on ? 1.05 : 0.99, on ? -0.38 : 0.3);
    this.engineInner.rotation.set(0, on ? 0 : 0.4, on ? Math.PI / 2 : 0);
    if (on) {
      // сопло смотрит на щит
      this.engineInner.rotation.set(0, 0, 0);
      this.engineInner.position.set(1.95, 1.0, -0.62);
    }
    // маленькие двигатели увеличены, чтобы их было видно
    this.engineInner.scale.setScalar(this.level?.id === 1 ? 2 : this.level?.id === 3 ? 0.6 : 1);
  }

  /** Встать перед испытательным стендом */
  viewStand() {
    this.pos.set(0.95, 1.6, -0.45);
    this.yaw = -1.74;
    this.pitch = -0.42;
  }

  // ---------- управление ----------
  key(code: string, down: boolean) { this.keys[code] = down; }
  look(dx: number, dy: number) {
    this.yaw -= dx * 0.0022;
    this.pitch = Math.max(-1.3, Math.min(1.3, this.pitch - dy * 0.0022));
  }

  /** Ищет интерактивный объект под прицелом */
  pick(): Interactable | null {
    this.ray.setFromCamera({ x: 0, y: 0 } as any, this.camera);
    let best: Interactable | null = null;
    let bestD = Infinity;
    const origin = this.camera.position;
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    for (const it of this.interactables) {
      const p = new THREE.Vector3();
      it.obj.getWorldPosition(p);
      const to = p.clone().sub(origin);
      const dist = to.length();
      if (dist > 2.6) continue;
      const ang = to.normalize().dot(dir);
      if (ang < 0.93) continue;
      const d = dist + (1 - ang) * 3;
      if (d < bestD) { bestD = d; best = { id: it.id, label: it.label, pos: p }; }
    }
    return best;
  }

  update(dt: number, st: RenderState) {
    const t = this.clock.getElapsedTime();
    // движение
    const speed = 2.3;
    let mx = 0, mz = 0;
    if (this.keys['KeyW'] || this.keys['ArrowUp']) mz -= 1;
    if (this.keys['KeyS'] || this.keys['ArrowDown']) mz += 1;
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) mx -= 1;
    if (this.keys['KeyD'] || this.keys['ArrowRight']) mx += 1;
    const len = Math.hypot(mx, mz);
    if (len > 0) {
      mx /= len; mz /= len;
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
      const vx = (mx * c - mz * s) * speed * dt;
      const vz = (mx * s + mz * c) * speed * dt;
      this.pos.x = Math.max(-2.9, Math.min(2.9, this.pos.x + vx));
      this.pos.z = Math.max(-1.5, Math.min(2.6, this.pos.z + vz));
      // не проходим сквозь верстак
      const bx = -0.35, bz = 0.35;
      if (this.pos.z > -0.15 && this.pos.z < 0.95 && this.pos.x > bx - 1.75 && this.pos.x < bx + 1.75) {
        this.pos.z = this.pos.z < bz ? -0.15 : 0.95;
      }
      this.bob += dt * 9;
      const step = Math.floor(this.bob / Math.PI);
      if (step !== this.lastStep) { this.lastStep = step; this.onFootstep?.(); }
    }
    this.camera.position.set(
      this.pos.x,
      this.pos.y + Math.sin(this.bob) * 0.018,
      this.pos.z,
    );
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');

    // пламя и выхлоп
    if (this.flame && this.flameCore && this.exhaust && this.shimmer && this.diamonds) {
      const f = st.flame;
      this.flame.position.copy(this.flameOrigin);
      this.flameCore.position.copy(this.flameOrigin);
      const flick = 0.85 + 0.3 * Math.sin(t * 47) * Math.sin(t * 23.3);
      this.flame.scale.setScalar(0.02 + f * 0.09 * flick);
      this.flameCore.scale.setScalar(0.01 + f * 0.05 * flick);
      (this.flame.material as THREE.SpriteMaterial).opacity = Math.min(1, f * 1.4);
      (this.flameCore.material as THREE.SpriteMaterial).opacity = Math.min(1, f * 0.9);

      const jet = this.exhaust as THREE.Mesh;
      // пульсоджеты выдыхают вверх, турбины — назад
      const up = this.level?.kind === 'pulsejet';
      const along = new THREE.Vector3(up ? 0 : 1, up ? 1 : 0, 0);
      jet.rotation.z = up ? Math.PI : -Math.PI / 2;
      jet.position.copy(this.exhaustOrigin).add(along.clone().multiplyScalar(0.25));
      (jet.material as THREE.MeshBasicMaterial).opacity = Math.min(0.3, st.exhaust * 0.3);
      jet.scale.set(1, 0.6 + st.exhaust * 0.9, 1);

      this.shimmer.position.copy(this.exhaustOrigin).add(along.clone().multiplyScalar(0.32));
      (this.shimmer.material as THREE.MeshBasicMaterial).opacity = st.exhaust * 0.4;
      this.shimmer.rotation.z = Math.sin(t * 3) * 0.06;

      // ударные скачки — только при сверхзвуковом истечении
      const dia = this.diamonds as THREE.Mesh;
      dia.position.copy(this.exhaustOrigin).add(along.clone().multiplyScalar(0.12));
      const showDia = st.choked && st.mach > 0.95 ? 1 : 0;
      (dia.material as THREE.MeshBasicMaterial).opacity = showDia * 0.75 * Math.min(1, st.exhaust);
      dia.scale.set(1, 1 + 0.2 * Math.sin(t * 40), 1);

      if (this.spinner) this.spinner.rotation.x += st.rpm * 0.0006 * dt * 60;
      // стекло и ободок — по температуре
      if (this.glassMat) {
        const heat = Math.min(1, Math.max(0, (st.wallTemp - 60) / 260));
        this.glassMat.color.setHSL(0.02 + heat * 0.06, 0.15 + heat * 0.35, 0.86 - heat * 0.18);
        this.glassMat.emissive = new THREE.Color(st.wallTemp > 320 ? 0x331100 : 0x000000);
      }
      if (this.rimMat) this.rimMat.color.set(st.wallTint);
    }

    this.drawPanel(st);
    this.panelTex.needsUpdate = true;

    this.renderer.render(this.scene, this.camera);
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------- приборная панель ----------
  private drawPanel(st: RenderState) {
    const x = this.panelCtx;
    const W = 512, H = 320;
    x.fillStyle = '#14161a';
    x.fillRect(0, 0, W, H);
    x.strokeStyle = '#2b3038';
    x.lineWidth = 2;
    x.strokeRect(6, 6, W - 12, H - 12);
    x.fillStyle = '#8fa3bd';
    x.font = '13px monospace';
    x.fillText('ИСПЫТАТЕЛЬНЫЙ СТЕНД · ТЯГА', 18, 26);
    const gauges: { label: string; v: number; max: number; unit: string; y: number }[] = [
      { label: 'ЧАСТОТА', v: st.freq ?? 0, max: 400, unit: 'Гц', y: 60 },
      { label: 'ДАВЛЕНИЕ', v: (st.pressure ?? 101325) / 1000, max: 200, unit: 'кПа', y: 130 },
      { label: 'ТЯГА', v: st.thrust ?? 0, max: 250, unit: 'Н', y: 200 },
      { label: 'ТЕМП. ГАЗОВ', v: st.egt ?? 20, max: 900, unit: '°C', y: 270 },
    ];
    for (const g of gauges) {
      x.fillStyle = '#8fa3bd';
      x.font = '12px monospace';
      x.fillText(g.label, 20, g.y - 34);
      const cx = 70, cy = g.y - 12, r = 30;
      x.beginPath();
      x.arc(cx, cy, r, 0, Math.PI * 2);
      x.strokeStyle = '#3a4350';
      x.lineWidth = 2;
      x.stroke();
      const frac = Math.max(0, Math.min(1, g.v / g.max));
      x.beginPath();
      x.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 0.75 + frac * Math.PI * 1.5);
      x.strokeStyle = frac > 0.85 ? '#e05a3a' : '#5ec2e8';
      x.lineWidth = 3;
      x.stroke();
      x.fillStyle = '#dfe8f2';
      x.font = '15px monospace';
      x.fillText(`${g.v.toFixed(g.max > 100 ? 0 : 1)} ${g.unit}`, 116, cy + 5);
    }
  }

  dispose() {
    this.renderer.dispose();
  }
}
