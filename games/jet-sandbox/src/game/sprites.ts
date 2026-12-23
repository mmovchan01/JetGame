import type { DataType } from "./levels";
import type { Item } from "./engine";

export const C = {
  ink: "#1b1a26",
  cream: "#fff4d8",
  paper: "#f0dcae",
  wall: "#eed6a2",
  wallDark: "#d3b27a",
  base: "#7d4a35",
  wood: "#d08a4e",
  woodDark: "#96562f",
  woodLight: "#e6aa6c",
  navy: "#2e3759",
  navyLight: "#4a5788",
  steel: "#a9b0c3",
  steelDark: "#6b7288",
  white: "#ffffff",
  red: "#e8453c",
  redDark: "#a32731",
  green: "#7be05a",
  greenDark: "#3f8a3a",
  yellow: "#ffd23f",
  orange: "#f58b2c",
  sky: "#8fd6f5",
};

export const TYPE_COLOR: Record<DataType, string> = { cat: "#ff9a3c", text: "#5bb8ff", audio: "#ff86b8" };

type Ctx = CanvasRenderingContext2D;

export function rect(c: Ctx, x: number, y: number, w: number, h: number, color: string) {
  c.fillStyle = color;
  c.fillRect(Math.round(x), Math.round(y), w, h);
}

const PAL: Record<string, string> = {
  k: C.ink, h: "#5a3524", s: "#f6c79a", d: "#d99a6c", r: C.red, R: C.redDark, w: C.white,
  g: "#33415f", y: C.yellow, b: "#3b5aa8", n: "#efe6d2", e: C.greenDark, G: "#8fd14f",
};

const HEAD = ["....kkkkkk....", "...khhhhhhk...", "..khhhhhhhhk..", ".ykhhhhhhhhky."];
const FRONT = [
  ...HEAD,
  ".ykhsshhsshky.",
  ".ykgwgssgwgky.",
  ".ykssssssssky.",
  "..ksssddsssk..",
  "...kkrrrrkk...",
  "..krrrwwrrrk..",
  ".krrrrwwrrrrk.",
  ".krkrrrrrrkrk.",
  ".kskrRRRRrksk.",
  "..kkbbbbbbkk..",
];
const BACK = [
  ...HEAD,
  ".ykhhhhhhhhky.",
  ".ykhhhhhhhhky.",
  ".ykhhhhhhhhky.",
  "..khhhhhhhhk..",
  "...kkrrrrkk...",
  "..krrrrrrrrk..",
  ".krrrrrrrrrrk.",
  ".krkrRRRRrkrk.",
  ".kskrrrrrrksk.",
  "..kkbbbbbbkk..",
];
const SIDE = [
  "....kkkkkk....",
  "...khhhhhhk...",
  "..khhhhhhhhk..",
  "..khhhyyhhhk..",
  "..khhhyyhssk..",
  "..khhhyysgwk..",
  "..khhhyssssk..",
  "..kkhhsssssk..",
  "....kksssk....",
  "...krrrrrrk...",
  "...krrrrrrk...",
  "...krrkrrrk...",
  "...krrksrrk...",
  "...kkbbbbkk...",
];
const LEGS_STAND = ["...kbbkkbbk...", "...knnkknnk...", "....kk..kk...."];
const LEGS_STEP = ["...kbbkkbbk...", "....kk.knnk...", "........kk...."];
const LEGS_SIDE = ["....kbbbbk....", "....knnnnk....", ".....kkkk....."];
const LEGS_SIDE_STEP = ["...kbbkkbbk...", "..knnk..knnk..", "...kk....kk..."];

const flip = (rows: string[]) => rows.map((r) => [...r].reverse().join(""));

const BUG_A = [
  "k..kkkk..k..",
  ".kkGGGGkk...",
  "kkGeGGeGGkk.",
  ".kGGGeGGkwk.",
  "kkGeGGGGkkk.",
  ".kkGGGGkk...",
  "k..kkkk..k..",
];
const BUG_B = [
  "..kkkkkk....",
  "kkkGGGGkk...",
  ".kGeGGeGGkk.",
  "kkGGGeGGkwk.",
  ".kGeGGGGkkk.",
  "kkkGGGGkk...",
  "..kkkkkk....",
];

const SPRITES: Record<string, string[]> = {
  down0: [...FRONT, ...LEGS_STAND],
  down1: [...FRONT, ...LEGS_STEP],
  down2: [...FRONT, ...flip(LEGS_STEP)],
  up0: [...BACK, ...LEGS_STAND],
  up1: [...BACK, ...LEGS_STEP],
  up2: [...BACK, ...flip(LEGS_STEP)],
  side0: [...SIDE, ...LEGS_SIDE],
  side1: [...SIDE, ...LEGS_SIDE_STEP],
  bug0: BUG_A,
  bug1: BUG_B,
};

