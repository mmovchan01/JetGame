import { TILE, type Game, type Input } from "./engine";

/** Автопилот: играет на заставке и помогает проверять баланс уровней. */
export function botInput(g: Game): Input {
  const p = g.player;
  const stop: Input = { x: 0, y: 0, action: false };
  if (p.stun > 0) return stop;
  const tx = Math.floor(p.x / TILE);
  const ty = Math.floor(p.y / TILE);
  const pulse = Math.floor(g.time * 8) % 2 === 0;

  const close = g.bugs.find((b) => Math.hypot(b.x - p.x, b.y - p.y) < 16);
  if (close) return { x: 0, y: 0, action: pulse };

  const walk = (goal: (x: number, y: number) => boolean): Input | null => {
    const path = g.route(tx, ty, goal);
    if (!path) return stop;
    if (!path.length) return null;
    const gx = path[0][0] * TILE + 8;
    const gy = path[0][1] * TILE + 9;
    const dx = gx - p.x;
    const dy = gy - p.y;
    // Сначала выравниваемся поперёк движения, чтобы не цеплять углы.
    if (path[0][0] !== tx) return Math.abs(dy) > 3 ? { x: 0, y: Math.sign(dy), action: false } : { x: Math.sign(dx), y: 0, action: false };
    return Math.abs(dx) > 2.5 ? { x: Math.sign(dx), y: 0, action: false } : { x: 0, y: Math.sign(dy), action: false };
  };

  const gnawer = g.bugs.find((b) => b.gnaw);
  if (gnawer && !g.hand) {
    const bx = Math.floor(gnawer.x / TILE);
    const by = Math.floor(gnawer.y / TILE);
    return walk((x, y) => x === bx && y === by) ?? stop;
  }

  const s = g.advise();
  if (!s) return stop;
  const m = walk((x, y) => Math.abs(x - s.tx) + Math.abs(y - s.ty) === 1);
  if (m) return m;
  if (g.target !== s) return { x: s.tx - tx, y: s.ty - ty, action: false };
  const holding =
    (s.kind === "clean" && g.hand?.kind === "data" && !g.hand.clean) || s.state === "oom" || s.state === "overfit";
  return { x: 0, y: 0, action: holding || pulse };
}
