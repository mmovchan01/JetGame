import { levelCfg, MAPS, TYPE_NAME, type DataType, type LevelCfg, type OfficeMap } from "./levels";

export const TILE = 16;
export const COLS = 15;
export const ROWS = 10;
export const WORLD_W = COLS * TILE;
export const WORLD_H = ROWS * TILE;
export const MAX_HP = 3;

const ALL_TYPES: DataType[] = ["cat", "text", "audio"];
const WASH_TIME = 1.1;
const FIX_TIME = 1.3;
const BOOST_TIME = 7;
const COFFEE_COOLDOWN = 18;
const REACH = 9;

export interface Input {
  x: number;
  y: number;
  action: boolean;
}

export type Item =
  | { kind: "data"; type: DataType; clean: boolean; wash: number }
  | { kind: "model"; type: DataType; good: boolean };

export type StationKind = "data" | "clean" | "gpu" | "prod" | "coffee" | "trash";
export type RackState = "idle" | "train" | "ready" | "oom" | "overfit";

export interface Station {
  id: number;
  kind: StationKind;
  tx: number;
  ty: number;
  type: DataType;
  state: RackState;
  good: boolean;
  progress: number;
  timer: number;
  fix: number;
  cooldown: number;
  gnawed: boolean;
  busy: boolean;
}

export interface Ticket {
  id: number;
  type: DataType;
  left: number;
  total: number;
}

export interface Bug {
  x: number;
  y: number;
  path: [number, number][];
  rack: Station | null;
  gnaw: boolean;
  t: number;
  flip: boolean;
}

