import * as THREE from "three";

let seed = 1234;
export function rnd() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const range = (a: number, b: number) => a + (b - a) * rnd();

const PERM = new Uint8Array(512);
for (let i = 0; i < 256; i++) PERM[i] = i;
for (let i = 255; i > 0; i--) {
  const j = Math.floor(rnd() * (i + 1));
  [PERM[i], PERM[j]] = [PERM[j], PERM[i]];
}
for (let i = 0; i < 256; i++) PERM[i + 256] = PERM[i];

/** Значения шума 0..1 с периодом px/py — чтобы текстуры бесшовно повторялись. */
function vnoise(x: number, y: number, px = 256, py = 256) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const x0 = ((xi % px) + px) % px;
  const x1 = (x0 + 1) % px;
  const y0 = ((yi % py) + py) % py;
  const y1 = (y0 + 1) % py;
  const h = (a: number, b: number) => PERM[PERM[a & 255] + (b & 255)] / 255;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return (h(x0, y0) * (1 - u) + h(x1, y0) * u) * (1 - v) + (h(x0, y1) * (1 - u) + h(x1, y1) * u) * v;
}

function fbm(x: number, y: number, oct: number, px = 256, py = 256) {
  let a = 0.5;
  let s = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x, y, px, py);
    x *= 2;
    y *= 2;
    px *= 2;
    py *= 2;
    a *= 0.5;
  }
  return s / (1 - a * 2);
}

export function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d", { willReadFrequently: true })!] as const;
}

export function texture(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function normalFromHeight(hm: Float32Array, w: number, h: number, k: number) {
  const [c, g] = canvas(w, h);
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (hm[y * w + ((x + 1) % w)] - hm[y * w + ((x + w - 1) % w)]) * k;
      const dy = (hm[((y + 1) % h) * w + x] - hm[((y + h - 1) % h) * w + x]) * k;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = (-dx / len) * 127 + 128;
      img.data[i + 1] = (dy / len) * 127 + 128;
      img.data[i + 2] = (1 / len) * 127 + 128;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return texture(c, false);
}

export interface PBR {
  map: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalMap: THREE.Texture;
}

/** Общий проход: цвет, шероховатость и высота за один цикл по пикселям. */
function pbr(w: number, h: number, k: number, fn: (x: number, y: number) => [number, number, number, number, number]): PBR {
  const [c, g] = canvas(w, h);
  const [r, rg] = canvas(w, h);
  const col = g.createImageData(w, h);
  const rough = rg.createImageData(w, h);
  const hm = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [cr, cg, cb, ro, he] = fn(x, y);
      const i = (y * w + x) * 4;
      col.data[i] = cr;
      col.data[i + 1] = cg;
      col.data[i + 2] = cb;
      col.data[i + 3] = 255;
      rough.data[i] = rough.data[i + 1] = rough.data[i + 2] = ro * 255;
      rough.data[i + 3] = 255;
      hm[y * w + x] = he;
    }
  }
  g.putImageData(col, 0, 0);
  rg.putImageData(rough, 0, 0);
  return { map: texture(c), roughnessMap: texture(r, false), normalMap: normalFromHeight(hm, w, h, k) };
}

export function woodTex(): PBR {
  const W = 1024;
  const H = 512;
  const plank = H / 4;
  const tones = [0, 1, 2, 3].map(() => range(0.82, 1.12));
  const knots = Array.from({ length: 7 }, () => ({ x: rnd() * W, y: rnd() * H, r: range(8, 20) }));
  const t = pbr(W, H, 2.2, (x, y) => {
    const p = Math.floor(y / plank);
    const off = p * 37.7;
    let warp = fbm(x / 128 + off, y / 40, 4, 8, 64) * 26;
    let knot = 0;
    for (const kn of knots) {
      const dx = (x - kn.x) / 2.6;
      const dy = y - kn.y;
      const d = Math.hypot(dx, dy);
      if (d < kn.r * 4) {
        warp += Math.exp(-d / kn.r) * 30 * Math.sign(dy);
        if (d < kn.r) knot = Math.max(knot, 1 - d / kn.r);
      }
    }
    const ring = Math.pow(0.5 + 0.5 * Math.sin((y + warp) * 0.33), 6);
    const fine = vnoise(x / 3, (y + warp) * 0.9, 342, 256) - 0.5;
    const stain = Math.max(0, fbm(x / 170, y / 170, 4, 6, 3) - 0.52) * 2.2;
    const gap = Math.min(1, Math.abs((y % plank) - 1.5) / 2.2);
    let v = tones[p] * (1 - ring * 0.28 + fine * 0.12) * (1 - stain * 0.45) * (1 - knot * 0.55) * (0.35 + 0.65 * gap);
    if (rnd() < 0.002) v *= 0.7;
    return [150 * v, 100 * v, 60 * v, 0.55 + ring * 0.2 - stain * 0.3, ring * 0.25 + fine * 0.3 + gap * 2];
  });
  return t;
}

