import React, { useEffect, useRef } from 'react';
import type { LevelDef, GoalDef } from '../game/engines';
import type { PulseJetSnapshot } from '../sim/pulsejet';
import type { TurbineSnapshot } from '../sim/turbine';
import { FUELS } from '../sim/core';

const RU = {
  Hz: 'Гц', Pa: 'Па', N: 'Н', C: '°C', rpm: 'об/мин', kg: 'кг', g: 'г/с',
  bar: 'бар', ml: 'мл', mm: 'мм', s: 'с', pct: '%',
};

export function Gauge({ label, value, unit, max, danger }: {
  label: string; value: string; unit: string; max: number; danger?: boolean;
}) {
  const v = Math.max(0, Math.min(1, max > 0 ? parseFloat(value.replace(',', '.')) / max : 0));
  return (
    <div className="min-w-[104px] rounded border border-white/10 bg-black/50 px-2 py-1.5">
      <div className="text-[9px] uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`font-mono text-[15px] leading-tight ${danger ? 'text-red-400' : 'text-amber-100'}`}>
        {value}<span className="ml-1 text-[10px] text-slate-400">{unit}</span>
      </div>
      <div className="mt-1 h-[3px] w-full bg-white/10">
        <div className={`h-full ${danger ? 'bg-red-500' : 'bg-amber-400'}`} style={{ width: `${v * 100}%` }} />
      </div>
    </div>
  );
}

export function Hud(props: {
  level: LevelDef;
  prompt: string | null;
  goals: { def: GoalDef; done: boolean }[];
  pj?: PulseJetSnapshot | null;
  tb?: TurbineSnapshot | null;
  fuelCmd: number;
  showCut: boolean;
  onToggleCut: () => void;
  onJournal: () => void;
  onBack: () => void;
  hint: string;
}) {
  const { level, prompt, goals, pj, tb, fuelCmd } = props;
  const fuel = FUELS.find((f) => f.id === level.fuel)!;
  return (
    <div className="pointer-events-none absolute inset-0 select-none font-sans text-slate-200">
      {/* прицел */}
      <div className="absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40 bg-black/20" />
      {/* подсказка */}
      {prompt && (
        <div className="absolute left-1/2 top-[54%] -translate-x-1/2 rounded bg-black/70 px-3 py-1.5 text-center text-[13px] text-amber-200 shadow-lg">
          <span className="mr-2 rounded border border-amber-300/60 px-1.5 py-0.5 font-mono text-[11px]">E</span>
          {prompt}
        </div>
      )}
      {/* левая панель */}
      <div className="absolute left-4 top-4 max-w-[340px] rounded-lg border border-white/10 bg-black/60 p-3 backdrop-blur-sm">
        <div className="text-[10px] uppercase tracking-[0.2em] text-amber-500/80">уровень {level.id}</div>
        <div className="text-[15px] font-semibold leading-tight text-amber-50">{level.title.replace(/^Уровень \d+ — /, '')}</div>
        <div className="mt-2 space-y-1 text-[11.5px]">
          {goals.map((g) => (
            <div key={g.def.id} className="flex items-start gap-1.5">
              <span className={`mt-[2px] inline-block h-2.5 w-2.5 shrink-0 rounded-sm border ${g.done ? 'border-emerald-400 bg-emerald-500/70' : 'border-white/25'}`} />
              <span className={g.done ? 'text-emerald-300' : 'text-slate-300'}>{g.def.text}</span>
            </div>
          ))}
        </div>
      </div>
      {/* приборы */}
      {(pj || tb) && (
        <div className="absolute bottom-[104px] left-1/2 flex w-max max-w-[96vw] -translate-x-1/2 flex-wrap items-end justify-center gap-2">
          {pj && (
            <>
              <Gauge label="Частота" value={pj.freq.toFixed(1)} unit={RU.Hz} max={400} />
              <Gauge label="Давление" value={(pj.pressure / 1000).toFixed(1)} unit="кПа" max={250}
                danger={pj.pressure > 160000} />
              <Gauge label="Тяга" value={pj.thrust.toFixed(2)} unit={RU.N} max={10} />
              <Gauge label="Т газа" value={pj.exhaustTemp.toFixed(0)} unit={RU.C} max={900}
                danger={pj.exhaustTemp > 700} />
              <Gauge label="T стенки" value={pj.wallTemp.toFixed(0)} unit={RU.C} max={600}
                danger={pj.wallTemp > 480} />
              <Gauge label="Состав φ" value={(pj.phiLocal * 100).toFixed(1)} unit={RU.pct} max={30}
                danger={pj.mixtureRich || pj.mixtureLean} />
              <Gauge label="Подача" value={(fuelCmd * 100).toFixed(0)} unit={RU.pct} max={100} />
            </>
          )}
          {tb && (
            <>
              <Gauge label="Обороты" value={tb.n.toFixed(0)} unit={RU.rpm} max={tb.n / Math.max(0.01, tb.nFrac) || 40000}
                danger={tb.nFrac > 1.05} />
              <Gauge label="Т газов" value={tb.egt.toFixed(0)} unit={RU.C} max={tb.egtMargin + tb.egt}
                danger={tb.egtMargin < 40} />
              <Gauge label="Давление" value={(tb.pr).toFixed(2)} unit="×" max={6} />
              <Gauge label="Тяга" value={tb.thrust.toFixed(1)} unit={RU.N} max={250} />
              <Gauge label="Запас помпажа" value={(tb.surgeMargin * 100).toFixed(0)} unit={RU.pct} max={100}
                danger={tb.surgeMargin < 0.25} />
              <Gauge label="Подача" value={(tb.fuelAirRatio * 100).toFixed(2)} unit={RU.pct} max={12} />
            </>
          )}
        </div>
      )}
      {/* нижняя правая подсказка */}
      <div className="absolute bottom-4 right-4 flex flex-col items-end gap-2 text-[11.5px] text-slate-400">
        <div className="rounded border border-white/10 bg-black/60 px-2.5 py-1.5 text-right">
          <div>WASD — идти · тянуть мышью — обзор · E — действие · 0…5 — подача · Tab — разрез</div>
          <div className="text-amber-300/80">{props.hint}</div>
        </div>
        <div className="pointer-events-auto flex gap-2">
          <button onClick={props.onToggleCut} className="rounded border border-white/15 bg-black/70 px-2 py-1 hover:border-amber-400/60">Разрез (Tab)</button>
          <button onClick={props.onJournal} className="rounded border border-white/15 bg-black/70 px-2 py-1 hover:border-amber-400/60">Журнал (J)</button>
          <button onClick={props.onBack} className="rounded border border-white/15 bg-black/70 px-2 py-1 hover:border-amber-400/60">В меню</button>
        </div>
      </div>
      {/* топливо */}
      <div className="absolute left-4 top-[204px] max-w-[250px] rounded-lg border border-white/10 bg-black/60 px-3 py-2 text-[11.5px]">
        <div className="text-slate-400">Топливо</div>
        <div className="text-amber-100">{fuel.name} ({fuel.formula})</div>
        <div className="text-slate-400">пределы горючести {fuel.lfl * 100}…{fuel.ufl * 100} {RU.pct} (об.)</div>
        <div className="text-slate-500">{fuel.note}</div>
      </div>
    </div>
  );
}

