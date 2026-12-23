import { MAX_HP, type Game, type Ticket } from "../game/engine";
import { TYPE_NAME } from "../game/levels";
import { C, icons, TYPE_COLOR } from "../game/sprites";

export interface HudData {
  level: number;
  score: number;
  hp: number;
  mult: number;
  done: number;
  quota: number;
  tickets: Ticket[];
  hint: { text: string; active: boolean };
}

export function snapshot(g: Game): HudData {
  return {
    level: g.cfg.n,
    score: g.score,
    hp: g.hp,
    mult: g.mult,
    done: g.done,
    quota: g.cfg.quota,
    tickets: g.tickets.map((t) => ({ ...t })),
    hint: g.hint(),
  };
}

export const pad = (n: number) => String(n).padStart(6, "0");

export function Hud({ d }: { d: HudData }) {
  return (
    <div className="hud">
      <div className="hud-top">
        <span>УР.{d.level}</span>
        <span className="score">
          {pad(d.score)}
          <b data-on={d.mult > 1}>x{d.mult}</b>
        </span>
        <span className="hearts" role="img" aria-label={`Жизни: ${d.hp} из ${MAX_HP}`}>
          {Array.from({ length: MAX_HP }, (_, i) => (
            <img key={i} src={icons.heart(i < d.hp)} alt="" />
          ))}
        </span>
      </div>
      <div className="hud-row">
        <ul className="tickets">
          {d.tickets.map((t) => {
            const k = Math.max(0, t.left / t.total);
            return (
              <li key={t.id} className="ticket" data-hot={k < 0.3} aria-label={`${TYPE_NAME[t.type]}, ${Math.ceil(t.left)} с`}>
                <span className="t-icon" style={{ background: TYPE_COLOR[t.type] }}>
                  <img src={icons.type(t.type, C.ink)} alt="" />
                </span>
                <span className="t-sec">{Math.max(0, Math.ceil(t.left))}</span>
                <span className="t-bar">
                  <i style={{ transform: `scaleX(${k})` }} />
                </span>
              </li>
            );
          })}
        </ul>
        <div className="quota">
          <span>ПРОД</span>
          <b>
            {d.done}/{d.quota}
          </b>
        </div>
      </div>
    </div>
  );
}
