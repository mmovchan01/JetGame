import { clsx } from "clsx";
import { useEffect, useRef } from "react";
import { SCOPE_N, SWEEP_HOLES, type Game, type SweepPoint, type UiState } from "../game/Game";
import { CONTAINERS } from "../sim/configs";
import { Btn } from "./controls";

const num = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d).replace(/^-(0(?:\.0+)?)$/, "$1").replace(".", ",").replace("-", "−") : "—");

function fit(c: HTMLCanvasElement) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const g = c.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

const nice = (x: number) => {
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  const m = x / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
};

/** Осциллограф: давление и тяга за последние 0,27 с модельного времени. */
function Scope({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scale = useRef({ p: 5, f: 50 });
  useEffect(() => {
    let id = 0;
    let skip = 0;
    const draw = () => {
      id = requestAnimationFrame(draw);
      if (skip++ % 2 || !ref.current || !ref.current.clientWidth) return;
      const { g, w, h } = fit(ref.current);
      const { scopeP: P, scopeF: F, scopeI: I } = game;
      let mp = 0.4;
      let mf = 10;
      for (let i = 0; i < SCOPE_N; i++) {
        mp = Math.max(mp, Math.abs(P[i]));
        mf = Math.max(mf, F[i]);
      }
      const s = scale.current;
      s.p = Math.max(mp * 1.1, s.p * 0.985);
      s.f = Math.max(mf * 1.1, s.f * 0.985);
      const sp = nice(s.p);
      const sf = nice(s.f);
      g.strokeStyle = "rgba(199,204,191,.13)";
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 1; i < 8; i++) {
        g.moveTo((w * i) / 8, 0);
        g.lineTo((w * i) / 8, h);
      }
      const mid = h * 0.52;
      for (const y of [h * 0.25, mid, h * 0.78]) {
        g.moveTo(0, y);
        g.lineTo(w, y);
      }
      g.stroke();
      const trace = (a: Float32Array, max: number, y0: number, amp: number, col: string) => {
        g.strokeStyle = col;
        g.lineWidth = 1.5;
        g.beginPath();
        for (let x = 0; x <= w; x++) {
          const i0 = Math.floor((x / w) * (SCOPE_N - 1));
          const i1 = Math.min(SCOPE_N, Math.floor(((x + 1) / w) * (SCOPE_N - 1)) + 1);
          let lo = Infinity;
          let hi = -Infinity;
          for (let i = i0; i < i1; i++) {
            const v = a[(I + i) % SCOPE_N];
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
          const v = Math.abs(hi) > Math.abs(lo) ? hi : lo;
          g.lineTo(x, y0 - (v / max) * amp);
        }
        g.stroke();
      };
      trace(F, sf, h - 5, h * 0.4, "#8fd6b0");
      trace(P, sp, mid, h * 0.44, "#ffb347");
      g.font = "600 13px 'Sofia Sans Semi Condensed', Arial, sans-serif";
      g.fillStyle = "#ffb347";
      g.fillText(`Давление ±${num(sp, sp < 1 ? 1 : 0)} кПа`, 8, 16);
      g.fillStyle = "#8fd6b0";
      g.textAlign = "right";
      g.fillText(`Тяга ${num(sf, 0)} г`, w - 8, 16);
      g.textAlign = "left";
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, [game]);
  return <canvas ref={ref} className="block h-36 w-full rounded bg-screen" role="img" aria-label="Осциллограмма давления и тяги" />;
}

/** Медленный тренд температуры стенки и средней тяги. */
function Trend({ game, tick }: { game: Game; tick: unknown }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current || !ref.current.clientWidth) return;
    const { g, w, h } = fit(ref.current);
    const d = game.trend;
    const mT = nice(Math.max(100, ...d.map((x) => x.T)));
    const mF = nice(Math.max(10, ...d.map((x) => x.F)));
    const line = (k: "T" | "F", m: number, col: string) => {
      g.strokeStyle = col;
      g.lineWidth = 1.5;
      g.beginPath();
      d.forEach((x, i) => g.lineTo(w - ((d.length - 1 - i) / 159) * w, h - 4 - (Math.max(0, x[k]) / m) * (h - 26)));
      g.stroke();
    };
    line("F", mF, "#8fd6b0");
    line("T", mT, "#ff8a5c");
    g.font = "600 13px 'Sofia Sans Semi Condensed', Arial, sans-serif";
    g.fillStyle = "#ff8a5c";
    g.fillText(`Стенка до ${mT} °C`, 8, 16);
    g.fillStyle = "#8fd6b0";
    g.textAlign = "right";
    g.fillText(`Тяга до ${mF} г, 40 с`, w - 8, 16);
    g.textAlign = "left";
  }, [game, tick]);
  return <canvas ref={ref} className="block h-20 w-full rounded bg-screen" role="img" aria-label="Тренд температуры стенки и тяги" />;
}

