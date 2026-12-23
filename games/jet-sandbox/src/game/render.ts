import { COLS, ROWS, TILE, WORLD_H, WORLD_W, type Game, type Station } from "./engine";
import { C, drawBox, drawCabinet, drawCoffee, drawDesk, drawGpu, drawItem, drawPad, drawPlant, drawRocket, drawTrash, drawWasher, rect, sprite, TYPE_COLOR } from "./sprites";

type Ctx = CanvasRenderingContext2D;

const textCache = new Map<string, HTMLCanvasElement>();

/** Текст рисуется в крошечный холст и обрезается по порогу, чтобы не было сглаживания. */
function text(c: Ctx, str: string, cx: number, y: number, color: string) {
  const key = color + str;
  let cv = textCache.get(key);
  if (!cv) {
    cv = document.createElement("canvas");
    const w = str.length * 8 + 3;
    cv.width = w;
    cv.height = 12;
    const k = cv.getContext("2d")!;
    k.font = '8px "Press Start 2P"';
    k.textBaseline = "alphabetic";
    k.fillStyle = color;
    k.fillText(str, 2, 10);
    const img = k.getImageData(0, 0, w, 12);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i] > 110 ? 255 : 0;
    k.putImageData(img, 0, 0);
    // Тёмная плашка: надпись читается и на стене, и на полу.
    k.globalCompositeOperation = "destination-over";
    rect(k, 0, 0, w, 12, C.ink);
    if (textCache.size > 150) textCache.clear();
    textCache.set(key, cv);
  }
  c.drawImage(cv, Math.round(cx - cv.width / 2), Math.round(y - 10));
}

const SKY = {
  day: ["#8fd6f5", "#c9eefb", "#6d8fb0"],
  sunset: ["#ff9d6b", "#ffd08a", "#7d4a6b"],
  night: ["#26305c", "#34427a", "#151a33"],
};

function drawRoom(c: Ctx, g: Game) {
  const [a, b, dot] = g.map.floor;
  for (let y = 1; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const px = x * TILE;
      const py = y * TILE;
      rect(c, px, py, TILE, TILE, (x + y) % 2 ? a : b);
      rect(c, px + ((x * 7 + y * 3) % 12) + 1, py + ((x * 5 + y * 11) % 12) + 1, 2, 1, dot);
    }
  }
  rect(c, 0, 0, WORLD_W, 13, C.wall);
  rect(c, 0, 0, WORLD_W, 1, C.wallDark);
  rect(c, 0, 13, WORLD_W, 3, C.base);
  rect(c, 0, 16, WORLD_W, 2, dot);
  const [s1, s2, city] = SKY[g.cfg.sky];
  for (const wx of g.map.windows) {
    rect(c, wx, 2, 16, 10, C.ink);
    rect(c, wx + 1, 3, 14, 8, s1);
    rect(c, wx + 1, 7, 14, 4, s2);
    for (const [ox, h] of [[1, 3], [4, 5], [8, 2], [11, 4]]) {
      rect(c, wx + ox, 11 - h, 3, h, city);
      if (g.cfg.sky === "night") rect(c, wx + ox + 1, 11 - h + 1, 1, 1, C.yellow);
    }
    rect(c, wx + 7, 3, 1, 8, C.ink);
  }
  drawMonitor(c, g);
}