const ICONS: Record<DataType, string[]> = {
  cat: ["x......x", "xx....xx", "xxxxxxxx", "x.xxxx.x", "xxxxxxxx", "xxx..xxx", "xxxxxxxx", ".xxxxxx."],
  text: [".xxxxxx.", "xxxxxxxx", "x......x", "xxxxxxxx", "x....xxx", "xxxxxxxx", ".xxxxxx.", ".xx....."],
  audio: ["..xxxxxx", "..xxxxxx", "..x....x", "..x....x", "..x....x", "xxx..xxx", "xxx..xxx", ".x....x."],
};

const HEART = [".kk.kk.", "kxxkxxk", "kxwxxxk", "kxxxxxk", ".kxxxk.", "..kxk..", "...k..."];

const cache = new Map<string, HTMLCanvasElement>();

function bake(key: string, w: number, h: number, paint: (c: Ctx) => void) {
  let cv = cache.get(key);
  if (!cv) {
    cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    paint(cv.getContext("2d")!);
    cache.set(key, cv);
  }
  return cv;
}

function paintRows(c: Ctx, rows: string[], color: (ch: string) => string | undefined, ox = 0, oy = 0) {
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const col = color(ch);
      if (col) rect(c, x + ox, y + oy, 1, 1, col);
    }),
  );
}

export function sprite(name: string, flipX = false): HTMLCanvasElement {
  const rows = SPRITES[name];
  return bake(name + (flipX ? "<" : ""), rows[0].length, rows.length, (c) => paintRows(c, flipX ? flip(rows) : rows, (ch) => PAL[ch]));
}

export function drawIcon(c: Ctx, type: DataType, x: number, y: number, color: string) {
  const cv = bake("i" + type + color, 8, 8, (k) => paintRows(k, ICONS[type], (ch) => (ch === "x" ? color : undefined)));
  c.drawImage(cv, Math.round(x), Math.round(y));
}

/** Предмет в руках, 14x14. */
export function drawItem(c: Ctx, item: Item, x: number, y: number) {
  x = Math.round(x);
  y = Math.round(y);
  if (item.kind === "data") {
    rect(c, x, y, 14, 14, C.ink);
    rect(c, x + 1, y + 1, 12, 12, TYPE_COLOR[item.type]);
    drawIcon(c, item.type, x + 3, y + 3, C.ink);
    if (!item.clean) {
      for (const [a, b, w, h] of [[0, 0, 5, 3], [0, 3, 3, 2], [9, 1, 4, 2], [11, 3, 2, 3], [1, 10, 3, 3], [8, 11, 6, 2], [6, 5, 2, 2]]) {
        rect(c, x + a, y + b, w, h, "#6d7a2c");
      }
      rect(c, x + 1, y + 1, 2, 1, "#a9b84a");
      rect(c, x + 10, y + 2, 2, 1, "#a9b84a");
      rect(c, x + 9, y + 11, 2, 1, "#a9b84a");
    } else rect(c, x + 1, y + 1, 12, 1, C.cream);
  } else {
    const pin = item.good ? C.yellow : C.steelDark;
    for (const o of [3, 6, 9]) {
      rect(c, x + o, y, 2, 14, pin);
      rect(c, x, y + o, 14, 2, pin);
    }
    rect(c, x + 1, y + 1, 12, 12, C.ink);
    drawIcon(c, item.type, x + 3, y + 3, item.good ? TYPE_COLOR[item.type] : C.steelDark);
  }
}

export function drawGpu(c: Ctx, x: number, y: number, opt: { type?: DataType; bar: number; barColor: string; mode: "idle" | "train" | "ready" | "warn" | "down"; t: number }) {
  const blink = Math.floor(opt.t * 6) % 2 === 0;
  const body = opt.mode === "down" ? "#5a2436" : C.navy;
  const edge = opt.mode === "down" ? "#8c3546" : C.navyLight;
  rect(c, x, y, 16, 28, C.ink);
  rect(c, x + 1, y + 1, 14, 26, body);
  rect(c, x + 1, y + 1, 14, 1, edge);
  rect(c, x + 1, y + 1, 1, 26, edge);
  const lit = opt.mode === "ready" || opt.mode === "warn";
  const scr = lit && opt.type ? (opt.mode === "warn" && blink ? C.red : TYPE_COLOR[opt.type]) : C.ink;
  rect(c, x + 2, y + 3, 12, 11, lit ? C.cream : C.ink);
  rect(c, x + 3, y + 4, 10, 9, scr);
  if (opt.type && opt.mode !== "idle") drawIcon(c, opt.type, x + 4, y + 4, lit ? C.ink : opt.mode === "down" ? C.red : TYPE_COLOR[opt.type]);
  rect(c, x + 2, y + 15, 12, 3, C.ink);
  if (opt.bar > 0) rect(c, x + 2, y + 15, Math.max(1, Math.round(12 * opt.bar)), 3, opt.barColor);
  for (let i = 0; i < 2; i++) {
    const ry = y + 20 + i * 3;
    rect(c, x + 3, ry, 6, 2, C.ink);
    const on = opt.mode === "train" ? Math.floor(opt.t * 8 + i * 3) % 3 !== 0 : opt.mode !== "idle";
    const led = opt.mode === "down" ? (blink ? C.red : C.redDark) : on ? C.green : C.greenDark;
    rect(c, x + 11, ry, 2, 2, led);
  }
}