export function concreteTex(): PBR {
  const S = 1024;
  const t = pbr(S, S, 1.6, (x, y) => {
    const a = fbm(x / 128, y / 128, 5, 8, 8);
    const b = fbm(x / 9, y / 9, 3, 114, 114);
    const oil = Math.max(0, fbm(x / 205 + 7, y / 205 + 3, 4, 5, 5) - 0.6) * 4;
    const pit = rnd() < 0.006 ? 0.55 : 1;
    const v = (88 + a * 72 + (b - 0.5) * 34) * pit * (1 - Math.min(0.5, oil * 0.5));
    return [v, v * 0.985, v * 0.95, 0.9 - Math.min(0.55, oil), b * 0.7 + a * 1.4 - (1 - pit) * 2];
  });
  const g = (t.map.image as HTMLCanvasElement).getContext("2d")!;
  g.strokeStyle = "rgba(20,18,16,0.5)";
  for (let i = 0; i < 7; i++) {
    let x = rnd() * S;
    let y = rnd() * S;
    let a = rnd() * 6.3;
    g.lineWidth = range(0.6, 1.8);
    g.beginPath();
    g.moveTo(x, y);
    for (let j = 0; j < 40; j++) {
      a += range(-0.6, 0.6);
      x += Math.cos(a) * 9;
      y += Math.sin(a) * 9;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  return t;
}

export function brickTex(): PBR {
  const S = 1024;
  const bw = 256;
  const bh = 96;
  const rows = Math.round(S / bh);
  const rh = S / rows;
  const tones = new Map<string, [number, number]>();
  return pbr(S, S, 2.4, (x, y) => {
    const row = Math.floor(y / rh);
    const sx = (x + (row % 2) * (bw / 2)) % S;
    const col = Math.floor(sx / bw);
    const key = row + ":" + col;
    let tn = tones.get(key);
    if (!tn) tones.set(key, (tn = [range(0.75, 1.15), rnd()]));
    const n = fbm(x / 16, y / 16, 4, 64, 64);
    const ex = Math.min(sx % bw, bw - (sx % bw));
    const ey = Math.min(y % rh, rh - (y % rh));
    const edge = Math.min(ex, ey) + (n - 0.5) * 9;
    if (edge < 5) {
      const m = 118 + n * 60;
      return [m, m * 0.95, m * 0.87, 0.95, n * 0.6];
    }
    const v = tn[0] * (0.72 + n * 0.55);
    const soot = Math.max(0, fbm(x / 256, y / 256, 3, 4, 4) - 0.5) * 1.4;
    const red = tn[1] < 0.15 ? [112, 74, 62] : tn[1] < 0.3 ? [158, 98, 66] : [142, 72, 52];
    return [red[0] * v * (1 - soot), red[1] * v * (1 - soot), red[2] * v * (1 - soot), 0.88, Math.min(2.2, edge / 5) + n * 0.9];
  });
}

/** Карта шероховатости для металла: царапины и отпечатки. */
export function scratchTex() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#8a8a8a";
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) {
    const x = rnd() * 512;
    const y = rnd() * 512;
    const gr = g.createRadialGradient(x, y, 0, x, y, range(10, 60));
    const v = rnd() < 0.5 ? 40 : 210;
    gr.addColorStop(0, `rgba(${v},${v},${v},0.3)`);
    gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr;
    g.fillRect(0, 0, 512, 512);
  }
  for (let i = 0; i < 700; i++) {
    const x = rnd() * 512;
    const y = rnd() * 512;
    const a = range(-0.25, 0.25) + (rnd() < 0.2 ? 1.57 : 0);
    const l = range(4, 70);
    const v = rnd() < 0.6 ? 200 : 60;
    g.strokeStyle = `rgba(${v},${v},${v},${range(0.15, 0.55)})`;
    g.lineWidth = range(0.4, 1.1);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    g.stroke();
  }
  return texture(c, false);
}