function PhiScale({ s }: { s: UiState }) {
  const t = s.tele;
  const at = (x: number) => Math.min(100, Math.max(0, (Math.log(Math.max(x, 0.1) / 0.1) / Math.log(120)) * 100));
  const ok = t.phi >= t.phiLo && t.phi <= t.phiHi;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[15px]">Топливо / воздух, φ</span>
        <span className={clsx("text-[17px] font-semibold", !ok && t.phi > 0.01 && "text-fire")}>{t.phi > 20 ? "> 20" : num(t.phi, 2)}</span>
      </div>
      <div className="relative mt-1.5 h-3 rounded-sm bg-enamel-lo">
        <div className="absolute inset-y-0 bg-[#6f8f78]" style={{ left: `${at(t.phiLo)}%`, right: `${100 - at(t.phiHi)}%` }} />
        <div className="absolute -inset-y-1 w-[3px] -translate-x-1/2 bg-ink" style={{ left: `${at(t.phi)}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[14px] text-ink-2">
        <span>бедная</span>
        <span>горит</span>
        <span>богатая</span>
      </div>
    </div>
  );
}

function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-seam/50 py-1 last:border-0">
      <dt className="text-[15px] text-ink-2">{k}</dt>
      <dd className={clsx("whitespace-nowrap text-[16px] font-semibold", warn && "text-fire")}>{v}</dd>
    </div>
  );
}

const SERIES = ["#8fd6b0", "#ffb347", "#e58a78"];

function SweepChart(p: { series: UiState["sweep"]["series"]; pick: (x: SweepPoint) => number; title: string; unit: string; hole: number }) {
  const W = 288;
  const H = 118;
  const x0 = SWEEP_HOLES[0];
  const x1 = SWEEP_HOLES[SWEEP_HOLES.length - 1];
  const all = p.series.flatMap((s) => s.points);
  const max = nice(Math.max(10, ...all.map(p.pick)));
  const X = (h: number) => 28 + ((h - x0) / (x1 - x0)) * (W - 38);
  const Y = (v: number) => H - 20 - (v / max) * (H - 42);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full rounded bg-screen" role="img" aria-label={p.title}>
      <text x="8" y="14" fill="#d6dacf" fontSize="13" fontWeight="600">
        {p.title}
      </text>
      {[0, max / 2, max].map((v) => (
        <g key={v}>
          <line x1="28" x2={W - 10} y1={Y(v)} y2={Y(v)} stroke="#c7ccbf" strokeOpacity=".16" />
          <text x="24" y={Y(v) + 4} fill="#b3b9aa" fontSize="11" textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      {[5, 10, 15, 20, 25].map((v) => (
        <text key={v} x={X(v)} y={H - 6} fill="#b3b9aa" fontSize="11" textAnchor="middle">
          {v}
        </text>
      ))}
      {p.hole >= x0 && p.hole <= x1 && <line x1={X(p.hole)} x2={X(p.hole)} y1="20" y2={H - 20} stroke="#d6dacf" strokeOpacity=".45" strokeDasharray="3 3" />}
      {p.series.map((s) => (
        <g key={s.size}>
          <polyline fill="none" stroke={SERIES[s.size]} strokeWidth="1.8" points={s.points.map((q) => `${X(q.hole)},${Y(p.pick(q))}`).join(" ")} />
          {s.points.map((q) =>
            q.state === "burst" ? (
              <path key={q.hole} d={`M${X(q.hole) - 4} ${Y(0) - 4}l8 8m0-8l-8 8`} stroke={SERIES[s.size]} strokeWidth="2" />
            ) : (
              <circle key={q.hole} cx={X(q.hole)} cy={Y(p.pick(q))} r="2.4" fill={q.state === "pulse" ? SERIES[s.size] : "#10150f"} stroke={SERIES[s.size]} />
            ),
          )}
        </g>
      ))}
    </svg>
  );
}

export function TelemetryPanel({ game, s }: { game: Game; s: UiState }) {
  const t = s.tele;
  const load = Math.round(t.load * 100);
  const sw = s.sweep;
  return (
    <div className="space-y-5 p-4">
      <section className="grid grid-cols-2 gap-3">
        <div>
          <div className="text-[15px] text-ink-2">Тяга, средняя</div>
          <div className="text-[34px] font-semibold leading-none">
            {num(t.thrustG, t.thrustG < 100 ? 1 : 0)}
            <span className="ml-1 text-[17px]">г</span>
          </div>
          <div className="mt-1 text-[15px]">{num(t.thrustG * 9.81e-3, 2)} Н</div>
        </div>
        <div>
          <div className="text-[15px] text-ink-2">Частота пульсаций</div>
          <div className="text-[34px] font-semibold leading-none">
            {t.pulsing ? num(t.freq) : "—"}
            <span className="ml-1 text-[17px]">Гц</span>
          </div>
          <div className="mt-1 text-[15px]">{t.pulsing ? `разброс ${num(t.jitter * 100)} %` : "импульсов нет"}</div>
        </div>
      </section>

      <Scope game={game} />
      <PhiScale s={s} />

      <div>
        <div className="flex items-baseline justify-between">
          <span className="text-[15px]">Нагрузка на банку</span>
          <span className={clsx("text-[17px] font-semibold", load > 60 && "text-fire")}>{load} %</span>
        </div>
        <div className="mt-1.5 h-3 overflow-hidden rounded-sm bg-enamel-lo">
          <div className={clsx("h-full origin-left transition-transform duration-150", load > 60 ? "bg-fire" : "bg-pit")} style={{ transform: `scaleX(${t.load})` }} />
        </div>
      </div>

      <dl>
        <Row k="Пик давления" v={`${num(t.pPeak)} кПа`} />
        <Row k="Разрежение на впуске" v={`${num(t.pMin, 2)} кПа`} />
        <Row k="Пик тяги за импульс" v={`${num(t.thrustPeakG, 0)} г`} />
        <Row k="Газ в камере" v={`${num(t.T, 0)} °C`} />
        <Row k="Крышка, TC1" v={`${num(t.Tw[2], 0)} °C`} warn={t.Tw[2] > 400} />
        <Row k="Стенка, TC2" v={`${num(t.Tw[1], 0)} °C`} warn={t.Tw[1] > 400} />
        <Row k="Низ, TC3" v={`${num(t.Tw[0], 0)} °C`} warn={t.Tw[0] > 400} />
        <Row k="Резонанс Гельмгольца" v={`${num(t.fH, 0)} Гц`} />
        <Row k="Тепловая мощность" v={`${num(t.heatKw, 2)} кВт`} />
        <Row k="Осталось жидкости" v={`${num(t.fuelLeft, 2)} мл`} />
        <Row k="Кадров в секунду" v={t.fps ? num(t.fps, 0) : "—"} />
      </dl>
      <Trend game={game} tick={t} />

      <section>
        <h2 className="text-[19px] font-semibold">Карта режимов</h2>
        <p className="mb-2 mt-1 text-[14px] leading-snug text-ink-2">
          Та же модель без графики прогоняет 11 отверстий на трёх объёмах с вашими топливом и патрубком.
        </p>
        <Btn onClick={() => void game.runSweep()} disabled={sw.running} className="w-full">
          {sw.running ? `Считаю, ${Math.round(sw.progress * 100)} %` : sw.series.length ? "Пересчитать" : "Построить карту"}
        </Btn>
        {sw.series.length > 0 && (
          <div className="mt-3 space-y-2">
            <SweepChart series={sw.series} pick={(q) => q.freq} title="Частота, Гц" unit="Гц" hole={s.cfg.holeMm} />
            <SweepChart series={sw.series} pick={(q) => q.thrust} title="Средняя тяга, г" unit="г" hole={s.cfg.holeMm} />
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[14px]">
              {sw.series.map((x) => (
                <span key={x.size} className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-sm ring-1 ring-ink/40" style={{ background: SERIES[x.size] }} />
                  {CONTAINERS[s.cfg.container].sizes[x.size].label}
                </span>
              ))}
            </div>
            <p className="text-[14px] leading-snug text-ink-2">
              По горизонтали диаметр в мм. Пустая точка: импульсов нет, крестик: банку разорвало. {sw.key}.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