export function drawCabinet(c: Ctx, x: number, y: number, type: DataType) {
  rect(c, x, y, 16, 24, C.ink);
  rect(c, x + 1, y + 1, 14, 22, TYPE_COLOR[type]);
  rect(c, x + 1, y + 1, 14, 2, C.cream);
  rect(c, x + 3, y + 4, 10, 10, C.cream);
  drawIcon(c, type, x + 4, y + 5, C.ink);
  rect(c, x + 1, y + 15, 14, 1, C.ink);
  rect(c, x + 6, y + 18, 4, 2, C.ink);
}

export function drawWasher(c: Ctx, x: number, y: number, t: number, busy: boolean) {
  rect(c, x, y, 16, 21, C.ink);
  rect(c, x + 1, y + 1, 14, 19, C.cream);
  rect(c, x + 1, y + 18, 14, 2, C.wallDark);
  rect(c, x + 2, y + 2, 5, 2, C.steel);
  rect(c, x + 11, y + 2, 2, 2, busy ? C.green : C.red);
  rect(c, x + 3, y + 6, 10, 11, C.ink);
  rect(c, x + 2, y + 7, 12, 9, C.ink);
  rect(c, x + 4, y + 7, 8, 9, C.sky);
  rect(c, x + 3, y + 8, 10, 7, C.sky);
  const f = busy ? Math.floor(t * 12) % 4 : 0;
  const wave = [[4, 12], [6, 10], [9, 11], [7, 13]];
  wave.forEach(([a, b], i) => rect(c, x + a + ((f + i) % 2), y + b - (f === i ? 2 : 0), 2, 2, i % 2 ? C.white : "#3f8fd0"));
}

export function drawPad(c: Ctx, x: number, y: number) {
  rect(c, x, y + 8, 16, 8, C.ink);
  rect(c, x + 1, y + 9, 14, 6, C.steelDark);
  for (let i = 0; i < 4; i++) rect(c, x + 1 + i * 4, y + 9, 2, 2, C.yellow);
  rect(c, x + 1, y + 13, 14, 2, C.steel);
}

export function drawRocket(c: Ctx, x: number, y: number, flame: number) {
  rect(c, x + 6, y, 4, 2, C.ink);
  rect(c, x + 4, y + 2, 8, 16, C.ink);
  rect(c, x + 6, y + 1, 4, 3, C.red);
  rect(c, x + 5, y + 4, 6, 13, C.white);
  rect(c, x + 10, y + 4, 1, 13, C.steel);
  rect(c, x + 6, y + 6, 4, 4, C.ink);
  rect(c, x + 7, y + 7, 2, 2, C.sky);
  rect(c, x + 2, y + 12, 3, 7, C.ink);
  rect(c, x + 11, y + 12, 3, 7, C.ink);
  rect(c, x + 3, y + 13, 2, 5, C.red);
  rect(c, x + 11, y + 13, 2, 5, C.red);
  if (flame > 0) {
    rect(c, x + 5, y + 18, 6, 4, C.orange);
    rect(c, x + 6, y + 18, 4, 3 + flame, C.yellow);
  }
}

export function drawCoffee(c: Ctx, x: number, y: number, ready: boolean, t: number) {
  rect(c, x, y, 16, 22, C.ink);
  rect(c, x + 1, y + 1, 14, 20, "#6e3b34");
  rect(c, x + 1, y + 1, 14, 2, "#a05a4a");
  rect(c, x + 11, y + 4, 2, 2, ready ? C.green : C.red);
  rect(c, x + 3, y + 7, 10, 10, C.ink);
  rect(c, x + 5, y + 11, 5, 5, C.cream);
  rect(c, x + 10, y + 12, 2, 3, C.cream);
  if (ready) {
    const o = Math.floor(t * 4) % 2;
    rect(c, x + 5 + o, y + 8, 1, 2, C.steel);
    rect(c, x + 8 - o, y + 8, 1, 2, C.steel);
  }
}

