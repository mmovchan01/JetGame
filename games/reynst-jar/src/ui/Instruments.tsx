import { useEffect, useRef } from "react";
import type { Bench } from "../sim/bench";
import { SCOPE } from "../sim/engine";
import { FUELS } from "../sim/specs";
import { cn } from "../utils/cn";
import { Section, Slider } from "./controls";
import { num, useBench, useRegimeMap, useTick } from "./hooks";

const WINDOW = 330; // отсчётов: ~30 мс

function Scope({ bench }: { bench: Bench }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const g = c.getContext("2d")!;
    let raf = 0;
    let range = 500;
    let skip = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (++skip % 2) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) {
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = "#0f1a14";
      g.fillRect(0, 0, w, h);
      g.strokeStyle = "#24382c";
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 1; i < 6; i++) {
        const x = Math.round((w * i) / 6) + 0.5;
        g.moveTo(x, 0);
        g.lineTo(x, h);
      }
      for (let i = 1; i < 4; i++) {
        const y = Math.round((h * i) / 4) + 0.5;
        g.moveTo(0, y);
        g.lineTo(w, y);
      }
      g.stroke();
      const e = bench.engine;
      const at = (i: number) => e.scopeP[(e.scopeHead + i + SCOPE) % SCOPE];
      // синхронизация по переднему фронту
      let start = SCOPE - WINDOW - 1;
      for (let i = start; i > start - 300 && i > 1; i--)
        if (at(i - 1) < 0 && at(i) >= 0) {
          start = i;
          break;
        }
      let pk = 60;
      for (let i = 0; i < WINDOW; i++) pk = Math.max(pk, Math.abs(at(start + i)));
      range += (pk * 1.15 - range) * (pk * 1.15 > range ? 0.5 : 0.05);
      g.strokeStyle = "#b9f58c";
      g.lineWidth = 1.6;
      g.lineJoin = "round";
      g.beginPath();
      for (let i = 0; i < WINDOW; i++) {
        const x = (i / (WINDOW - 1)) * w;
        const y = h / 2 - (at(start + i) / range) * (h / 2 - 3);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
      g.fillStyle = "rgb(15 26 20 / 0.82)";
      g.fillRect(0, 0, 74, 18);
      g.fillStyle = "#9fd07c";
      g.font = "13px 'PT Sans Narrow', sans-serif";
      g.textAlign = "left";
      g.fillText(range > 9500 ? `±${num(range / 1e5, 2)} бар` : `±${num(range / 1000, 2)} кПа`, 6, 14);
      g.textAlign = "right";
      g.fillText("30 мс", w - 6, h - 6);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [bench]);
  return <canvas ref={ref} className="h-[104px] w-full rounded border border-ink/60" role="img" aria-label="Осциллограмма давления в камере" />;
}

/** шкала φ: логарифмическая, 0,2…8; полоса — пределы воспламенения */
function PhiGauge({ bench }: { bench: Bench }) {
  const e = bench.engine;
  const f = FUELS[bench.cfg.fuel];
  const phi = e.flame > 0.2 ? e.phiRun : e.phiStatic;
  const x = (v: number) => Math.max(0, Math.min(100, (Math.log(v / 0.2) / Math.log(8 / 0.2)) * 100));
  const lo = f.phiLean, hi = e.flame > 0.2 ? f.phiRunRich : f.phiRich;
  const dead = e.flame < 0.2 && e.airFraction < 0.42 && e.mP > e.mF;
  const state = dead ? "нет кислорода" : phi < 0.02 ? "паров нет" : phi < lo ? "бедная" : phi > hi ? "богатая" : phi < 0.9 ? "горючая, бедновата" : phi > 1.4 ? "горючая, богатая" : "около стехиометрии";
  const good = !dead && phi >= lo && phi <= hi;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[22px] font-bold leading-none">φ {phi > 8 ? "> 8" : num(phi, 2)}</span>
        <span className={cn("font-bold", good ? "text-ok" : "text-signal")}>{state}</span>
      </div>
      <div className="relative mt-2 h-3 rounded-sm bg-[#5e6b63]" aria-hidden="true">
        <div className="absolute inset-y-0 bg-[#7fae7d]" style={{ left: `${x(lo)}%`, right: `${100 - x(hi)}%` }} />
        <div className="absolute inset-y-0 w-px bg-ink" style={{ left: `${x(1)}%` }} />
        <div className="absolute -top-1 h-5 w-[5px] -translate-x-1/2 rounded-sm border border-enamel-hi bg-signal transition-[left] duration-100" style={{ left: `${x(Math.max(0.2, phi))}%` }} />
      </div>
      <div className="relative h-4 text-[13px] text-ink-2" aria-hidden="true">
        {[0.2, 0.5, 1, 2, 4].map((v) => (
          <span key={v} className="absolute -translate-x-1/2 first:translate-x-0" style={{ left: `${x(v)}%` }}>
            {num(v, v < 1 ? 1 : 0)}
          </span>
        ))}
      </div>
    </div>
  );
}

