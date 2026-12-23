import { useEffect, useRef, type ReactNode } from "react";
import { levelCfg } from "../game/levels";
import { icons } from "../game/sprites";
import { pad } from "./Hud";

export interface Result {
  level: number;
  rank: string;
  score: number;
  bonus: number;
  bestCombo: number;
  squashed: number;
  done: number;
  record: boolean;
}

function Btn({ children, onClick, primary }: { children: ReactNode; onClick: () => void; primary?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (primary) ref.current?.focus({ preventScroll: true });
  }, [primary]);
  return (
    <button ref={ref} type="button" className="btn" data-primary={primary || undefined} onClick={onClick}>
      {children}
    </button>
  );
}

const plural = (n: number, one: string, few: string, many: string) => {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return one;
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
  return many;
};

export function Title({ best, unlocked, onStart }: { best: number; unlocked: number; onStart: (level: number) => void }) {
  return (
    <div className="overlay title">
      <h1>
        <span>СИМУЛЯТОР ML</span>
        <strong>ИНЖЕНЕРА</strong>
      </h1>
      <div className="title-foot">
        <div className="btns">
          <Btn primary onClick={() => onStart(1)}>
            {unlocked > 1 ? "СНАЧАЛА" : "НАЧАТЬ ИГРУ"}
          </Btn>
          {unlocked > 1 && <Btn onClick={() => onStart(unlocked)}>УРОВЕНЬ {unlocked}</Btn>}
        </div>
        <p>РЕКОРД {pad(best)}</p>
      </div>
    </div>
  );
}

function newsIcon(level: number) {
  if (level === 2) return <img className="h22" src={icons.coffee()} alt="" />;
  if (level === 3 || level === 6) return <img className="bug" src={icons.bug()} alt="" />;
  if (level === 4) return <img className="item" src={icons.data("audio", true)} alt="" />;
  if (level === 5) return <img className="h28" src={icons.gpu(true)} alt="" />;
  return <img className="rocket" src={icons.rocket()} alt="" />;
}

export function Intro({ level, onStart }: { level: number; onStart: () => void }) {
  const cfg = levelCfg(level);
  const steps: [string, string, string][] = [
    [icons.cabinet(), "ДАННЫЕ", "h24"],
    [icons.washer(), "ЧИСТКА", "h21"],
    [icons.gpu(), "GPU", "h28"],
    [icons.rocket(), "ПРОД", "rocket"],
  ];
  return (
    <div className="overlay panel">
      <p className="dim">УРОВЕНЬ {level}</p>
      <h2>{cfg.rank}</h2>
      {level === 1 ? (
        <>
          <ol className="steps">
            {steps.map(([src, name, cls]) => (
              <li key={name}>
                <img className={cls} src={src} alt="" />
                <span>{name}</span>
              </li>
            ))}
          </ol>
          <p className="body">Берите данные, чистите, обучайте и катите в прод до дедлайна.</p>
        </>
      ) : (
        <>
          <div className="news">{newsIcon(level)}</div>
          <p className="body">{cfg.news}</p>
        </>
      )}
      <p className="gold">
        ЦЕЛЬ: {cfg.quota} {plural(cfg.quota, "ДЕПЛОЙ", "ДЕПЛОЯ", "ДЕПЛОЕВ")}
      </p>
      <div className="btns">
        <Btn primary onClick={onStart}>
          ЗА РАБОТУ
        </Btn>
      </div>
    </div>
  );
}

export function Pause({ onResume, onQuit }: { onResume: () => void; onQuit: () => void }) {
  return (
    <div className="overlay panel">
      <h2>ПАУЗА</h2>
      <ul className="legend">
        <li>
          <img className="item" src={icons.data("cat", false)} alt="" /> грязные данные
        </li>
        <li>
          <img className="item" src={icons.data("cat", true)} alt="" /> чистые данные
        </li>
        <li>
          <img className="item" src={icons.model("cat")} alt="" /> готовая модель
        </li>
        <li>
          <img className="item" src={icons.model("cat", false)} alt="" /> обучена на мусоре
        </li>
      </ul>
      <div className="btns col">
        <Btn primary onClick={onResume}>
          ПРОДОЛЖИТЬ
        </Btn>
        <Btn onClick={onQuit}>В МЕНЮ</Btn>
      </div>
    </div>
  );
}

function Stats({ rows }: { rows: [string, string | number][] }) {
  return (
    <dl className="stats">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Won({ r, onNext }: { r: Result; onNext: () => void }) {
  return (
    <div className="overlay panel">
      <p className="gold">ПОВЫШЕНИЕ!</p>
      <h2>{levelCfg(r.level + 1).rank}</h2>
      <Stats
        rows={[
          ["ДЕПЛОЕВ", r.done],
          ["ЛУЧШАЯ СЕРИЯ", r.bestCombo],
          ["БАГОВ РАЗДАВЛЕНО", r.squashed],
          ["ПРЕМИЯ", "+" + r.bonus],
          ["СЧЁТ", pad(r.score)],
        ]}
      />
      <div className="btns">
        <Btn primary onClick={onNext}>
          ДАЛЬШЕ
        </Btn>
      </div>
    </div>
  );
}

export function Over({ r, onRetry, onRestart }: { r: Result; onRetry: () => void; onRestart: () => void }) {
  return (
    <div className="overlay panel">
      <h2 className="red">УВОЛЕНЫ</h2>
      <p className="body">Три сорванных дедлайна. Вас заменили вашей же моделью.</p>
      <Stats
        rows={[
          ["ДОЛЖНОСТЬ", r.rank],
          ["СЧЁТ", pad(r.score)],
        ]}
      />
      {r.record && <p className="gold">НОВЫЙ РЕКОРД!</p>}
      <div className="btns col">
        <Btn primary onClick={onRetry}>
          {r.level > 1 ? "СНОВА УРОВЕНЬ " + r.level : "ЕЩЁ РАЗ"}
        </Btn>
        {r.level > 1 && <Btn onClick={onRestart}>СНАЧАЛА</Btn>}
      </div>
    </div>
  );
}