export function drawTrash(c: Ctx, x: number, y: number) {
  rect(c, x + 1, y, 14, 4, C.ink);
  rect(c, x + 2, y + 1, 12, 2, C.steel);
  rect(c, x + 2, y + 4, 12, 13, C.ink);
  rect(c, x + 3, y + 4, 10, 12, C.steelDark);
  for (const o of [4, 7, 10]) rect(c, x + o, y + 6, 2, 8, C.steel);
}

export function drawDesk(c: Ctx, x: number, y: number, seed: number, t: number, joinL: boolean, joinR: boolean) {
  const x0 = joinL ? x : x + 1;
  const w = 16 - (joinL ? 0 : 1) - (joinR ? 0 : 1);
  rect(c, x0, y + 1, w, 15, C.ink);
  const ix = joinL ? x : x + 2;
  const iw = w - (joinL ? 0 : 1) - (joinR ? 0 : 1);
  rect(c, ix, y + 2, iw, 8, C.woodLight);
  rect(c, ix, y + 9, iw, 2, C.wood);
  rect(c, ix, y + 11, iw, 4, C.woodDark);
  rect(c, x + 3, y - 6, 11, 10, C.ink);
  rect(c, x + 4, y - 5, 9, 7, "#22405a");
  rect(c, x + 7, y + 4, 3, 2, C.ink);
  const l = Math.floor(t * 2 + seed) % 4;
  for (let i = 0; i < 3; i++) rect(c, x + 5, y - 4 + i * 2, 2 + ((i * 3 + l + seed) % 6), 1, i === 1 ? C.yellow : C.green);
  rect(c, x + 5, y + 7, 7, 2, C.cream);
}

export function drawPlant(c: Ctx, x: number, y: number) {
  rect(c, x + 3, y + 8, 10, 8, C.ink);
  rect(c, x + 4, y + 9, 8, 6, "#c4603c");
  rect(c, x + 4, y + 9, 8, 1, "#e58a5c");
  for (const [a, b, w, h] of [[5, -5, 6, 14], [1, -1, 6, 7], [9, -2, 6, 8]]) {
    rect(c, x + a - 1, y + b, w + 1, h, C.ink);
    rect(c, x + a, y + b + 1, w - 1, h - 2, C.greenDark);
    rect(c, x + a + 1, y + b + 2, 2, h - 4, "#69b84e");
  }
}

export function drawBox(c: Ctx, x: number, y: number) {
  rect(c, x + 1, y, 14, 16, C.ink);
  rect(c, x + 2, y + 1, 12, 5, "#dcb27c");
  rect(c, x + 2, y + 6, 12, 9, "#b98a54");
  rect(c, x + 7, y + 1, 2, 9, C.cream);
}

function url(key: string, w: number, h: number, paint: (c: Ctx) => void) {
  return bake("u" + key, w, h, paint).toDataURL();
}

export const icons = {
  type: (t: DataType, color: string) => url("t" + t + color, 8, 8, (c) => drawIcon(c, t, 0, 0, color)),
  heart: (full: boolean) =>
    url("h" + full, 7, 7, (c) => paintRows(c, HEART, (ch) => ({ k: full ? C.ink : "#4a4f63", x: full ? C.red : "#34384d", w: full ? "#ffb199" : "#34384d" })[ch])),
  data: (t: DataType, clean: boolean) => url("d" + t + clean, 14, 14, (c) => drawItem(c, { kind: "data", type: t, clean, wash: 0 }, 0, 0)),
  model: (t: DataType, good = true) => url("m" + t + good, 14, 14, (c) => drawItem(c, { kind: "model", type: t, good }, 0, 0)),
  cabinet: () => url("cab", 16, 24, (c) => drawCabinet(c, 0, 0, "cat")),
  washer: () => url("wash", 16, 21, (c) => drawWasher(c, 0, 0, 0, false)),
  gpu: (down = false) =>
    url("gpu" + down, 16, 28, (c) => drawGpu(c, 0, 0, { type: "cat", bar: down ? 0.4 : 0.7, barColor: down ? C.red : C.green, mode: down ? "down" : "train", t: 0 })),
  rocket: () => url("rocket", 16, 26, (c) => {
    drawPad(c, 0, 10);
    drawRocket(c, 0, 0, 0);
  }),
  coffee: () => url("coffee", 16, 22, (c) => drawCoffee(c, 0, 0, true, 0)),
  bug: () => url("bug", 12, 7, (c) => c.drawImage(sprite("bug0"), 0, 0)),
  hero: () => url("hero", 14, 17, (c) => c.drawImage(sprite("down0"), 0, 0)),
};