function paper(g: CanvasRenderingContext2D, w: number, h: number, base: string, wear = 1) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h * 0.02; i++) {
    g.fillStyle = `rgba(80,60,30,${rnd() * 0.12 * wear})`;
    g.fillRect(rnd() * w, rnd() * h, range(1, 3), range(1, 3));
  }
  for (let i = 0; i < 9 * wear; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = range(w * 0.05, w * 0.2);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(130,95,40,0.16)");
    gr.addColorStop(0.85, "rgba(130,95,40,0.08)");
    gr.addColorStop(1, "rgba(130,95,40,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }
}

const FONT = '"IBM Plex Sans", system-ui, sans-serif';

export function textCanvas(w: number, h: number, base: string, draw: (g: CanvasRenderingContext2D) => void, wear = 1) {
  const [c, g] = canvas(w, h);
  paper(g, w, h, base, wear);
  g.textAlign = "center";
  g.textBaseline = "middle";
  draw(g);
  return texture(c);
}

export function write(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, weight = 600, maxW?: number) {
  g.fillStyle = color;
  g.font = `${weight} ${size}px ${FONT}`;
  g.fillText(s, x, y, maxW);
}

export function fuelLabel(name: string, formula: string, band: string, warn: string) {
  return textCanvas(384, 256, "#efe9da", (g) => {
    g.fillStyle = band;
    g.fillRect(0, 0, 384, 62);
    write(g, name, 192, 33, 46, "#fff", 600, 360);
    write(g, formula, 192, 104, 40, "#1d1d22", 400);
    g.strokeStyle = "#b3261e";
    g.lineWidth = 6;
    g.save();
    g.translate(192, 178);
    g.rotate(Math.PI / 4);
    g.strokeRect(-28, -28, 56, 56);
    g.restore();
    write(g, "!", 192, 178, 40, "#111", 600);
    write(g, warn, 192, 236, 22, "#3a3a40", 400, 360);
  });
}

export function jamLabel() {
  return textCanvas(512, 256, "#f1e4c2", (g) => {
    g.strokeStyle = "#8d2b2b";
    g.lineWidth = 5;
    g.strokeRect(14, 14, 484, 228);
    g.lineWidth = 2;
    g.strokeRect(24, 24, 464, 208);
    write(g, "ВАРЕНЬЕ", 256, 80, 62, "#8d2b2b");
    write(g, "клубничное", 256, 136, 38, "#5a3b22", 400);
    write(g, "дача · урожай бабушки", 256, 196, 26, "#5a3b22", 400);
    for (const x of [72, 440]) {
      g.fillStyle = "#b9312f";
      g.beginPath();
      g.arc(x, 138, 26, 0, 7);
      g.fill();
      g.fillStyle = "#4d7a33";
      g.fillRect(x - 16, 104, 32, 11);
    }
  }, 1.6);
}

export function canLabel() {
  return textCanvas(1024, 384, "#2f6b42", (g) => {
    g.fillStyle = "#e9dfc0";
    g.fillRect(0, 36, 1024, 14);
    g.fillRect(0, 334, 1024, 14);
    for (const x of [256, 768]) {
      write(g, "ГОРОШЕК", x, 140, 80, "#f4edd4");
      write(g, "зелёный · 400 г", x, 214, 36, "#f4edd4", 400);
      for (let i = 0; i < 6; i++) {
        g.fillStyle = "#9fce5a";
        g.beginPath();
        g.arc(x - 100 + i * 40, 282, 19, 0, 7);
        g.fill();
      }
    }
  }, 1.4);
}

export function safetyPoster() {
  return textCanvas(512, 720, "#e8dfc6", (g) => {
    g.fillStyle = "#b3261e";
    g.fillRect(0, 0, 512, 130);
    write(g, "ТЕХНИКА", 256, 45, 54, "#fff");
    write(g, "БЕЗОПАСНОСТИ", 256, 100, 46, "#fff", 600, 480);
    const rules = ["Очки и перчатки", "Огнетушитель рядом", "Не склоняться над банкой", "Пламя спирта не видно", "Горячая банка кусается", "Трещина — в мусор"];
    rules.forEach((r, i) => {
      g.textAlign = "left";
      write(g, String(i + 1), 40, 196 + i * 82, 46, "#b3261e");
      write(g, r, 96, 196 + i * 82, 32, "#26221c", 400, 390);
      g.fillStyle = "#b9ad8c";
      g.fillRect(36, 234 + i * 82, 440, 2);
    });
  });
}

export function blueprint() {
  const [c, g] = canvas(640, 460);
  g.fillStyle = "#1d4d7a";
  g.fillRect(0, 0, 640, 460);
  g.strokeStyle = "rgba(200,225,255,0.14)";
  for (let x = 0; x < 640; x += 20) g.strokeRect(x, -1, 20, 462);
  for (let y = 0; y < 460; y += 20) g.strokeRect(-1, y, 642, 20);
  g.strokeStyle = "#dbeaff";
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(90, 180);
  g.bezierCurveTo(160, 110, 440, 120, 560, 170);
  g.lineTo(560, 260);
  g.bezierCurveTo(440, 310, 160, 320, 90, 250);
  g.closePath();
  g.stroke();
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.ellipse(170 + i * 22, 215, 8, 70 - i * 4, 0, 0, 7);
    g.stroke();
  }
  g.strokeRect(305, 165, 110, 100);
  g.beginPath();
  g.moveTo(60, 215);
  g.lineTo(600, 215);
  g.setLineDash([12, 8]);
  g.stroke();
  g.setLineDash([]);
  g.textAlign = "left";
  write(g, "ТУРБОРЕАКТИВНЫЙ ДВИГАТЕЛЬ", 40, 52, 30, "#dbeaff", 600);
  write(g, "компрессор → камера → турбина → сопло", 40, 400, 22, "#dbeaff", 400);
  write(g, "цикл Брайтона", 40, 432, 20, "#9fc2ee", 400);
  return texture(c);
}