/** Разрез двигателя — анимация по состоянию симуляции */
export function Cutaway({ level, pj, tb }: {
  level: LevelDef; pj?: PulseJetSnapshot | null; tb?: TurbineSnapshot | null;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const c = ref.current!;
    const x = c.getContext('2d')!;
    const draw = () => {
      const W = c.width, H = c.height;
      x.fillStyle = '#0b0d10';
      x.fillRect(0, 0, W, H);
      x.strokeStyle = '#243040';
      x.lineWidth = 1;
      for (let i = 0; i < W; i += 32) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); }
      x.font = '12px monospace';
      x.fillStyle = '#7f8fa5';
      x.fillText('РАЗРЕЗ: ' + (level.pulse?.label ?? level.turbine?.label), 12, 20);

      if (pj) {
        const isU = level.id === 2;
        const isValved = level.id === 3;
        // камера
        x.strokeStyle = '#8fa3bd';
        x.lineWidth = 3;
        x.beginPath();
        if (isU) {
          x.moveTo(150, 250); x.lineTo(150, 120); x.arcTo(150, 90, 180, 90, 180, 120); x.lineTo(180, 250);
        } else if (isValved) {
          x.moveTo(120, 80); x.lineTo(120, 230); x.arcTo(120, 260, 150, 260, 150, 230); x.lineTo(150, 80);
        } else {
          x.roundRect(120, 90, 80, 170, 10);
        }
        x.stroke();
        // пламя
        const fl = pj.flameIntensity;
        if (fl > 0.01) {
          const g = x.createRadialGradient(pj.flamePos * 60 + 120, 180, 1, pj.flamePos * 60 + 120, 180, 40);
          g.addColorStop(0, `rgba(150,200,255,${0.9 * fl})`);
          g.addColorStop(0.5, `rgba(60,120,255,${0.5 * fl})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          x.fillStyle = g;
          x.fillRect(80, 120, 180, 140);
        }
        // волна давления
        x.strokeStyle = 'rgba(255,180,90,0.75)';
        x.lineWidth = 2;
        x.beginPath();
        for (let i = 0; i <= W; i += 4) {
          const ph = (performance.now() / 1000) * pj.freq;
          const w = Math.sin((i / W) * 6 + ph) * (pj.pressureAmp / 1000) * 6;
          if (i === 0) x.moveTo(i, 60 + w); else x.lineTo(i, 60 + w);
        }
        x.stroke();
        // клапаны
        if (!isU) {
          x.fillStyle = pj.valveOut > 0.05 ? '#ff7a45' : '#3a4657';
          x.fillRect(200, 70, 16, 10);
          x.fillStyle = pj.valveIn > 0.05 ? '#5ec2e8' : '#3a4657';
          x.fillRect(100, 70, 16, 10);
        }
        x.fillStyle = '#cbd5e1';
        x.fillText(`p = ${(pj.pressure / 1000).toFixed(1)} кПа   Δp = ${pj.pressureAmp.toFixed(0)} Па`, 12, H - 40);
        x.fillText(`T газа = ${pj.exhaustTemp.toFixed(0)} °C   T стенки = ${pj.wallTemp.toFixed(0)} °C   φ = ${(pj.phiLocal * 100).toFixed(1)} %`, 12, H - 22);
      } else if (tb) {
        // турбина: вал, компрессор, камера, турбина
        x.strokeStyle = '#8fa3bd';
        x.lineWidth = 3;
        x.beginPath(); x.moveTo(90, 170); x.lineTo(420, 170); x.stroke();
        x.strokeRect(100, 120, 70, 100);
        x.strokeRect(200, 130, 70, 80);
        x.strokeRect(300, 120, 60, 100);
        x.beginPath(); x.moveTo(360, 170); x.lineTo(430, 150); x.lineTo(430, 190); x.closePath(); x.stroke();
        // свечение камеры
        const g = x.createRadialGradient(235, 170, 2, 235, 170, 60);
        const heat = Math.max(0, Math.min(1, (tb.egt - 200) / 600));
        g.addColorStop(0, `rgba(255,${120 + 100 * (1 - heat)},60,${0.85 * (tb.combustorLit ? 1 : 0.2)})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g;
        x.fillRect(170, 110, 130, 120);
        // вращение вала
        const a = (performance.now() / 1000) * (tb.n / 60) * Math.PI;
        x.strokeStyle = '#5ec2e8';
        x.beginPath();
        x.moveTo(150, 170); x.lineTo(150 + 18 * Math.cos(a), 170 + 18 * Math.sin(a));
        x.moveTo(330, 170); x.lineTo(330 + 18 * Math.cos(-a), 170 + 18 * Math.sin(-a));
        x.stroke();
        x.fillStyle = '#cbd5e1';
        x.fillText(`n = ${tb.n.toFixed(0)} об/мин (${(tb.nFrac * 100).toFixed(0)} %)   PR = ${tb.pr.toFixed(2)}`, 12, H - 40);
        x.fillText(`T газов = ${tb.egt.toFixed(0)} °C (запас ${tb.egtMargin.toFixed(0)} K)   тяга = ${tb.thrust.toFixed(1)} Н`, 12, H - 22);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [level, pj, tb]);
  return <canvas ref={ref} width={520} height={300} className="rounded border border-white/10 bg-black/80" />;
}

export function Modal({ title, children, onClose, wide }: {
  title: string; children: React.ReactNode; onClose?: () => void; wide?: boolean;
}) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm">
      <div className={`max-h-[86vh] w-full ${wide ? 'max-w-4xl' : 'max-w-2xl'} overflow-auto rounded-xl border border-white/10 bg-[#101318] p-6 shadow-2xl`}>
        <div className="mb-3 flex items-start justify-between gap-4">
          <h2 className="text-xl font-semibold text-amber-100">{title}</h2>
          {onClose && (
            <button onClick={onClose} className="rounded border border-white/15 px-2 py-1 text-xs text-slate-300 hover:border-amber-400/60">Esc</button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Theory({ level }: { level: LevelDef }) {
  return (
    <div className="space-y-4">
      {level.theory.map((t, i) => (
        <div key={i}>
          <div className="text-[13px] font-semibold text-amber-300">{t.h}</div>
          <p className="mt-1 text-[13px] leading-relaxed text-slate-300">{t.p}</p>
        </div>
      ))}
    </div>
  );
}