function RegimeMap({ bench }: { bench: Bench }) {
  const c = bench.cfg;
  const { pts, busy, gasQ } = useRegimeMap(c, bench.dose, bench.gas);
  const W = 256, H = 122, x0 = 30, x1 = W - 6;
  const X = (h: number) => x0 + ((h - 5) / 24) * (x1 - x0);
  const fm = Math.max(100, ...pts.map((p) => p.f)) * 1.1;
  const gm = Math.max(1, ...pts.map((p) => p.g)) * 1.1;
  const yf = (v: number) => 54 - (v / fm) * 46;
  const yg = (v: number) => 104 - (v / gm) * 38;
  const runs = pts.filter((p) => p.ok);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Зависимость частоты и тяги от диаметра отверстия">
        <g className="fill-ink-2" fontSize="11">
          <text x={x0 - 4} y={14} textAnchor="end">{num(fm / 1.1)}</text>
          <text x={x0 - 4} y={57} textAnchor="end">0 Гц</text>
          <text x={x0 - 4} y={73} textAnchor="end">{num(gm / 1.1, gm < 10 ? 1 : 0)}</text>
          <text x={x0 - 4} y={107} textAnchor="end">0 г</text>
          {[6, 12, 18, 24].map((h) => (
            <text key={h} x={X(h)} y={H - 4} textAnchor="middle">{h}</text>
          ))}
          <text x={x1} y={H - 4} textAnchor="end">мм</text>
        </g>
        <path d={`M${x0} 54H${x1}M${x0} 104H${x1}`} className="stroke-line" fill="none" />
        <line x1={X(c.hole)} x2={X(c.hole)} y1={5} y2={104} className="stroke-signal" strokeWidth="1.5" strokeDasharray="3 2" />
        <polyline points={runs.map((p) => `${X(p.hole)},${yf(p.f)}`).join(" ")} fill="none" className="stroke-ink" strokeWidth="1.8" />
        {pts.map((p) =>
          p.ok ? (
            <g key={p.hole}>
              <circle cx={X(p.hole)} cy={yf(p.f)} r="2.4" className="fill-ink" />
              <rect x={X(p.hole) - 4} width="8" y={yg(p.g)} height={104 - yg(p.g)} className="fill-ink" />
            </g>
          ) : (
            <path key={p.hole} d={`M${X(p.hole) - 3} 98l6 6m0-6l-6 6`} className="stroke-signal" strokeWidth="1.6" />
          ),
        )}
      </svg>
      <p className="text-[14px] text-ink-2">
        {busy ? "Считаю те же уравнения для ряда отверстий…" : `Крестик: режим глохнет.${c.fuel === "butane" ? ` Газ ${num(gasQ, 2)} г/с.` : ""}`}
      </p>
    </div>
  );
}