export function notebookTex() {
  return textCanvas(512, 700, "#f3eee0", (g) => {
    g.strokeStyle = "rgba(60,110,170,0.3)";
    for (let y = 60; y < 700; y += 34) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(512, y);
      g.stroke();
    }
    g.textAlign = "left";
    const ink = "#223a78";
    write(g, "Журнал испытаний", 40, 44, 36, ink, 600);
    write(g, "банка дышит: выдох — вдох", 40, 128, 26, ink, 400);
    write(g, "крышка слетела (дырка мала!)", 40, 196, 26, ink, 400);
    write(g, "горячая не заводится", 40, 264, 26, ink, 400);
    g.strokeStyle = ink;
    g.lineWidth = 3;
    g.strokeRect(150, 380, 190, 230);
    g.strokeRect(160, 352, 170, 28);
    g.beginPath();
    g.moveTo(245, 340);
    g.quadraticCurveTo(200, 290, 245, 270);
    g.quadraticCurveTo(290, 300, 245, 340);
    g.moveTo(152, 570);
    g.lineTo(338, 570);
    g.stroke();
    write(g, "пар", 215, 470, 30, ink, 400);
  }, 0.7);
}

export function rulerTex(cm: number) {
  const [c, g] = canvas(2048, 64);
  g.fillStyle = "#e2b43c";
  g.fillRect(0, 0, 2048, 64);
  g.fillStyle = "#1c1a14";
  const step = 2048 / cm;
  g.textAlign = "center";
  g.font = `600 22px ${FONT}`;
  for (let i = 0; i <= cm; i++) {
    g.fillRect(i * step - 1, 0, 2, i % 10 === 0 ? 30 : i % 5 === 0 ? 20 : 11);
    if (i % 10 === 0 && i > 0 && i < cm) g.fillText(String(i), i * step, 52);
  }
  return texture(c);
}