export interface Float {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

export type Sfx =
  | "pick" | "drop" | "wash" | "washed" | "train" | "ready" | "warn" | "overfit"
  | "deploy" | "bad" | "nope" | "bug" | "squash" | "hit" | "oom" | "fixed"
  | "coffee" | "ticket" | "fail" | "trash";

export type Dir = "up" | "down" | "left" | "right";

const VEC: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export class Game {
  cfg: LevelCfg;
  map: OfficeMap;
  grid: string[][] = [];
  stations: Station[] = [];
  player = { x: 7 * TILE + 8, y: 6 * TILE + 10, dir: "down" as Dir, walk: 0, moving: false, stun: 0, safe: 0, boost: 0 };
  hand: Item | null = null;
  tickets: Ticket[] = [];
  bugs: Bug[] = [];
  floats: Float[] = [];
  particles: Particle[] = [];
  sfx: Sfx[] = [];

  hp: number;
  score: number;
  done = 0;
  combo = 0;
  bestCombo = 0;
  squashed = 0;
  time = 0;
  shake = 0;
  launch = 0;
  status: "play" | "won" | "lost" = "play";
  target: Station | null = null;

  private held = false;
  private nextTicket = 1;
  private nextBug: number;
  private nextOom: number;
  private ticketId = 1;
  private lastTypes: DataType[] = [];
  private warnBeep = 0;

  constructor(level: number, score = 0, hp = MAX_HP) {
    this.cfg = levelCfg(level);
    this.map = MAPS[this.cfg.map];
    this.score = score;
    this.hp = hp;
    this.nextBug = this.cfg.bugInterval * 0.6;
    this.nextOom = this.cfg.oomInterval;
    this.build();
  }

  get mult() {
    return Math.min(4, 1 + Math.floor(this.combo / 2));
  }

  private build() {
    let racks = 0;
    this.grid = this.map.rows.map((row, ty) =>
      [...row].map((ch, tx) => {
        const add = (kind: StationKind, type: DataType = "cat") => {
          this.stations.push({
            id: this.stations.length, kind, tx, ty, type, state: "idle", good: true,
            progress: 0, timer: 0, fix: 0, cooldown: 0, gnawed: false, busy: false,
          });
          return ch;
        };
        if (ch === "1" || ch === "2" || ch === "3") {
          const i = Number(ch) - 1;
          return i < this.cfg.types ? add("data", ALL_TYPES[i]) : "b";
        }
        if (ch === "G") return racks++ < this.cfg.racks ? add("gpu") : "b";
        if (ch === "C") return add("clean");
        if (ch === "P") return add("prod");
        if (ch === "T") return add("trash");
        if (ch === "K") return this.cfg.coffee ? add("coffee") : "p";
        return ch;
      }),
    );
  }

  solid(tx: number, ty: number) {
    if (tx < 0 || ty < 0 || tx >= COLS || ty >= ROWS) return true;
    return this.grid[ty][tx] !== ".";
  }

  private blocked(x: number, y: number) {
    for (const [ox, oy] of [[-5, -3], [4.9, -3], [-5, 2.9], [4.9, 2.9]]) {
      if (this.solid(Math.floor((x + ox) / TILE), Math.floor((y + oy) / TILE))) return true;
    }
    return false;
  }

  private say(x: number, y: number, text: string, color = "#fff4d8") {
    const half = text.length * 4 + 2;
    this.floats.push({ x: Math.max(half, Math.min(WORLD_W - half, x)), y: Math.max(12, y), text, color, life: 1.3 });
  }

  private puff(x: number, y: number, n: number, colors: string[], speed = 40) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 15, life: 0.35 + Math.random() * 0.35, color: colors[i % colors.length] });
    }
  }

  update(dt: number, input: Input) {
    if (this.status !== "play") return;
    this.time += dt;
    this.shake = Math.max(0, this.shake - dt);
    this.launch = Math.max(0, this.launch - dt);

    this.move(dt, input);
    this.target = this.findTarget();
    for (const s of this.stations) s.busy = false;
    const pressed = input.action && !this.held;
    this.held = input.action;
    if (this.player.stun <= 0) {
      if (pressed) this.press();
      if (input.action) this.hold(dt);
    }

    this.updateRacks(dt);
    this.updateBugs(dt);
    this.updateTickets(dt);

    for (const f of this.floats) {
      f.life -= dt;
      f.y -= 14 * dt;
    }
    this.floats = this.floats.filter((f) => f.life > 0);
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 90 * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);

    if (this.hp <= 0) this.status = "lost";
    else if (this.done >= this.cfg.quota) this.status = "won";
  }

  private move(dt: number, input: Input) {
    const p = this.player;
    p.stun = Math.max(0, p.stun - dt);
    p.safe = Math.max(0, p.safe - dt);
    p.boost = Math.max(0, p.boost - dt);
    let { x, y } = input;
    const len = Math.hypot(x, y);
    if (p.stun > 0 || len < 0.2) {
      p.moving = false;
      p.walk = 0;
      return;
    }
    x /= len;
    y /= len;
    p.moving = true;
    if (Math.abs(x) > Math.abs(y) + 0.1) p.dir = x > 0 ? "right" : "left";
    else if (Math.abs(y) > Math.abs(x) + 0.1) p.dir = y > 0 ? "down" : "up";
    const speed = p.boost > 0 ? 122 : 84;
    p.walk += dt * speed;
    const step = speed * dt;
    const nx = p.x + x * step;
    const ny = p.y + y * step;
    if (!this.blocked(nx, p.y)) p.x = nx;
    else if (Math.abs(y) < 0.2) this.slip(step, x, 0);
    if (!this.blocked(p.x, ny)) p.y = ny;
    else if (Math.abs(x) < 0.2) this.slip(step, 0, y);
  }

  /** Помогает обогнуть угол, если игрок почти попал в проход. */
  private slip(step: number, dx: number, dy: number) {
    const p = this.player;
    for (let o = 1; o <= 6; o++) {
      for (const s of [-1, 1]) {
        const tx = p.x + (dy ? o * s : Math.sign(dx) * 2);
        const ty = p.y + (dx ? o * s : Math.sign(dy) * 2);
        if (this.blocked(tx, ty)) continue;
        const mx = p.x + (dy ? s * Math.min(step, o) : 0);
        const my = p.y + (dx ? s * Math.min(step, o) : 0);
        if (!this.blocked(mx, my)) {
          p.x = mx;
          p.y = my;
        }
        return;
      }
    }
  }

  private findTarget(): Station | null {
    const p = this.player;
    const [fx, fy] = VEC[p.dir];
    let best: Station | null = null;
    let bestScore = Infinity;
    for (const s of this.stations) {
      const x0 = s.tx * TILE;
      const y0 = s.ty * TILE;
      const cx = Math.max(x0, Math.min(p.x, x0 + TILE));
      const cy = Math.max(y0, Math.min(p.y, y0 + TILE));
      if (Math.hypot(cx - p.x, cy - p.y) > REACH) continue;
      const dx = x0 + 8 - p.x;
      const dy = y0 + 8 - p.y;
      const d = Math.hypot(dx, dy) || 1;
      const score = d - (10 * (dx * fx + dy * fy)) / d;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  private bugInReach(): Bug | null {
    const p = this.player;
    const [fx, fy] = VEC[p.dir];
    let best: Bug | null = null;
    let bd = 17;
    for (const b of this.bugs) {
      const d = Math.min(Math.hypot(b.x - p.x, b.y - p.y), Math.hypot(b.x - p.x - fx * 10, b.y - p.y - fy * 10));
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  private press() {
    const p = this.player;
    const bug = this.bugInReach();
    if (bug) {
      this.bugs = this.bugs.filter((b) => b !== bug);
      this.squashed++;
      this.score += 25;
      this.puff(bug.x, bug.y - 3, 10, ["#8fd14f", "#4f8a2c", "#1b1a26"]);
      this.say(bug.x, bug.y - 10, "+25", "#b6f07a");
      this.sfx.push("squash");
      return;
    }
    const s = this.target;
    if (!s) return;
    const cx = s.tx * TILE + 8;
    const cy = s.ty * TILE - 2;
    const hand = this.hand;

    if (s.kind === "data") {
      if (!hand) {
        this.hand = { kind: "data", type: s.type, clean: false, wash: 0 };
        this.sfx.push("pick");
      } else if (hand.kind === "data" && !hand.clean) {
        const same = hand.type === s.type;
        this.hand = same ? null : { kind: "data", type: s.type, clean: false, wash: 0 };
        this.sfx.push(same ? "drop" : "pick");
      } else {
        this.say(cx, cy, "РУКИ ЗАНЯТЫ");
        this.sfx.push("nope");
      }
    } else if (s.kind === "clean") {
      if (!hand || hand.kind !== "data" || hand.clean) this.sfx.push("nope");
    } else if (s.kind === "gpu") {
      const model: Item | null = s.state === "ready" ? { kind: "model", type: s.type, good: s.good } : null;
      if (hand?.kind === "data" && (s.state === "idle" || s.state === "ready")) {
        s.state = "train";
        s.type = hand.type;
        s.good = hand.clean;
        s.progress = 0;
        s.timer = 0;
        this.hand = model;
        this.sfx.push("train");
      } else if (!hand && model) {
        this.hand = model;
        s.state = "idle";
        this.sfx.push("pick");
      } else if (s.state !== "oom" && s.state !== "overfit") {
        this.sfx.push("nope");
      }
    } else if (s.kind === "prod") {
      if (hand?.kind === "model") this.deploy(hand, cx, cy);
      else this.sfx.push("nope");
    } else if (s.kind === "trash") {
      if (hand) {
        this.hand = null;
        this.puff(cx, cy + 4, 8, ["#8d93a6", "#4a4f63"]);
        this.sfx.push("trash");
      } else this.sfx.push("nope");
    } else if (s.kind === "coffee") {
      if (s.cooldown <= 0) {
        s.cooldown = COFFEE_COOLDOWN;
        p.boost = BOOST_TIME;
        this.say(cx, cy, "КОФЕ!", "#ffd23f");
        this.sfx.push("coffee");
      } else this.sfx.push("nope");
    }
  }

  private hold(dt: number) {
    const s = this.target;
    if (!s) return;
    const cx = s.tx * TILE + 8;
    if (s.kind === "clean" && this.hand?.kind === "data" && !this.hand.clean) {
      const before = Math.floor(this.hand.wash * 5);
      this.hand.wash += dt / WASH_TIME;
      s.busy = true;
      if (Math.floor(this.hand.wash * 5) !== before) {
        this.sfx.push("wash");
        this.puff(cx, s.ty * TILE + 4, 2, ["#bfe9ff", "#ffffff"], 25);
      }
      if (this.hand.wash >= 1) {
        this.hand.clean = true;
        this.say(cx, s.ty * TILE - 4, "ЧИСТО!", "#bfe9ff");
        this.sfx.push("washed");
      }
    } else if (s.kind === "gpu" && (s.state === "oom" || s.state === "overfit")) {
      s.fix += dt / FIX_TIME;
      s.busy = true;
      if (s.fix >= 1) {
        s.fix = 0;
        s.state = s.state === "oom" ? "train" : "idle";
        this.say(cx, s.ty * TILE - 4, "ПОДНЯЛ!", "#b6f07a");
        this.sfx.push("fixed");
      }
    }
  }

  private deploy(model: { type: DataType; good: boolean }, cx: number, cy: number) {
    const match = this.tickets.filter((t) => t.type === model.type).sort((a, b) => a.left - b.left)[0];
    if (!match) {
      this.say(cx, cy, "НЕТ ТИКЕТА");
      this.sfx.push("nope");
      return;
    }
    this.hand = null;
    this.tickets = this.tickets.filter((t) => t !== match);
    this.done++;
    this.launch = 1.1;
    this.puff(cx, cy + 16, 16, ["#ffd23f", "#f58b2c", "#fff4d8"], 55);
    if (model.good) {
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      const pts = (100 + Math.round((match.left / match.total) * 10) * 10) * this.mult;
      this.score += pts;
      this.say(cx, cy - 6, "+" + pts, "#ffd23f");
      this.sfx.push("deploy");
    } else {
      this.combo = 0;
      this.score += 50;
      this.say(cx, cy - 6, "ACC 51%  +50", "#ffb199");
      this.sfx.push("bad");
    }
  }

  private updateRacks(dt: number) {
    let warning = false;
    for (const s of this.stations) {
      if (s.cooldown > 0) s.cooldown -= dt;
      if (s.kind !== "gpu") continue;
      s.gnawed = this.bugs.some((b) => b.gnaw && b.rack === s);
      const cx = s.tx * TILE + 8;
      if (s.state === "train" && !s.gnawed) {
        s.progress += dt / this.cfg.trainTime;
        if (s.progress >= 1) {
          s.progress = 1;
          s.state = "ready";
          s.timer = 0;
          this.sfx.push("ready");
        }
      } else if (s.state === "ready") {
        s.timer += dt;
        if (s.timer > this.cfg.readyWindow * 0.55) warning = true;
        if (s.timer >= this.cfg.readyWindow) {
          s.state = "overfit";
          s.fix = 0;
          this.combo = 0;
          this.say(cx, s.ty * TILE - 4, "OVERFIT!", "#ff8a7a");
          this.puff(cx, s.ty * TILE, 12, ["#e8453c", "#4a4f63"]);
          this.sfx.push("overfit");
        }
      }
    }
    this.warnBeep -= dt;
    if (warning && this.warnBeep <= 0) {
      this.warnBeep = 0.8;
      this.sfx.push("warn");
    }

    if (this.cfg.oomInterval > 0) {
      this.nextOom -= dt;
      if (this.nextOom <= 0) {
        const c = this.stations.filter((s) => s.kind === "gpu" && s.state === "train" && s.progress < 0.8);
        const broken = this.stations.some((s) => s.state === "oom");
        if (c.length && !broken) {
          const s = c[Math.floor(Math.random() * c.length)];
          s.state = "oom";
          s.fix = 0;
          this.say(s.tx * TILE + 8, s.ty * TILE - 4, "OOM!", "#ff8a7a");
          this.sfx.push("oom");
          this.nextOom = this.cfg.oomInterval * (0.75 + Math.random() * 0.5);
        } else this.nextOom = 1;
      }
    }
  }

  /** Поиск в ширину по тайлам. Возвращает путь без стартового тайла. */
  route(sx: number, sy: number, goal: (tx: number, ty: number) => boolean): [number, number][] | null {
    const key = (x: number, y: number) => y * COLS + x;
    const prev = new Map<number, number>();
    const q: [number, number][] = [[sx, sy]];
    prev.set(key(sx, sy), -1);
    while (q.length) {
      const [x, y] = q.shift()!;
      if (goal(x, y)) {
        const out: [number, number][] = [];
        let k = key(x, y);
        while (prev.get(k)! >= 0) {
          out.unshift([k % COLS, Math.floor(k / COLS)]);
          k = prev.get(k)!;
        }
        return out;
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (this.solid(nx, ny) || prev.has(key(nx, ny))) continue;
        prev.set(key(nx, ny), key(x, y));
        q.push([nx, ny]);
      }
    }
    return null;
  }

  private planBug(b: Bug) {
    const sx = Math.floor(b.x / TILE);
    const sy = Math.floor(b.y / TILE);
    const training = this.stations.filter((s) => s.kind === "gpu" && s.state === "train" && !this.bugs.some((o) => o !== b && o.rack === s));
    b.rack = null;
    b.gnaw = false;
    if (training.length && Math.random() < 0.65) {
      const s = training[Math.floor(Math.random() * training.length)];
      const path = this.route(sx, sy, (x, y) => Math.abs(x - s.tx) + Math.abs(y - s.ty) === 1);
      if (path) {
        b.rack = s;
        b.path = path;
        return;
      }
    }
    for (let i = 0; i < 20; i++) {
      const tx = Math.floor(Math.random() * COLS);
      const ty = 1 + Math.floor(Math.random() * (ROWS - 1));
      if (this.solid(tx, ty) || Math.abs(tx - sx) + Math.abs(ty - sy) > 6) continue;
      b.path = this.route(sx, sy, (x, y) => x === tx && y === ty) ?? [];
      return;
    }
  }

  private updateBugs(dt: number) {
    const p = this.player;
    if (this.cfg.bugs > 0) {
      this.nextBug -= dt;
      if (this.nextBug <= 0 && this.bugs.length < this.cfg.bugs) {
        for (let i = 0; i < 40; i++) {
          const tx = Math.floor(Math.random() * COLS);
          const ty = 1 + Math.floor(Math.random() * (ROWS - 1));
          const x = tx * TILE + 8;
          const y = ty * TILE + 10;
          if (this.solid(tx, ty) || Math.hypot(x - p.x, y - p.y) < 72) continue;
          this.bugs.push({ x, y, path: [], rack: null, gnaw: false, t: 0, flip: false });
          this.puff(x, y, 6, ["#1b1a26", "#8fd14f"], 25);
          this.sfx.push("bug");
          break;
        }
        this.nextBug = this.cfg.bugInterval * (0.8 + Math.random() * 0.4);
      }
    }
    for (const b of this.bugs) {
      b.t += dt;
      if (b.gnaw) {
        if (!b.rack || b.rack.state !== "train") this.planBug(b);
      } else if (!b.path.length) {
        if (b.rack && b.rack.state === "train") {
          b.gnaw = true;
          this.say(b.rack.tx * TILE + 8, b.rack.ty * TILE - 4, "LOSS=NAN", "#b6f07a");
          this.sfx.push("bug");
        } else this.planBug(b);
      } else {
        const gx = b.path[0][0] * TILE + 8;
        const gy = b.path[0][1] * TILE + 10;
        const d = Math.hypot(gx - b.x, gy - b.y);
        const step = 26 * dt;
        if (d <= step) {
          b.x = gx;
          b.y = gy;
          b.path.shift();
        } else {
          if (Math.abs(gx - b.x) > 0.5) b.flip = gx < b.x;
          b.x += ((gx - b.x) / d) * step;
          b.y += ((gy - b.y) / d) * step;
        }
      }
      if (p.safe <= 0 && Math.hypot(b.x - p.x, b.y - p.y) < 8) {
        p.stun = 0.6;
        p.safe = 2.6;
        this.shake = 0.2;
        this.sfx.push("hit");
        if (this.hand?.kind === "data" && this.hand.clean) {
          this.hand.clean = false;
          this.hand.wash = 0;
          this.say(p.x, p.y - 22, "ДАННЫЕ ГРЯЗНЫЕ", "#ff8a7a");
        } else this.say(p.x, p.y - 22, "БАГ!", "#ff8a7a");
      }
    }
  }

  private updateTickets(dt: number) {
    for (const t of this.tickets) t.left -= dt;
    const dead = this.tickets.filter((t) => t.left <= 0);
    if (dead.length) {
      this.tickets = this.tickets.filter((t) => t.left > 0);
      this.hp = Math.max(0, this.hp - dead.length);
      this.combo = 0;
      this.shake = 0.35;
      this.say(this.player.x, this.player.y - 24, "ДЕДЛАЙН!", "#ff8a7a");
      this.sfx.push("fail");
    }
    this.nextTicket -= dt;
    if (!this.tickets.length) this.nextTicket = Math.min(this.nextTicket, 1.2);
    if (this.nextTicket <= 0 && this.tickets.length < this.cfg.maxTickets) {
      const pool = ALL_TYPES.slice(0, this.cfg.types);
      let type = pool[Math.floor(Math.random() * pool.length)];
      const [a, b] = this.lastTypes.slice(-2);
      if (pool.length > 1 && a === b && type === a) type = pool.filter((t) => t !== a)[0];
      this.lastTypes.push(type);
      this.tickets.push({ id: this.ticketId++, type, left: this.cfg.patience, total: this.cfg.patience });
      this.nextTicket = this.cfg.interval;
      this.sfx.push("ticket");
    }
  }

  /** Куда разумно идти дальше: стрелка обучения и автопилот заставки. */
  advise(): Station | null {
    const p = this.player;
    const near = (list: Station[]) =>
      list.sort((a, b) => Math.hypot(a.tx * 16 + 8 - p.x, a.ty * 16 + 8 - p.y) - Math.hypot(b.tx * 16 + 8 - p.x, b.ty * 16 + 8 - p.y))[0] ?? null;
    const of = (k: StationKind) => this.stations.filter((s) => s.kind === k);
    const racks = of("gpu");
    const hand = this.hand;
    if (hand?.kind === "model") return this.tickets.some((t) => t.type === hand.type) ? near(of("prod")) : near(of("trash"));
    if (hand?.kind === "data") {
      if (!hand.clean) return near(of("clean"));
      return near(racks.filter((r) => r.state === "idle" || r.state === "ready")) ?? near(racks.filter((r) => r.state === "overfit" || r.state === "oom"));
    }
    const broken = near(racks.filter((r) => r.state === "oom" || r.state === "overfit"));
    if (broken) return broken;
    const byLeft = [...this.tickets].sort((a, b) => a.left - b.left);
    const ready = near(racks.filter((r) => r.state === "ready" && byLeft.some((t) => t.type === r.type)));
    if (ready) return ready;
    const supply = racks.filter((r) => r.state !== "idle").map((r) => r.type);
    if (racks.some((r) => r.state === "idle")) {
      for (const t of byLeft) {
        const i = supply.indexOf(t.type);
        if (i >= 0) supply.splice(i, 1);
        else return of("data").find((s) => s.type === t.type) ?? null;
      }
    }
    return null;
  }

  /** Строка-подсказка: что сделает кнопка действия прямо сейчас. */
  hint(): { text: string; active: boolean } {
    const on = (text: string) => ({ text, active: true });
    const off = (text: string) => ({ text, active: false });
    const hand = this.hand;
    const s = this.target;
    if (this.player.stun > 0) return off("ОЙ! БАГ КУСАЕТСЯ");
    if (this.bugInReach()) return on("РАЗДАВИТЬ БАГ");
    if (s) {
      switch (s.kind) {
        case "data":
          if (!hand) return on("ВЗЯТЬ: " + TYPE_NAME[s.type]);
          if (hand.kind === "data" && !hand.clean) return on(hand.type === s.type ? "ВЕРНУТЬ ДАННЫЕ" : "СМЕНИТЬ НА " + TYPE_NAME[s.type]);
          return off("РУКИ ЗАНЯТЫ");
        case "clean":
          if (hand?.kind === "data") return hand.clean ? off("УЖЕ ЧИСТО. НЕСИТЕ В GPU") : on("ДЕРЖАТЬ: ЧИСТИТЬ");
          return off("ТУТ ЧИСТЯТ ДАННЫЕ");
        case "gpu":
          if (s.state === "oom") return on("ДЕРЖАТЬ: ПОДНЯТЬ GPU");
          if (s.state === "overfit") return on("ДЕРЖАТЬ: СБРОСИТЬ GPU");
          if (s.gnawed) return off("РЯДОМ БАГ. РАЗДАВИТЕ ЕГО");
          if (s.state === "train") return off("ОБУЧЕНИЕ: " + Math.floor(s.progress * 100) + "%");
          if (hand?.kind === "data") return on(hand.clean ? "ОБУЧИТЬ МОДЕЛЬ" : "ОБУЧИТЬ НА МУСОРЕ?");
          if (s.state === "ready") return hand ? off("РУКИ ЗАНЯТЫ") : on("ЗАБРАТЬ МОДЕЛЬ");
          return off("GPU ЖДЁТ ДАННЫЕ");
        case "prod":
          if (hand?.kind !== "model") return off("ПРОД ЖДЁТ МОДЕЛЬ");
          return this.tickets.some((t) => t.type === hand.type) ? on("ВЫКАТИТЬ В ПРОД") : off("НЕТ ТИКЕТА НА: " + TYPE_NAME[hand.type]);
        case "trash":
          return hand ? on("ВЫБРОСИТЬ В /DEV/NULL") : off("/DEV/NULL");
        case "coffee":
          return s.cooldown > 0 ? off("ВАРИТСЯ: " + Math.ceil(s.cooldown) + " С") : on("ВЫПИТЬ КОФЕ");
      }
    }
    if (hand?.kind === "data") return off(hand.clean ? "НЕСИТЕ ДАННЫЕ В GPU" : "НЕСИТЕ ДАННЫЕ В ЧИСТКУ");
    if (hand?.kind === "model") return off("НЕСИТЕ МОДЕЛЬ К РАКЕТЕ");
    const racks = this.stations.filter((r) => r.kind === "gpu");
    if (racks.some((r) => r.state === "oom" || r.state === "overfit")) return off("GPU УПАЛА! ПОДНИМИТЕ ЕЁ");
    if (racks.some((r) => r.gnawed)) return off("БАГ СИДИТ У GPU!");
    if (racks.some((r) => r.state === "ready")) return off("МОДЕЛЬ ГОТОВА. ЗАБЕРИТЕ");
    return off("БЕРИТЕ ДАННЫЕ ПО ТИКЕТУ");
  }
}
