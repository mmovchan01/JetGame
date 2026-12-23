import * as THREE from "three";

/** Все текстуры рисуются на canvas при запуске: внешних файлов нет. */

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function tex(c: HTMLCanvasElement, srgb = false, rx = 1, ry = 1) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let seed = 7;
export const rnd = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

export function woodTextures() {
  const W = 1024;
  const [c, g] = canvas(W, W);
  const [b, bg] = canvas(W, W);
  const planks = 5;
  const ph = W / planks;
  for (let p = 0; p < planks; p++) {
    const base = 74 + rnd() * 20;
    g.fillStyle = `rgb(${base + 38},${base + 6},${base - 26})`;
    g.fillRect(0, p * ph, W, ph);
    bg.fillStyle = "#8a8a8a";
    bg.fillRect(0, p * ph, W, ph);
    for (let i = 0; i < 130; i++) {
      const y = p * ph + rnd() * ph;
      const dark = rnd() > 0.4;
      const a = 0.04 + rnd() * 0.16;
      g.strokeStyle = dark ? `rgba(38,20,8,${a})` : `rgba(205,150,96,${a * 0.6})`;
      bg.strokeStyle = dark ? `rgba(30,30,30,${a})` : `rgba(220,220,220,${a})`;
      const lw = 0.5 + rnd() * 2.2;
      g.lineWidth = bg.lineWidth = lw;
      const f = 0.003 + rnd() * 0.004;
      const am = 2 + rnd() * 7;
      const ph0 = rnd() * 6;
      for (const q of [g, bg]) {
        q.beginPath();
        for (let x = 0; x <= W; x += 16) q.lineTo(x, y + Math.sin(x * f * 2 + ph0) * am);
        q.stroke();
      }
    }
    for (const q of [g, bg]) {
      q.fillStyle = "rgba(10,6,3,.85)";
      q.fillRect(0, p * ph, W, 3);
    }
  }
  // царапины, пятна, следы пролитого
  for (let i = 0; i < 90; i++) {
    const x = rnd() * W;
    const y = rnd() * W;
    const a = rnd() * 6.3;
    const l = 10 + rnd() * 90;
    g.strokeStyle = `rgba(225,180,130,${0.08 + rnd() * 0.16})`;
    bg.strokeStyle = "rgba(20,20,20,.4)";
    g.lineWidth = bg.lineWidth = 0.6 + rnd();
    for (const q of [g, bg]) {
      q.beginPath();
      q.moveTo(x, y);
      q.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.4);
      q.stroke();
    }
  }
  for (let i = 0; i < 14; i++) {
    const x = rnd() * W;
    const y = rnd() * W;
    const r = 20 + rnd() * 80;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(18,10,5,${0.15 + rnd() * 0.3})`);
    gr.addColorStop(1, "rgba(18,10,5,0)");
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return { map: tex(c, true, 2, 1), bump: tex(b, false, 2, 1) };
}

/** Микрорельеф: horizontal — круговая шлифовка, иначе царапины вразнобой. */
export function brushed(horizontal = true, strength = 1) {
  const W = 512;
  const [c, g] = canvas(W, W);
  g.fillStyle = "#909090";
  g.fillRect(0, 0, W, W);
  for (let i = 0; i < 2600 * strength; i++) {
    const v = Math.floor(90 + rnd() * 130);
    g.strokeStyle = `rgba(${v},${v},${v},.25)`;
    g.lineWidth = 0.5 + rnd();
    const x = rnd() * W;
    const y = rnd() * W;
    const l = 40 + rnd() * 300;
    const a = horizontal ? (rnd() - 0.5) * 0.02 : rnd() * 6.3;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l * (horizontal ? 1 : 0.25), y + Math.sin(a) * l * (horizontal ? 1 : 0.25));
    g.stroke();
  }
  return tex(c, false, 1, 1);
}

/** Стекло: редкие тонкие царапины и захватанность для карты шероховатости. */
export function glassWear() {
  const W = 1024;
  const [c, g] = canvas(W, W);
  g.fillStyle = "rgb(0,18,0)";
  g.fillRect(0, 0, W, W);
  for (let i = 0; i < 26; i++) {
    const x = rnd() * W;
    const y = rnd() * W;
    const r = 30 + rnd() * 110;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(0,120,0,${0.1 + rnd() * 0.16})`);
    gr.addColorStop(1, "rgba(0,120,0,0)");
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  for (let i = 0; i < 150; i++) {
    g.strokeStyle = `rgba(0,235,0,${0.15 + rnd() * 0.5})`;
    g.lineWidth = 0.5 + rnd() * 0.8;
    const x = rnd() * W;
    const y = rnd() * W;
    const a = rnd() * 6.3;
    const l = 10 + rnd() * 120;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + rnd() * 9, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return tex(c, false, 1, 1);
}

