import * as THREE from "three";
import { brushed, Lcd, pegboard, woodTextures } from "./textures";

/** Верстак, стенд и приборы. Всё из примитивов и процедурных текстур. */

export interface Props {
  root: THREE.Group;
  platform: THREE.Group;
  lcdForce: Lcd;
  lcdTemp: Lcd;
  piezo: THREE.Group;
  torch: THREE.Group;
  torchFlame: THREE.Mesh;
  pipette: THREE.Group;
  stream: THREE.Mesh;
  spark: THREE.PointLight;
  sparkArc: THREE.Mesh;
  gasRig: THREE.Group;
  airHose: THREE.Mesh;
  valve: THREE.Mesh;
  fanBlades: THREE.Group;
  strobe: THREE.Group;
  strobeFace: THREE.MeshBasicMaterial;
  strobeLight: THREE.SpotLight;
  pyroDot: THREE.Mesh;
  pyroBeam: THREE.Mesh;
  pyroHead: THREE.Group;
  scorch: THREE.MeshBasicMaterial;
}

const std = (color: number, metalness: number, roughness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = o.receiveShadow = true;
  parent?.add(o);
  return o;
}

export function hose(points: [number, number, number][], radius: number, mat: THREE.Material) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const o = new THREE.Mesh(new THREE.TubeGeometry(c, 48, radius, 8), mat);
  o.castShadow = true;
  return o;
}