export function Instruments({ bench }: { bench: Bench }) {
  useBench(bench);
  useTick();
  const e = bench.engine;
  const N = e.thrust;
  const g = N / 9.81e-3;
  const lim = e.burstLimit;
  const pk = Math.max(0, e.boost > 1e-5 ? e.p - 101325 : Math.max(e.pMaxCycle * (e.running ? 1 : 0), e.p - 101325));
  const pUse = e.failed ? 1 : Math.min(1, pk / lim);
  const dmg = Math.min(1, e.damage);
  const pyro = e.wallAt(0.06 + 0.8 * bench.pyro) - 273;
  const row = (k: string, v: string) => (
    <div className="flex items-baseline justify-between gap-2">
      <dt className="text-ink-2">{k}</dt>
      <dd className="font-bold">{v}</dd>
    </div>
  );
  return (
    <>
      <Section title="Тензодатчик" aside={<span className="text-ink-2">{e.npr > 1.89 ? "сверхзвук, скачки" : e.running ? "режим" : e.failed ? "отказ" : "ждёт пуска"}</span>}>
        <div className="flex items-end justify-between">
          <div className="leading-none">
            <span className="text-[44px] font-bold leading-[0.85]">{num(g, g < 100 ? 1 : 0)}</span>
            <span className="ml-1 text-[18px]">г</span>
            <div className="mt-1.5 text-ink-2">{N < 1 ? `${num(N * 1000, N < 0.1 ? 1 : 0)} мН` : `${num(N, 2)} Н`}</div>
          </div>
          <div className="text-right leading-none">
            <span className="text-[30px] font-bold leading-[0.9]">{num(e.freq)}</span>
            <span className="ml-1 text-[16px]">Гц</span>
            <div className="mt-1.5 text-ink-2">{num(e.power / 1000, 1)} кВт тепла</div>
          </div>
        </div>
      </Section>
      <Section title="Давление в камере">
        <Scope bench={bench} />
      </Section>
      <Section title="Смесь">
        <PhiGauge bench={bench} />
      </Section>
      <Section title="Температура и прочность">
        <dl className="mb-1">
          {row("Газ в камере", `${num(Math.max(20, e.T - 273))} °C`)}
          {row("Крышка", `${num(Math.max(20, e.lidT - 273))} °C`)}
          {row("Скорость выхлопа, пик", `${num(e.uPeak)} м/с`)}
          {bench.cfg.fuel !== "butane" && row("Топлива осталось", `${num(e.liquidMl, 1)} мл`)}
        </dl>
        <Slider label="Пирометр, высота луча" value={bench.pyro} min={0} max={1} text={`${num(Math.max(20, pyro))} °C`} onChange={(v) => bench.setPyro(v)} />
        {[
          ["Давление от предела", pUse],
          [bench.cfg.container === "glass" ? "Термоудар стекла" : "Прогар стенки", dmg],
        ].map(([k, v]) => (
          <div key={k as string} className="mt-1">
            <div className="flex justify-between text-ink-2">
              <span>{k}</span>
              <span className={cn("font-bold", (v as number) > 0.7 ? "text-signal" : "text-ink")}>{num((v as number) * 100)} %</span>
            </div>
            <div className="h-1.5 rounded-sm bg-[#5e6b63]">
              <div className={cn("h-full rounded-sm", (v as number) > 0.7 ? "bg-signal" : "bg-enamel-hi")} style={{ width: `${(v as number) * 100}%` }} />
            </div>
          </div>
        ))}
      </Section>
      <Section
        title="Стробоскоп"
        aside={
          <button type="button" className="btn !min-h-7 !px-2.5 text-[14px]" aria-pressed={bench.strobeOn} onClick={() => bench.setStrobe(!bench.strobeOn)}>
            {bench.strobeOn ? "Включён" : "Выключен"}
          </button>
        }
      >
        <Slider label="Частота вспышек" value={bench.strobeHz} min={20} max={700} pow={1.4} text={`${num(bench.strobeHz, 1)} Гц`} onChange={(v) => bench.setStrobe(bench.strobeOn, v)} />
        <button type="button" className="btn w-full text-[14px]" onClick={() => bench.lockStrobe()}>
          Поймать частоту двигателя
        </button>
      </Section>
      <Section title="Карта режимов по отверстию">
        <RegimeMap bench={bench} />
      </Section>
    </>
  );
}