/** Экран на стене показывает кривую loss у самой старой GPU. */
function drawMonitor(c: Ctx, g: Game) {
  const x = g.map.monitor.x;
  const w = 32;
  rect(c, x, 1, w, 12, C.ink);
  rect(c, x + 1, 2, w - 2, 10, "#1f3a34");
  const racks = g.stations.filter((s) => s.kind === "gpu" && s.state !== "idle");
  const s = racks.sort((p, q) => q.progress + q.timer - p.progress - p.timer)[0];
  if (!s) {
    if (Math.floor(g.time * 2) % 2) rect(c, x + 3, 9, 3, 1, C.green);
    return;
  }
  const over = s.state === "overfit" ? 1 : Math.min(1, s.timer / g.cfg.readyWindow);
  const n = w - 4;
  const trainPart = Math.round(n * 0.62);
  const upto = s.state === "train" || s.state === "oom" ? Math.round(trainPart * s.progress) : trainPart + Math.round((n - trainPart) * over);
  for (let i = 0; i <= upto; i++) {
    const down = Math.exp((-3.2 * Math.min(i, trainPart)) / trainPart);
    const up = i > trainPart ? Math.pow((i - trainPart) / (n - trainPart), 2) : 0;
    const noise = ((i * 7919) % 5) / 12;
    const v = Math.min(1, down + up * 0.9) * 7 + noise;
    rect(c, x + 2 + i, 10 - v, 1, 2, i > trainPart + 5 ? C.red : s.state === "oom" ? C.steelDark : C.green);
  }
}

function drawStation(c: Ctx, g: Game, s: Station) {
  const x = s.tx * TILE;
  const y = s.ty * TILE;
  const t = g.time;
  switch (s.kind) {
    case "data":
      return drawCabinet(c, x, y - 8, s.type);
    case "clean":
      return drawWasher(c, x, y - 5, t, s.busy);
    case "coffee":
      return drawCoffee(c, x, y - 6, s.cooldown <= 0, t);
    case "trash":
      return drawTrash(c, x, y - 1);
    case "prod": {
      drawPad(c, x, y);
      if (g.launch > 0.35) {
        const k = 1.1 - g.launch;
        const fy = y - 10 - k * k * 260;
        drawRocket(c, x, fy, 2 + (Math.floor(t * 20) % 3));
      } else drawRocket(c, x, y - 10 + Math.round(g.launch * 20), 0);
      return;
    }
    case "gpu": {
      const warn = s.state === "ready" && s.timer > g.cfg.readyWindow * 0.55;
      const down = s.state === "oom" || s.state === "overfit";
      const mode = down ? "down" : s.state === "ready" ? (warn ? "warn" : "ready") : s.state;
      const bar = down ? s.fix : s.state === "ready" ? 1 - s.timer / g.cfg.readyWindow : s.progress;
      const barColor = down ? C.yellow : s.state === "ready" ? (warn ? C.red : C.cream) : s.gnawed ? C.steelDark : C.green;
      drawGpu(c, x, y - 12, { type: s.state === "idle" ? undefined : s.type, bar: s.state === "idle" ? 0 : bar, barColor, mode: mode as "idle", t });
      if (down) {
        for (let i = 0; i < 3; i++) {
          const k = (t * 0.9 + i / 3) % 1;
          rect(c, x + 5 + i * 2 + Math.sin(k * 6 + i) * 2, y - 12 - k * 10, 3, 3, k > 0.6 ? C.steelDark : "#3a3f52");
        }
      }
      return;
    }
  }
}

function bracket(c: Ctx, x: number, y: number, w: number, h: number, color: string) {
  for (const [ox, oy, col] of [[1, 1, C.ink], [0, 0, color]] as const) {
    const X = x + ox;
    const Y = y + oy;
    for (const [px, py, dx, dy] of [[X, Y, 1, 1], [X + w - 1, Y, -1, 1], [X, Y + h - 1, 1, -1], [X + w - 1, Y + h - 1, -1, -1]]) {
      rect(c, dx > 0 ? px : px - 3, py, 4, 1, col);
      rect(c, px, dy > 0 ? py : py - 3, 1, 4, col);
    }
  }
}