export function buildProps(): Props {
  const root = new THREE.Group();
  const br = brushed(false, 0.8);
  const steel = std(0xb9bcbd, 1, 0.42, { roughnessMap: br });
  const alu = std(0xd4d6d6, 1, 0.5, { roughnessMap: br });
  const dark = std(0x23262a, 0.35, 0.55);
  const rubber = std(0x15161a, 0, 0.85);
  const enamel = std(0x7d8b80, 0.1, 0.45);
  const brass = std(0xc79a4b, 1, 0.33);
  const red = std(0xa5301c, 0.1, 0.42);

  // ---------- верстак и стена ----------
  const wood = woodTextures();
  const bench = mesh(new THREE.BoxGeometry(15, 0.5, 6.2), std(0xffffff, 0, 0.72, { map: wood.map, bumpMap: wood.bump, bumpScale: 2.2 }), 0, -0.25, -0.4, root);
  bench.castShadow = false;
  const wall = mesh(new THREE.PlaneGeometry(26, 13), std(0xffffff, 0, 0.9, { map: pegboard() }), 0, 4.8, -3.55, root);
  wall.castShadow = false;
  const floor = mesh(new THREE.PlaneGeometry(40, 30), std(0x1a1917, 0, 0.95), 0, -6, 4, root);
  floor.rotation.x = -Math.PI / 2;

  // инструменты на стене
  const wrench = (len: number, x: number, y: number) => {
    const s = new THREE.Shape();
    const w = 0.075;
    s.absarc(0, len / 2, 0.19, Math.PI * 0.68, Math.PI * 2.32, false);
    s.lineTo(0.07, len / 2 - 0.02);
    s.lineTo(-0.07, len / 2 - 0.02);
    const g = new THREE.Group();
    const ex = { depth: 0.06, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2 };
    mesh(new THREE.ExtrudeGeometry(s, ex), steel, 0, 0, 0, g);
    mesh(new THREE.BoxGeometry(w * 1.7, len - 0.3, 0.05), steel, 0, 0, 0.03, g);
    const ring = mesh(new THREE.TorusGeometry(0.13, 0.045, 10, 28), steel, 0, -len / 2, 0.03, g);
    ring.scale.z = 0.7;
    g.position.set(x, y, -3.44);
    root.add(g);
  };
  wrench(1.5, -3.6, 3.3);
  wrench(1.25, -3.05, 3.38);
  wrench(1.0, -2.56, 3.46);
  const driver = (x: number, m: THREE.Material) => {
    const g = new THREE.Group();
    mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.55, 8), m, 0, 0.4, 0, g);
    mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 10), steel, 0, -0.3, 0, g);
    g.position.set(x, 3.5, -3.38);
    root.add(g);
  };
  driver(2.5, red);
  driver(2.95, enamel);
  driver(3.4, brass);

  // ---------- стенд: основание, тензобалка, площадка ----------
  mesh(new THREE.BoxGeometry(1.75, 0.09, 1.35), dark, 0, 0.045, 0, root);
  for (const [x, z] of [[-0.78, -0.58], [0.78, -0.58], [-0.78, 0.58], [0.78, 0.58]]) mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 6), steel, x, 0.11, z, root);
  const beam = new THREE.Shape();
  beam.moveTo(-0.62, 0);
  beam.lineTo(0.62, 0);
  beam.lineTo(0.62, 0.17);
  beam.lineTo(-0.62, 0.17);
  const hole = new THREE.Path();
  hole.absarc(-0.09, 0.085, 0.052, 0, 7);
  const hole2 = new THREE.Path();
  hole2.absarc(0.09, 0.085, 0.052, 0, 7);
  beam.holes.push(hole, hole2);
  mesh(new THREE.ExtrudeGeometry(beam, { depth: 0.2, bevelEnabled: false }), alu, 0, 0.13, -0.1, root);
  mesh(new THREE.BoxGeometry(0.26, 0.05, 0.2), steel, -0.48, 0.11, 0, root);
  mesh(new THREE.PlaneGeometry(0.2, 0.07), std(0xb8792e, 0.2, 0.5), 0, 0.302, 0, root).rotation.x = -Math.PI / 2;
  const platform = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 24), steel, 0.42, 0.325, 0, platform);
  mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.06, 72), alu, 0, 0.385, 0, platform);
  const fire = std(0x8e8a80, 0, 0.95);
  mesh(new THREE.CylinderGeometry(0.55, 0.57, 0.02, 64), fire, 0, 0.425, 0, platform);
  root.add(platform);

  // ---------- табло ----------
  const lcdForce = new Lcd("ТЯГА", "г");
  const lcdTemp = new Lcd("ПИРОМЕТР", "°C", "#ff8a5c");
  const box = (lcd: Lcd, x: number, z: number, ry: number) => {
    const g = new THREE.Group();
    mesh(new THREE.BoxGeometry(1.12, 0.62, 0.46), enamel, 0, 0.35, 0, g);
    mesh(new THREE.BoxGeometry(1.0, 0.5, 0.02), dark, 0, 0.36, 0.235, g);
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.42), new THREE.MeshBasicMaterial({ map: lcd.tex, toneMapped: false }));
    s.material.color.setScalar(0.85);
    s.position.set(0, 0.37, 0.248);
    g.add(s);
    for (const fx of [-0.45, 0.45]) mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 12), rubber, fx, 0.02, 0.1, g);
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    g.rotation.x = -0.06;
    root.add(g);
  };
  box(lcdForce, -1.75, 0.35, 0.42);
  box(lcdTemp, 1.95, -0.55, -0.42);
  root.add(hose([[-0.6, 0.2, 0], [-0.95, 0.04, 0.05], [-1.2, 0.03, 0.2], [-1.4, 0.1, 0.25]], 0.018, rubber));

  // ---------- пирометр на штативе ----------
  const pyro = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.95, 12), steel, 0, 0.5, 0, pyro);
  mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.05, 32), dark, 0, 0.025, 0, pyro);
  const pyroHead = new THREE.Group();
  pyroHead.position.y = 1.02;
  const barrel = mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.42, 24), std(0xd6a21e, 0.1, 0.4), 0, 0, 0, pyroHead);
  barrel.rotation.x = Math.PI / 2;
  const lens = mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.03, 24), std(0x1a0808, 0.2, 0.08), 0, 0, 0.215, pyroHead);
  lens.rotation.x = Math.PI / 2;
  mesh(new THREE.BoxGeometry(0.1, 0.26, 0.13), dark, 0, -0.17, -0.1, pyroHead);
  pyro.add(pyroHead);
  pyro.position.set(1.45, 0, 1.15);
  root.add(pyro);
  const pyroDot = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 0.25, 0.15) }));
  root.add(pyroDot);
  const pyroBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0025, 0.0025, 1, 5).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff2211, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  root.add(pyroBeam);

  // ---------- пьезозажигалка ----------
  const piezo = new THREE.Group();
  const pz = new THREE.Group();
  mesh(new THREE.CapsuleGeometry(0.075, 0.42, 6, 16), red, 0, 0, 0, pz);
  mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.62, 12), steel, 0, 0.55, 0, pz);
  mesh(new THREE.BoxGeometry(0.05, 0.14, 0.06), dark, 0.08, 0.05, 0, pz);
  const sparkArc = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 4.5, 12) }));
  sparkArc.position.y = 0.89;
  sparkArc.visible = false;
  pz.add(sparkArc);
  // остриё — в начале координат группы, корпус уходит вправо-вверх
  pz.position.set(0, -0.89, 0);
  const pzPivot = new THREE.Group();
  pzPivot.add(pz);
  piezo.add(pzPivot);
  const spark = new THREE.PointLight(0x7fa8ff, 0, 3, 2);
  piezo.add(spark);
  root.add(piezo);

  // ---------- горелка ----------
  const torch = new THREE.Group();
  const tb = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 16), brass, 0, -0.5, 0, tb);
  mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.18, 16), steel, 0, -0.2, 0, tb);
  mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.75, 32), std(0x1d4f7a, 0.4, 0.4), 0, -1.2, 0, tb);
  mesh(new THREE.SphereGeometry(0.22, 24, 12, 0, 7, 0, 1.57), std(0x1d4f7a, 0.4, 0.4), 0, -0.825, 0, tb);
  const torchFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.055, 0.42, 20, 1, true).translate(0, 0.21, 0),
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: "varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vN=normalMatrix*normal; vec4 p=modelViewMatrix*vec4(position,1.); vV=-p.xyz; gl_Position=projectionMatrix*p; }",
      fragmentShader:
        "varying vec2 vUv; varying vec3 vN; varying vec3 vV; uniform float uTime; void main(){ float f=abs(dot(normalize(vN),normalize(vV))); float y=vUv.y; vec3 c=mix(vec3(.25,.55,2.4),vec3(.12,.16,1.1),y); c+=vec3(.7,1.1,2.)*smoothstep(.42,.0,y)*f*1.5; gl_FragColor=vec4(c*(1.-y)*(.35+f)*(.92+.08*sin(uTime*90.)),1.); }",
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  torchFlame.position.y = -0.11;
  torchFlame.visible = false;
  tb.add(torchFlame);
  torch.add(tb);
  root.add(torch);

  // ---------- пипетка ----------
  const pipette = new THREE.Group();
  const glassy = new THREE.MeshPhysicalMaterial({ color: 0xdfeeea, transparent: true, opacity: 0.4, roughness: 0.06, metalness: 0, depthWrite: false });
  mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 16), glassy, 0, 0.5, 0, pipette).castShadow = false;
  mesh(new THREE.CylinderGeometry(0.05, 0.012, 0.2, 16), glassy, 0, 0.1, 0, pipette).castShadow = false;
  mesh(new THREE.CapsuleGeometry(0.075, 0.16, 6, 16), red, 0, 0.92, 0, pipette);
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, 1, 8).translate(0, -0.5, 0), new THREE.MeshPhysicalMaterial({ color: 0xffe9b8, transparent: true, opacity: 0.7, roughness: 0.05 }));
  stream.visible = false;
  pipette.add(stream);
  root.add(pipette);

  // ---------- газ и воздух ----------
  const gasRig = new THREE.Group();
  const can = std(0xcfd3cf, 0.5, 0.35);
  mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.15, 48), can, -2.3, 0.6, -1.5, gasRig);
  mesh(new THREE.CylinderGeometry(0.363, 0.363, 0.5, 48, 1, true), std(0xb04a1c, 0.2, 0.45), -2.3, 0.62, -1.5, gasRig);
  mesh(new THREE.SphereGeometry(0.36, 40, 16, 0, 7, 0, 1.57), can, -2.3, 1.175, -1.5, gasRig).scale.y = 0.45;
  mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.25, 16), brass, -2.3, 1.42, -1.5, gasRig);
  const valve = mesh(new THREE.TorusGeometry(0.11, 0.028, 10, 28), red, -2.3, 1.6, -1.5, gasRig);
  valve.rotation.x = Math.PI / 2;
  mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8), steel, 0, 0, 0, valve).rotation.z = Math.PI / 2;
  gasRig.add(hose([[-2.2, 1.44, -1.5], [-1.8, 1.4, -1.3], [-1.35, 0.5, -1.05], [-0.9, 0.12, -0.75], [-0.62, 0.4, -0.45], [-0.36, 0.56, -0.24], [-0.2, 0.56, -0.14]], 0.03, std(0xb2551f, 0, 0.6)));
  root.add(gasRig);
  const airRig = new THREE.Group();
  mesh(new THREE.BoxGeometry(0.5, 0.34, 0.34), enamel, 1.1, 0.2, -2.3, airRig);
  const gauge = mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 32), std(0xe9e6da, 0, 0.5), 1.1, 0.5, -2.2, airRig);
  gauge.rotation.x = Math.PI / 2;
  const airHose = hose([[1.1, 0.25, -2.1], [0.9, 0.08, -1.5], [0.62, 0.1, -0.95], [0.4, 0.4, -0.55], [0.25, 0.58, -0.26], [0.14, 0.58, -0.15]], 0.045, std(0x2b5c86, 0, 0.55));
  airRig.add(airHose);
  root.add(airRig);

  // ---------- вентилятор обдува ----------
  const fan = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.05, 32), dark, 0, 0.025, 0, fan);
  mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 12), steel, 0, 0.32, 0, fan);
  const head = new THREE.Group();
  head.position.y = 0.95;
  for (const rr of [0.42, 0.3, 0.18]) for (const z of [-0.06, 0.09]) mesh(new THREE.TorusGeometry(rr, 0.008, 6, 48), steel, 0, 0, z, head);
  for (let i = 0; i < 8; i++) {
    const s = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.84, 6), steel, 0, 0, 0.09, head);
    s.rotation.z = (i * Math.PI) / 8;
  }
  mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.26, 24), enamel, 0, 0, -0.16, head).rotation.x = Math.PI / 2;
  const fanBlades = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const b = mesh(new THREE.BoxGeometry(0.15, 0.32, 0.012), enamel, 0, 0.2, 0, new THREE.Group());
    b.rotation.y = 0.5;
    const p = b.parent!;
    p.rotation.z = (i * Math.PI) / 2;
    fanBlades.add(p);
  }
  head.add(fanBlades);
  fan.add(head);
  fan.position.set(-1.35, 0, -1.9);
  fan.rotation.y = 0.62;
  root.add(fan);

  // ---------- стробоскоп ----------
  const strobe = new THREE.Group();
  mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 12), steel, 0, 0.95, 0, strobe);
  mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.05, 32), dark, 0, 0.025, 0, strobe);
  const lamp = new THREE.Group();
  lamp.position.y = 1.95;
  mesh(new THREE.BoxGeometry(0.5, 0.36, 0.34), dark, 0, 0, 0, lamp);
  const strobeFace = new THREE.MeshBasicMaterial({ color: 0x55595f });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.28), strobeFace);
  face.position.z = 0.175;
  lamp.add(face);
  strobe.add(lamp);
  strobe.position.set(2.7, 0, -1.7);
  lamp.lookAt(0, 1.4, 0);
  root.add(strobe);
  const strobeLight = new THREE.SpotLight(0xcfe0ff, 0, 9, 0.5, 0.6, 1.6);
  strobeLight.position.set(2.6, 2.0, -1.55);
  strobeLight.target.position.set(0, 1.2, 0);
  root.add(strobeLight, strobeLight.target);

  // ---------- мелочь на столе ----------
  const nut = new THREE.CylinderGeometry(0.07, 0.07, 0.05, 6);
  for (const [x, z] of [[-0.9, 1.5], [-1.12, 1.62], [0.62, 1.72]]) mesh(nut, steel, x, 0.025, z, root).rotation.y = x * 9;
  const spanner = new THREE.Group();
  mesh(new THREE.BoxGeometry(1.1, 0.04, 0.09), steel, 0, 0, 0, spanner);
  mesh(new THREE.TorusGeometry(0.1, 0.035, 8, 24), steel, 0.62, 0, 0, spanner).rotation.x = Math.PI / 2;
  spanner.position.set(-2.6, 0.04, 1.55);
  spanner.rotation.y = 0.35;
  root.add(spanner);

  // подпалина на столе после взрыва
  const sc = document.createElement("canvas");
  sc.width = sc.height = 256;
  const g = sc.getContext("2d")!;
  const gr = g.createRadialGradient(128, 128, 10, 128, 128, 126);
  gr.addColorStop(0, "rgba(6,4,3,.95)");
  gr.addColorStop(0.5, "rgba(10,7,5,.6)");
  gr.addColorStop(1, "rgba(10,7,5,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  const scorch = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, opacity: 0, depthWrite: false });
  const sm = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.2), scorch);
  sm.rotation.x = -Math.PI / 2;
  sm.position.y = 0.006;
  root.add(sm);

  return {
    root, platform, lcdForce, lcdTemp, piezo, torch, torchFlame, pipette, stream, spark, sparkArc, gasRig, airHose, valve,
    fanBlades, strobe, strobeFace, strobeLight, pyroDot, pyroBeam, pyroHead, scorch,
  };
}