/** Печать на алюминиевой банке. */
export function canLabel() {
  const [c, g] = canvas(1024, 512);
  g.fillStyle = "#c9ced0";
  g.fillRect(0, 0, 1024, 512);
  g.fillStyle = "#12604a";
  g.fillRect(0, 46, 1024, 420);
  g.fillStyle = "#e8e3cf";
  g.fillRect(0, 96, 1024, 10);
  g.fillRect(0, 404, 1024, 10);
  for (let k = 0; k < 2; k++) {
    const x = 256 + k * 512;
    g.save();
    g.translate(x, 255);
    g.rotate(-0.09);
    g.fillStyle = "#f0b323";
    g.beginPath();
    g.ellipse(0, 0, 196, 92, 0, 0, 7);
    g.fill();
    g.fillStyle = "#12382d";
    g.font = "italic 700 92px Georgia, serif";
    g.textAlign = "center";
    g.fillText("Тархун", 0, 26);
    g.restore();
    g.fillStyle = "#e8e3cf";
    g.font = "600 22px Arial, sans-serif";
    g.textAlign = "center";
    g.fillText("НАПИТОК ГАЗИРОВАННЫЙ", x, 384);
  }
  return tex(c, true);
}

export function pegboard() {
  const W = 512;
  const [c, g] = canvas(W, W);
  g.fillStyle = "#59635a";
  g.fillRect(0, 0, W, W);
  for (let i = 0; i < 4000; i++) {
    const v = rnd() > 0.5 ? 255 : 0;
    g.fillStyle = `rgba(${v},${v},${v},.025)`;
    g.fillRect(rnd() * W, rnd() * W, 2 + rnd() * 6, 2 + rnd() * 6);
  }
  const n = 8;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const px = ((x + 0.5) * W) / n;
      const py = ((y + 0.5) * W) / n;
      g.fillStyle = "rgba(255,255,255,.1)";
      g.beginPath();
      g.arc(px, py + 1.5, 7, 0, 7);
      g.fill();
      g.fillStyle = "#171b18";
      g.beginPath();
      g.arc(px, py, 6, 0, 7);
      g.fill();
    }
  return tex(c, true, 7, 4);
}

/** Табло прибора: canvas, который перерисовывается по данным модели. */
export class Lcd {
  c: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  private last = "";
  constructor(
    private title: string,
    private unit: string,
    private fg = "#ffb347",
  ) {
    [this.c, this.g] = canvas(256, 128);
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.set("0");
  }
  set(v: string) {
    if (v === this.last) return;
    this.last = v;
    const g = this.g;
    g.fillStyle = "#0c0f0c";
    g.fillRect(0, 0, 256, 128);
    g.fillStyle = this.fg;
    g.textAlign = "right";
    g.font = "600 70px 'Arial Narrow', Arial, sans-serif";
    g.fillText(v.replace(".", ","), 194, 100);
    g.font = "600 28px 'Arial Narrow', Arial, sans-serif";
    g.textAlign = "left";
    g.fillText(this.unit, 202, 100);
    g.globalAlpha = 0.7;
    g.font = "600 21px 'Arial Narrow', Arial, sans-serif";
    g.fillText(this.title, 14, 28);
    g.globalAlpha = 1;
    this.tex.needsUpdate = true;
  }
}

/** Освещение окружения: несколько «софтбоксов» в тёмном гараже. */
export function buildEnvironment(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20), new THREE.MeshBasicMaterial({ color: 0x15130f, side: THREE.BackSide }));
  s.add(room);
  const panel = (w: number, h: number, x: number, y: number, z: number, c: number, k: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(5, 1.2, -5, 5.5, 3, 0xffd9a8, 16);
  panel(1.1, 6, 8.5, 2, 3, 0xbcd4ff, 7);
  panel(0.6, 7, -8.5, 1, -3, 0xffe9cf, 6);
  panel(8, 0.5, 0, 4.5, -8.5, 0xcfe0ff, 4);
  panel(3, 3, 2, -5.5, 5, 0x4a2c14, 1.2);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.02);
  pm.dispose();
  s.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  });
  return rt;
}
