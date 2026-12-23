import type { Bench } from "../sim/bench";
import { cn } from "../utils/cn";
import { Slider } from "./controls";
import { num, useBench, useTick } from "./hooks";

export function Dock({ bench }: { bench: Bench }) {
  useBench(bench);
  useTick(150);
  const e = bench.engine;
  const gasFuel = bench.cfg.fuel === "butane";
  const burning = e.flame > 0.2;
  const msg = bench.log[0];
  return (
    <div className="flex flex-col items-center gap-2">
      {msg && (
        <p
          key={msg.id}
          role="status"
          className={cn(
            "max-w-full rounded border px-3 py-1.5 text-center text-[16px] font-bold",
            msg.kind === "bad" ? "border-[#7a150c] bg-signal text-white" : msg.kind === "good" ? "border-[#0c3a20] bg-ok text-white" : msg.kind === "warn" ? "border-[#7c5a12] bg-[#f0d79a] text-ink" : "border-[#7d8a81] bg-enamel text-ink",
          )}
        >
          {msg.text}
        </p>
      )}
      <div className="panel w-full p-2">
        {bench.failed ? (
          <button type="button" className="btn btn-fire w-full !min-h-11 text-[17px]" onClick={() => bench.newJar()}>
            Поставить новую банку
          </button>
        ) : (
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
            <button type="button" className="btn !min-h-11 !px-1" onClick={() => bench.use("fill")} disabled={bench.fillT > 0} title="Клавиша F">
              {gasFuel ? "Впрыснуть газ" : "Залить"}
            </button>
            <button type="button" className="btn !min-h-11 !px-1" aria-pressed={bench.shakeT > 0} onClick={() => bench.use("shake")} title="Клавиша V">
              Взболтать
            </button>
            <button type="button" className="btn btn-fire !min-h-11 !px-1" onClick={() => bench.use("piezo")} title="Пробел">
              Поджечь пьезо
            </button>
            <button type="button" className="btn !min-h-11 !px-1" aria-pressed={e.torch} onClick={() => bench.use("torch")} title="Клавиша G">
              Горелка
            </button>
            <button type="button" className="btn !min-h-11 !px-1" onClick={() => bench.use("purge")} title="Клавиша P">
              {burning ? "Задуть" : "Продуть"}
            </button>
          </div>
        )}
        <div className="mt-1.5 grid grid-cols-2 items-end gap-x-4 gap-y-1 sm:grid-cols-[1fr_1fr_auto]">
          <Slider
            label={gasFuel ? "Газовый кран" : "Кран: только бутан"}
            value={e.autoMix ? Math.min(1.3, e.gasFlow * 1000) : bench.gas}
            min={0}
            max={1.3}
            pow={2.6}
            disabled={!gasFuel || !!bench.failed}
            text={e.autoMix ? `авто ${num(e.gasFlow * 1000, 2)} г/с` : `${num(bench.gas, bench.gas < 0.1 ? 3 : 2)} г/с`}
            onChange={(v) => bench.setGas(v)}
          />
          <Slider label="Компрессор" value={bench.boost} min={0} max={14} disabled={!!bench.failed} text={`${num(bench.boost, 1)} г/с`} onChange={(v) => bench.setBoost(v)} />
          <div className="col-span-2 flex gap-1.5 sm:col-span-1">
            <button type="button" className="btn flex-1 !px-2 text-[14px]" aria-pressed={e.autoMix} disabled={!gasFuel} onClick={() => bench.setAutoMix(!e.autoMix)} title="Кран сам держит состав около стехиометрии">
              Авто φ
            </button>
            <button type="button" className="btn flex-1 !px-2 text-[14px]" aria-pressed={e.fan} onClick={() => bench.setFan(!e.fan)} title="Вентилятор охлаждает стенки">
              Обдув
            </button>
            <button type="button" className="btn flex-1 !px-2 text-[14px]" aria-pressed={bench.cutaway} disabled={bench.cfg.container === "glass"} onClick={() => bench.setCutaway(!bench.cutaway)} title="Вырез в металлической стенке">
              Разрез
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