export function render(c: Ctx, g: Game, opts: { arrow: boolean; calm: boolean; demo: boolean }) {
  c.imageSmoothingEnabled = false;
  c.setTransform(1, 0, 0, 1, 0, 0);
  if (g.shake > 0 && !opts.calm) c.translate(Math.round(Math.sin(g.time * 90) * 2), Math.round(Math.cos(g.time * 70) * 1.5));
  drawRoom(c, g);

  const p = g.player;
  const items: { y: number; draw: () => void }[] = [];
  g.grid.forEach((row, ty) =>
    row.forEach((ch, tx) => {
      const x = tx * TILE;
      const y = ty * TILE;
      if (ch === "D") items.push({ y: y + 15, draw: () => drawDesk(c, x, y, tx * 3 + ty, g.time, row[tx - 1] === "D", row[tx + 1] === "D") });
      else if (ch === "p") items.push({ y: y + 15, draw: () => drawPlant(c, x, y) });
      else if (ch === "b") items.push({ y: y + 15, draw: () => drawBox(c, x, y) });
    }),
  );
  for (const s of g.stations) items.push({ y: s.ty * TILE + 15, draw: () => drawStation(c, g, s) });
  for (const b of g.bugs) {
    items.push({
      y: b.y,
      draw: () => {
        rect(c, b.x - 5, b.y + 2, 10, 1, "rgba(27,26,38,.35)");
        c.drawImage(sprite(Math.floor(b.t * (b.gnaw ? 12 : 7)) % 2 ? "bug0" : "bug1", b.flip), Math.round(b.x - 6), Math.round(b.y - 5));
      },
    });
  }
  items.push({
    y: p.y,
    draw: () => {
      const px = Math.round(p.x);
      const py = Math.round(p.y);
      if (p.safe > 0 && p.stun <= 0 && Math.floor(g.time * 12) % 2) return;
      rect(c, px - 6, py + 2, 12, 2, "rgba(27,26,38,.35)");
      const f = p.moving ? Math.floor(p.walk / 9) % 4 : 0;
      const side = p.dir === "left" || p.dir === "right";
      const name = side ? "side" + (f % 2) : p.dir + (f === 1 ? 1 : f === 3 ? 2 : 0);
      const bob = p.moving && f % 2 ? 1 : 0;
      c.drawImage(sprite(name, p.dir === "left"), px - 7, py - 14 - bob);
      if (p.boost > 0) {
        for (let i = 0; i < 2; i++) {
          const k = (g.time * 2 + i / 2) % 1;
          rect(c, px - 8 + i * 15, py - 6 - k * 8, 1, 3, C.yellow);
        }
      }
      if (g.hand) {
        drawItem(c, g.hand, px - 7, py - 28 - bob);
        if (g.hand.kind === "data" && !g.hand.clean && g.hand.wash > 0) {
          rect(c, px - 8, py - 33, 16, 4, C.ink);
          rect(c, px - 7, py - 32, Math.round(14 * g.hand.wash), 2, C.sky);
        }
      }
    },
  });
  items.sort((a, b) => a.y - b.y);
  for (const i of items) i.draw();

  if (!opts.demo && g.target) {
    const s = g.target;
    const h = g.hint();
    const top = s.kind === "gpu" ? 13 : s.kind === "prod" ? 11 : s.kind === "data" ? 9 : 7;
    const o = h.active && Math.floor(g.time * 4) % 2 ? 1 : 0;
    bracket(c, s.tx * TILE - 1 - o, s.ty * TILE - top - o, 18 + o * 2, 17 + top + o * 2, h.active ? C.yellow : C.cream);
  }

  if (opts.arrow) {
    const s = g.advise();
    if (s && s !== g.target) {
      const ax = s.tx * TILE + 8;
      const ay = s.ty * TILE + (s.ty < 4 ? 19 : -20) + Math.round(Math.sin(g.time * 7) * 2);
      const up = s.ty < 4;
      for (let i = 0; i < 6; i++) {
        const w = up ? i : 5 - i;
        rect(c, ax - w - 2, ay + i, w * 2 + 4, 1, C.ink);
        if (w > 0 || i === (up ? 1 : 4)) rect(c, ax - w - 1, ay + i, w * 2 + 2, 1, C.yellow);
      }
    }
  }

  for (const q of g.particles) rect(c, q.x - 1, q.y - 1, 2, 2, q.color);
  if (!opts.demo) for (const f of g.floats) text(c, f.text, f.x, Math.max(11, f.y), f.color);
  c.setTransform(1, 0, 0, 1, 0, 0);
}

export { WORLD_H, WORLD_W, TYPE_COLOR };
