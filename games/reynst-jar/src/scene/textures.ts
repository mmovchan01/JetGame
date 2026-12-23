import * as THREE from "three";

/** Все текстуры генерируются на лету: внешних ассетов нет. */

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
}

function toTex(c: HTMLCanvasElement, srgb: boolean, rx = 1, ry = 1) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  return t;
}

/** тайлящийся 3D-шум: R и G — независимые фрактальные каналы */
export function noise3D(size = 40): THREE.Data3DTexture {
  const data = new Uint8Array(size * size * size * 2);
  const r = rng(77);
  const layers: { p: number; a: number; l: Float32Array }[][] = [[], []];
  for (let ch = 0; ch < 2; ch++) {
    for (const [p, a] of [[5, 0.55], [10, 0.3], [20, 0.15]] as const) {
      const l = new Float32Array(p * p * p);
      for (let i = 0; i < l.length; i++) l[i] = r();
      layers[ch].push({ p, a, l });
    }
  }
  const sm = (t: number) => t * t * (3 - 2 * t);
  let o = 0;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        for (let ch = 0; ch < 2; ch++) {
          let v = 0;
          for (const { p, a, l } of layers[ch]) {
            const fx = (x / size) * p, fy = (y / size) * p, fz = (z / size) * p;
            const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
            const u = sm(fx - x0), w = sm(fy - y0), q = sm(fz - z0);
            const x1 = (x0 + 1) % p, y1 = ((y0 + 1) % p) * p, z1 = ((z0 + 1) % p) * p * p;
            const Y0 = y0 * p, Z0 = z0 * p * p;
            const c00 = l[x0 + Y0 + Z0] * (1 - u) + l[x1 + Y0 + Z0] * u;
            const c10 = l[x0 + y1 + Z0] * (1 - u) + l[x1 + y1 + Z0] * u;
            const c01 = l[x0 + Y0 + z1] * (1 - u) + l[x1 + Y0 + z1] * u;
            const c11 = l[x0 + y1 + z1] * (1 - u) + l[x1 + y1 + z1] * u;
            v += a * ((c00 * (1 - w) + c10 * w) * (1 - q) + (c01 * (1 - w) + c11 * w) * q);
          }
          v = Math.max(0, Math.min(1, (v - 0.5) * 1.9 + 0.5));
          data[o++] = v * 255;
        }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** верстак: доски с волокном, пятнами масла и прожогами */
export function woodTextures() {
  const W = 1024;
  const { c, g } = canvas(W, W);
  const { c: rc, g: rg } = canvas(W, W);
  const r = rng(5);
  const planks = 5;
  for (let i = 0; i < planks; i++) {
    const y = (i * W) / planks;
    const h = W / planks;
    const l = 25 + r() * 8;
    g.fillStyle = `hsl(${25 + r() * 7}, ${30 + r() * 10}%, ${l}%)`;
    g.fillRect(0, y, W, h);
    rg.fillStyle = "rgb(168,168,168)";
    rg.fillRect(0, y, W, h);
    const knots = Array.from({ length: 2 }, () => ({ x: r() * W, y: y + h * (0.25 + r() * 0.5), s: 10 + r() * 16 }));
    for (let k = 0; k < 150; k++) {
      const yy = y + r() * h;
      const dark = r() < 0.6;
      g.strokeStyle = dark ? `rgba(38,20,8,${0.05 + r() * 0.2})` : `rgba(235,190,130,${0.03 + r() * 0.08})`;
      g.lineWidth = 0.5 + r() * 1.8;
      rg.strokeStyle = `rgba(${dark ? 90 : 220},${dark ? 90 : 220},${dark ? 90 : 220},.25)`;
      const ph = r() * 9;
      for (const ctx of [g, rg]) {
        ctx.beginPath();
        for (let x = 0; x <= W; x += 24) {
          let dy = Math.sin(x * 0.006 + ph) * 4;
          for (const n of knots) {
            const dx = (x - n.x) / (n.s * 3.2);
            dy += Math.sign(yy - n.y) * Math.exp(-dx * dx) * n.s * Math.exp(-Math.abs(yy - n.y) / 40);
          }
          if (x === 0) ctx.moveTo(x, yy + dy);
          else ctx.lineTo(x, yy + dy);
        }
        ctx.stroke();
      }
    }
    for (const n of knots) {
      const gr = g.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.s);
      gr.addColorStop(0, "rgba(30,14,6,.85)");
      gr.addColorStop(1, "rgba(40,20,8,0)");
      g.fillStyle = gr;
      g.fillRect(n.x - n.s, n.y - n.s, n.s * 2, n.s * 2);
    }
    g.fillStyle = "rgba(10,5,2,.9)";
    g.fillRect(0, y - 1.5, W, 3);
    rg.fillStyle = "rgb(20,20,20)";
    rg.fillRect(0, y - 2, W, 4);
  }
  for (let i = 0; i < 26; i++) {
    const x = r() * W, y = r() * W, s = 14 + r() * 70;
    const gr = g.createRadialGradient(x, y, s * 0.2, x, y, s);
    gr.addColorStop(0, `rgba(12,8,5,${0.12 + r() * 0.35})`);
    gr.addColorStop(0.8, `rgba(12,8,5,${0.05 + r() * 0.12})`);
    gr.addColorStop(1, "rgba(12,8,5,0)");
    g.fillStyle = gr;
    g.fillRect(x - s, y - s, s * 2, s * 2);
    rg.fillStyle = `rgba(60,60,60,${r() * 0.35})`;
    rg.beginPath();
    rg.arc(x, y, s * 0.8, 0, 7);
    rg.fill();
  }
  for (let i = 0; i < 70; i++) {
    const x = r() * W, y = r() * W, a = r() * 6.28, len = 15 + r() * 90;
    g.strokeStyle = `rgba(222,184,136,${0.1 + r() * 0.22})`;
    g.lineWidth = 0.6 + r();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  return { map: toTex(c, true, 2.2, 1.5), rough: toTex(rc, false, 2.2, 1.5) };
}

/** стена гаража: снизу масляная краска, сверху побелка */
export function wallTexture() {
  const W = 1024, H = 1024;
  const { c, g } = canvas(W, H);
  const r = rng(19);
  g.fillStyle = "#a9a797";
  g.fillRect(0, 0, W, H);
  const split = H * 0.52;
  g.fillStyle = "#4d6b62";
  g.fillRect(0, split, W, H - split);
  g.fillStyle = "#2f423c";
  g.fillRect(0, split - 5, W, 8);
  for (let i = 0; i < 1500; i++) {
    const x = r() * W, y = r() * H, s = 6 + r() * 70;
    const gr = g.createRadialGradient(x, y, 0, x, y, s);
    const d = r() < 0.6;
    gr.addColorStop(0, d ? `rgba(26,28,24,${r() * 0.09})` : `rgba(226,226,206,${r() * 0.06})`);
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  for (let i = 0; i < 26; i++) {
    let x = r() * W, y = split + r() * (H - split) * 0.8;
    g.fillStyle = `rgba(160,156,138,${0.4 + r() * 0.4})`;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 7; k++) {
      x += (r() - 0.5) * 26;
      y += (r() - 0.4) * 20;
      g.lineTo(x, y);
    }
    g.fill();
  }
  for (let i = 0; i < 7; i++) {
    let x = r() * W, y = r() * H;
    g.strokeStyle = "rgba(20,20,17,.5)";
    g.lineWidth = 0.8 + r();
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 16; k++) {
      x += (r() - 0.5) * 32;
      y += 8 + r() * 16;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  return toTex(c, true);
}

/** мелкие царапины и потёртости: карта шероховатости (G) */
export function scratchTexture(seed: number, base: number, n: number, horizontal = 0) {
  const W = 512;
  const { c, g } = canvas(W, W);
  const r = rng(seed);
  g.fillStyle = `rgb(${base},${base},${base})`;
  g.fillRect(0, 0, W, W);
  for (let i = 0; i < 90; i++) {
    const x = r() * W, y = r() * W, s = 20 + r() * 90, v = r() < 0.5 ? 255 : 0;
    const gr = g.createRadialGradient(x, y, 0, x, y, s);
    gr.addColorStop(0, `rgba(${v},${v},${v},${r() * 0.12})`);
    gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr;
    g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  for (let i = 0; i < n; i++) {
    const x = r() * W, y = r() * W;
    const a = r() < horizontal ? (r() - 0.5) * 0.05 : r() * 6.28;
    const len = r() < horizontal ? 60 + r() * 300 : 6 + r() * r() * 120;
    const v = r() < 0.75 ? 255 : 20;
    g.strokeStyle = `rgba(${v},${v},${v},${0.08 + r() * 0.42})`;
    g.lineWidth = 0.4 + r() * 0.9;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + (r() - 0.5) * 6, y + Math.sin(a) * len * 0.5, x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  const t = toTex(c, false, 2, 1);
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; // без видимого шва на образующей
  return t;
}

/** печатная этикетка газировки: обгорает вместе с краской */
export function sodaLabel() {
  const W = 1024, H = 512;
  const { c, g } = canvas(W, H);
  g.fillStyle = "#c9d8a0";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#2f6b3c";
  g.fillRect(0, 0, W, 64);
  g.fillRect(0, H - 58, W, 58);
  g.fillStyle = "#f3efd9";
  g.fillRect(0, 64, W, 8);
  g.fillRect(0, H - 66, W, 8);
  for (const cx of [256, 768]) {
    g.fillStyle = "#e6b93a";
    g.beginPath();
    g.arc(cx, H / 2, 128, 0, 7);
    g.fill();
    g.fillStyle = "#f3efd9";
    g.beginPath();
    g.arc(cx, H / 2, 116, 0, 7);
    g.fill();
    g.fillStyle = "#2f6b3c";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "700 74px 'PT Sans Narrow', 'Arial Narrow', sans-serif";
    g.fillText("ДЮШЕС", cx, H / 2 - 8);
    g.font = "400 22px 'PT Sans Narrow', 'Arial Narrow', sans-serif";
    g.fillText("напиток газированный", cx, H / 2 + 44);
  }
  return toTex(c, true);
}

/** наклейка с надписью для реквизита */
export function tagTexture(lines: string[], bg: string, fg: string, w = 256, h = 160) {
  const { c, g } = canvas(w, h);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = fg;
  g.lineWidth = 5;
  g.strokeRect(9, 9, w - 18, h - 18);
  g.fillStyle = fg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  lines.forEach((t, i) => {
    g.font = `700 ${i === 0 ? 46 : 26}px 'PT Sans Narrow', 'Arial Narrow', sans-serif`;
    g.fillText(t, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 46);
  });
  return toTex(c, true);
}

export function softDot() {
  const { c, g } = canvas(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return toTex(c, false);
}