export function pegboardTex() {
  const [c, g] = canvas(512, 512);
  g.fillStyle = "#9c7a52";
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? "40,25,10" : "230,200,160"},${rnd() * 0.14})`;
    g.fillRect(rnd() * 512, rnd() * 512, 3, 2);
  }
  for (let y = 32; y < 512; y += 64) {
    for (let x = 32; x < 512; x += 64) {
      g.fillStyle = "rgba(255,230,190,0.35)";
      g.beginPath();
      g.arc(x, y + 2, 9, 0, 7);
      g.fill();
      g.fillStyle = "#1a120a";
      g.beginPath();
      g.arc(x, y, 8.5, 0, 7);
      g.fill();
    }
  }
  return texture(c);
}

/** Капли конденсата на внутренней стенке: нормали и прозрачность. */
export function dropletTex() {
  const S = 512;
  const hm = new Float32Array(S * S);
  const [a, ag] = canvas(S, S);
  ag.fillStyle = "#000";
  ag.fillRect(0, 0, S, S);
  for (let i = 0; i < 1500; i++) {
    const x = Math.floor(rnd() * S);
    const y = Math.floor(rnd() * S);
    const r = Math.pow(rnd(), 3) * 9 + 1.6;
    for (let dy = -Math.ceil(r); dy <= r; dy++) {
      for (let dx = -Math.ceil(r); dx <= r; dx++) {
        const d2 = (dx * dx + dy * dy) / (r * r);
        if (d2 < 1) {
          const k = ((y + dy + S) % S) * S + ((x + dx + S) % S);
          hm[k] = Math.max(hm[k], Math.sqrt(1 - d2) * r);
        }
      }
    }
    ag.fillStyle = "#fff";
    ag.beginPath();
    ag.arc(x, y, r, 0, 7);
    ag.fill();
  }
  return { normalMap: normalFromHeight(hm, S, S, 0.9), alphaMap: texture(a, false) };
}

export function crackTex() {
  const [c, g] = canvas(1024, 512);
  const branch = (x: number, y: number, a: number, len: number, w: number) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    for (let i = 0; i < len; i++) {
      a += range(-0.45, 0.45);
      x += Math.cos(a) * 13;
      y += Math.sin(a) * 13;
      g.lineTo(x, y);
      if (rnd() < 0.09 && w > 1) {
        g.stroke();
        branch(x, y, a + range(-1.2, 1.2), len * 0.5, w * 0.6);
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x, y);
      }
    }
    g.stroke();
  };
  g.strokeStyle = "rgba(235,248,255,0.95)";
  g.shadowColor = "rgba(190,225,255,0.9)";
  g.shadowBlur = 4;
  branch(530, 500, -1.6, 34, 3.4);
  branch(530, 500, -0.5, 22, 2.4);
  branch(530, 500, -2.6, 24, 2.4);
  branch(250, 280, 0.2, 14, 1.6);
  const t = texture(c);
  return t;
}

export function softDot() {
  const [c, g] = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.35, "rgba(255,255,255,0.75)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return texture(c);
}

export function skyTex() {
  const [c, g] = canvas(512, 512);
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, "#1c2b58");
  gr.addColorStop(0.55, "#5d5f8f");
  gr.addColorStop(0.78, "#d9896a");
  gr.addColorStop(1, "#f2c27e");
  g.fillStyle = gr;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(255,255,255,${rnd() * 0.8})`;
    g.fillRect(rnd() * 512, rnd() * 220, 1.6, 1.6);
  }
  g.fillStyle = "#1a1726";
  let x = 0;
  while (x < 512) {
    const w = range(30, 70);
    const h = range(50, 150);
    g.fillRect(x, 512 - h, w, h);
    g.fillStyle = "#ffcf7a";
    for (let i = 0; i < 9; i++) if (rnd() < 0.55) g.fillRect(x + 6 + (i % 3) * (w / 3.5), 512 - h + 10 + Math.floor(i / 3) * 18, 5, 7);
    g.fillStyle = "#1a1726";
    x += w + range(0, 6);
  }
  return texture(c);
}

/** Трёхмерный шум для объёмного пламени и дыма. */
export function noise3D(size = 48) {
  const data = new Uint8Array(size * size * size);
  const cells = [6, 12, 24];
  const grids = cells.map((n) => Float32Array.from({ length: n * n * n }, () => rnd()));
  const sample = (g: Float32Array, n: number, x: number, y: number, z: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const sm = (t: number) => t * t * (3 - 2 * t);
    const u = sm(x - xi);
    const v = sm(y - yi);
    const w = sm(z - zi);
    let s = 0;
    for (let k = 0; k < 8; k++) {
      const a = (xi + (k & 1)) % n;
      const b = (yi + ((k >> 1) & 1)) % n;
      const c = (zi + (k >> 2)) % n;
      s += g[(c * n + b) * n + a] * (k & 1 ? u : 1 - u) * ((k >> 1) & 1 ? v : 1 - v) * (k >> 2 ? w : 1 - w);
    }
    return s;
  };
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let s = 0;
        let a = 0.57;
        for (let o = 0; o < 3; o++) {
          const n = cells[o];
          s += a * sample(grids[o], n, (x * n) / size, (y * n) / size, (z * n) / size);
          a *= 0.5;
        }
        data[(z * size + y) * size + x] = Math.max(0, Math.min(255, ((s - 0.5) * 1.7 + 0.5) * 255));
      }
    }
  }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
