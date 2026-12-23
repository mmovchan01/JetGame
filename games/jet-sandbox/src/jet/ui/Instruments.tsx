import { useEffect, useRef } from "react";
import { FUELS } from "../sim/data";
import type { Snapshot, World } from "../world";

const num = (v: number, d = 0) => v.toFixed(d).replace(".", ",");

function Scope({ world, unit, label }: { world: React.RefObject<World | null>; unit: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const peak = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    let range = 10;
    let frame = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      const w = world.current;
      if (!c || !w || c.clientWidth === 0 || frame++ % 2) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.round(c.clientWidth * dpr);
      const H = Math.round(c.clientHeight * dpr);
      if (c.width !== W || c.height !== H) {
        c.width = W;
        c.height = H;
      }
      const g = c.getContext("2d")!;
      const data = w.trace;
      let max = 0;
      let min = 0;
      for (const v of data) {
        max = Math.max(max, v);
        min = Math.min(min, v);
      }
      const want = Math.max(2, Math.max(max, -min) * 1.15);
      range = want > range ? want : range + (want - range) * 0.04;
      const positive = w.mode === "turbo";
      const y = (v: number) => (positive ? H - 4 - (v / range) * (H - 8) : H / 2 - (v / range) * (H / 2 - 4));
      g.clearRect(0, 0, W, H);
      g.strokeStyle = "rgba(120,200,170,0.13)";
      g.lineWidth = 1;
      for (let i = 1; i < 8; i++) {
        g.beginPath();
        g.moveTo((i * W) / 8, 0);
        g.lineTo((i * W) / 8, H);
        g.stroke();
      }
      for (let i = 1; i < 4; i++) {
        g.beginPath();
        g.moveTo(0, (i * H) / 4);
        g.lineTo(W, (i * H) / 4);
        g.stroke();
      }
      g.strokeStyle = "rgba(160,220,200,0.35)";
      g.beginPath();
      g.moveTo(0, y(0));
      g.lineTo(W, y(0));
      g.stroke();
      g.strokeStyle = "#5dffb0";
      g.lineWidth = 1.6 * dpr;
      g.shadowColor = "#2bd98a";
      g.shadowBlur = 6 * dpr;
      g.beginPath();
      const n = data.length;
      for (let i = 0; i < n; i++) {
        const v = data[(w.traceHead + i) % n];
        const x = (i / (n - 1)) * W;
        if (i === 0) g.moveTo(x, y(v));
        else g.lineTo(x, y(v));
      }
      g.stroke();
      g.shadowBlur = 0;
      if (peak.current) peak.current.textContent = (positive ? "" : "±") + range.toFixed(0) + " " + unit;
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [world, unit]);
  return (
    <figure className="scope">
      <figcaption>
        <span>{label}</span>
        <span ref={peak} />
      </figcaption>
      <canvas ref={ref} role="img" aria-label={label} />
    </figure>
  );
}

function Tile({ label, value, unit, tone }: { label: string; value: string; unit: string; tone?: "hot" | "warn" }) {
  return (
    <div className="tile" data-tone={tone}>
      <span>{label}</span>
      <b>{value}</b>
      <i>{unit}</i>
    </div>
  );
}

/** Где сейчас смесь относительно пределов воспламенения. */
function Mixture({ x, fuel }: { x: number; fuel: keyof typeof FUELS }) {
  const f = FUELS[fuel];
  const max = Math.min(0.6, f.ufl * 1.45);
  const pos = (v: number) => Math.min(100, (v / max) * 100) + "%";
  const state = x < f.lfl ? "бедная" : x > f.ufl ? "богатая" : "горит";
  return (
    <div className="mix" data-state={x < f.lfl ? "lean" : x > f.ufl ? "rich" : "ok"}>
      <div className="mix-head">
        <span>Смесь: {state}</span>
        <b>{num(x * 100, 1)}%</b>
      </div>
      <div className="mix-bar" role="meter" aria-valuemin={0} aria-valuemax={Math.round(max * 100)} aria-valuenow={Math.round(x * 100)} aria-label="Доля паров топлива">
        <span className="mix-zone" style={{ left: pos(f.lfl), width: `calc(${pos(f.ufl)} - ${pos(f.lfl)})` }} />
        <span className="mix-stoich" style={{ left: pos(f.stoich) }} />
        <span className="mix-now" style={{ left: pos(x) }} />
      </div>
      <div className="mix-foot">
        <span>
          пределы {num(f.lfl * 100, 1)}–{num(f.ufl * 100, 0)}%
        </span>
        <span>идеал {num(f.stoich * 100, 1)}%</span>
      </div>
    </div>
  );
}

