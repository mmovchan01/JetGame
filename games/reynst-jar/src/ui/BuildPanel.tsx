import { DOSE, RECIPES, type Bench } from "../sim/bench";
import { CONTAINERS, FUELS, maxHole, type ContainerId, type FuelId } from "../sim/specs";
import { cn } from "../utils/cn";
import { Section, Slider } from "./controls";
import { num, useBench } from "./hooks";

const SHAPES: Record<ContainerId, string> = {
  glass: "M12 8h16v5c0 3 5 4 5 9v24a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4V22c0-5 5-6 5-9zM11 4h18v5H11z",
  alu: "M13 4h14l4 7v35l-3 4H12l-3-4V11zM13 6h14",
  tin: "M7 6h26v42H7zM7 18h26M7 23h26M7 28h26M7 33h26M7 38h26",
};

export function BuildPanel({ bench }: { bench: Bench }) {
  useBench(bench);
  const c = bench.cfg;
  const box = CONTAINERS[c.container];
  const d = DOSE[c.fuel];
  return (
    <>
      <Section title="Ёмкость">
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Ёмкость">
          {(Object.keys(CONTAINERS) as ContainerId[]).map((id) => {
            const s = CONTAINERS[id];
            return (
              <button key={id} type="button" role="radio" aria-checked={c.container === id} title={s.name} className="btn h-auto flex-col !gap-0.5 !px-1 py-1.5" onClick={() => bench.setConfig({ container: id })}>
                <svg viewBox="0 0 40 54" className="h-9 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                  <path d={SHAPES[id]} />
                </svg>
                <span className="text-[14px]">{s.short}</span>
                <span className="text-[13px] font-normal opacity-80">до {num(s.burst / 1e5, 1)} бар</span>
              </button>
            );
          })}
        </div>
        <div className="mt-2">
          <Slider label="Объём камеры" value={c.volume} min={box.volMin} max={box.volMax} step={0.01} text={`${num(c.volume * 1000)} мл`} onChange={(v) => bench.setConfig({ volume: v })} />
        </div>
      </Section>

      <Section title="Сопло">
        <Slider label="Отверстие" value={c.hole} min={4} max={maxHole(c)} step={0.5} text={`Ø ${num(c.hole, 1)} мм`} onChange={(v) => bench.setConfig({ hole: v })} />
        <Slider label="Патрубок" value={c.tube} min={0} max={90} step={1} text={c.tube ? `${num(c.tube)} мм` : "нет"} onChange={(v) => bench.setConfig({ tube: v })} />
        <p className="text-[14px] text-ink-2">
          Резонанс Гельмгольца на холодном воздухе: <b className="text-ink">{num(bench.engine.helmholtz)} Гц</b>
        </p>
      </Section>

      <Section title="Топливо">
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Топливо">
          {(Object.keys(FUELS) as FuelId[]).map((id) => (
            <button key={id} type="button" role="radio" aria-checked={c.fuel === id} title={FUELS[id].name} className="btn !px-1" onClick={() => bench.setConfig({ fuel: id })}>
              {FUELS[id].short}
            </button>
          ))}
        </div>
        <div className="mt-2">
          <Slider label="Доза на заправку" value={bench.dose} min={d.min} max={d.max} pow={d.pow} text={`${num(bench.dose, bench.dose < 2 && d.unit === "мл" ? 2 : bench.dose < 10 && d.unit === "мл" ? 1 : 0)} ${d.unit}`} onChange={(v) => bench.setDose(v)} />
        </div>
      </Section>

      <Section title="Готовые сборки">
        <div className="grid grid-cols-2 gap-1.5">
          {RECIPES.map((r) => {
            const on = r.cfg.container === c.container && r.cfg.volume === c.volume && r.cfg.hole === c.hole && r.cfg.tube === c.tube && r.cfg.fuel === c.fuel;
            return (
              <button key={r.id} type="button" title={r.hint} aria-pressed={on} className={cn("btn !px-1 text-[14px]")} onClick={() => bench.applyRecipe(r)}>
                {r.name}
              </button>
            );
          })}
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <button type="button" className="btn !px-1 text-[14px]" onClick={() => bench.drain()}>
            Слить топливо
          </button>
          <button type="button" className="btn !px-1 text-[14px]" onClick={() => bench.newJar()}>
            Новая банка
          </button>
        </div>
      </Section>
    </>
  );
}
