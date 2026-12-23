import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PulseEngine } from "../sim/engine";
import type { Bench } from "../sim/bench";
import { maxHole, type EngineConfig } from "../sim/specs";

export function useBench(b: Bench) {
  useSyncExternalStore(b.subscribe, b.getVersion);
}

/** перерисовка показаний приборов 10 раз в секунду */
export function useTick(ms = 100) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((n) => (n + 1) % 1e6), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export interface MapPoint {
  hole: number;
  f: number;
  g: number;
  ok: boolean;
}

/**
 * Карта режимов: тот же самый PulseEngine прогоняется с горячего старта для ряда отверстий.
 * Расчёт нарезан по ~4 мс на кадр, чтобы не ронять FPS.
 */
export function useRegimeMap(cfg: EngineConfig, dose: number, gas: number) {
  const [pts, setPts] = useState<MapPoint[]>([]);
  const [busy, setBusy] = useState(true);
  const gasQ = cfg.fuel === "butane" ? Math.max(0.03, Math.round(gas * 50) / 50) : 0;
  const key = `${cfg.container}|${cfg.volume}|${cfg.tube}|${cfg.fuel}|${cfg.fuel === "butane" ? gasQ : dose}`;
  const ref = useRef(cfg);
  ref.current = cfg;
  useEffect(() => {
    let raf = 0;
    setBusy(true);
    const t = setTimeout(() => {
      const base = ref.current;
      const hi = Math.min(28, maxHole(base));
      const holes: number[] = [];
      for (let h = 6; h <= hi; h += 2) holes.push(h);
      const out: MapPoint[] = [];
      let e: PulseEngine | null = null;
      let left = 0;
      const work = () => {
        const end = performance.now() + 4;
        while (performance.now() < end) {
          if (!e) {
            if (out.length >= holes.length) {
              setBusy(false);
              return;
            }
            e = new PulseEngine({ ...base, hole: holes[out.length] });
            e.strength = 60; // карта показывает режим, а не разрушение
            e.preheat();
            if (e.fuel.liquid) e.addFuel(dose);
            else e.gasFlow = gasQ * 1e-3;
            left = 110;
          }
          e.advance(1 / 60);
          if (--left <= 0 || (left < 80 && e.flame < 0.02)) {
            const ok = e.running && e.freq > 0;
            out.push({ hole: e.cfg.hole, f: ok ? e.freq : 0, g: ok ? e.thrust / 9.81e-3 : 0, ok });
            setPts([...out]);
            e = null;
          }
        }
        raf = requestAnimationFrame(work);
      };
      raf = requestAnimationFrame(work);
    }, 350);
    return () => {
      clearTimeout(t);
      cancelAnimationFrame(raf);
    };
    // cfg и dose входят в key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { pts, busy, gasQ };
}

export const num = (x: number, d = 0) => x.toFixed(d).replace(".", ",").replace("-", "−");