const PHASES = [
  ["burn", "Вспышка"],
  ["exhaust", "Выхлоп"],
  ["intake", "Вдох"],
  ["mix", "Смешение"],
] as const;

export function Instruments({ s, world }: { s: Snapshot; world: React.RefObject<World | null> }) {
  if (s.mode === "jar") {
    const j = s.jar;
    return (
      <>
        <Scope world={world} unit="кПа" label="Давление в банке" />
        {j.flare ? (
          <p className="phase-flare">Ровный факел, пульсаций нет</p>
        ) : (
          <ol className="phases" aria-label="Фаза цикла">
            {PHASES.map(([id, name]) => (
              <li key={id} data-on={j.running && j.phase === id}>
                {name}
              </li>
            ))}
          </ol>
        )}
        <div className="tiles">
          <Tile label="Частота" value={num(j.freq)} unit="Гц" />
          <Tile label="Тяга" value={num(j.thrust, 1)} unit="гс" />
          <Tile label="Пик давления" value={num(j.peak)} unit="кПа" />
          <Tile label="Стекло снаружи" value={num(j.wall)} unit="°C" tone={j.wall > 70 ? "hot" : j.wall > 45 ? "warn" : undefined} />
          <Tile label="Топливо" value={num(j.ml, 1)} unit="мл" />
          <Tile label="Время работы" value={num(j.time, 1)} unit="с" />
        </div>
        <Mixture x={j.mixture} fuel={s.cfg.fuel} />
        {s.rig === "cart" && (
          <div className="tiles">
            <Tile label="Путь тележки" value={num(s.cart.pos, 2)} unit="м" />
            <Tile label="Скорость" value={num(Math.abs(s.cart.speed), 2)} unit="м/с" />
          </div>
        )}
      </>
    );
  }
  if (s.mode === "pipe") {
    const p = s.pipe;
    return (
      <>
        <Scope world={world} unit="кПа" label="Давление в камере" />
        <div className="tiles">
          <Tile label="Частота" value={num(p.freq)} unit="Гц" />
          <Tile label="Тяга" value={num(p.thrust, 1)} unit="Н" />
          <Tile label="Тепловая мощность" value={num(p.power)} unit="кВт" />
          <Tile label="Камера" value={num(p.metal)} unit="°C" tone={p.metal > 600 ? "hot" : p.metal > 300 ? "warn" : undefined} />
          <Tile label="Пропан" value={num(p.fuel, 1)} unit="г/с" />
          <Tile label="Время работы" value={num(p.time, 1)} unit="с" />
        </div>
      </>
    );
  }
  const t = s.turbo;
  return (
    <>
      <div className="rpm">
        <span>Обороты ротора</span>
        <b>{Math.round(t.rpm).toLocaleString("ru-RU")}</b>
        <i>об/мин</i>
        <div className="rpm-bar">
          <span style={{ width: Math.min(100, (t.rpm / 135000) * 100) + "%" }} />
        </div>
      </div>
      <Scope world={world} unit="Н" label="Тяга" />
      <div className="tiles">
        <Tile label="Тяга" value={num(t.thrust, 1)} unit="Н" />
        <Tile label="Газы за турбиной" value={num(t.egt)} unit="°C" tone={t.egt > 790 ? "hot" : t.egt > 720 ? "warn" : undefined} />
        <Tile label="Сжатие" value={num(t.pressure, 2)} unit="раз" />
        <Tile label="Расход топлива" value={num(t.fuel)} unit="мл/мин" />
        <Tile label="Бак" value={num(t.tank)} unit="мл" />
        <Tile label="Износ" value={num(Math.min(100, t.damage * 100))} unit="%" tone={t.damage > 0.5 ? "hot" : t.damage > 0.1 ? "warn" : undefined} />
      </div>
    </>
  );
}
