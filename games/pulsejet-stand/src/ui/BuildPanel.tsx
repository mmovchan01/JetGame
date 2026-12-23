import { clsx } from "clsx";
import type { Game, UiState } from "../game/Game";
import { CONTAINERS, FUELS, type ContainerId, type FuelId } from "../sim/configs";
import { Seg, Slider } from "./controls";

const ruNum = (x: number, d = 1) => x.toFixed(d).replace(".", ",");

export function BuildPanel({ game, s }: { game: Game; s: UiState }) {
  const c = CONTAINERS[s.cfg.container];
  const f = FUELS[s.cfg.fuel];
  const stoich = f.liquid ? null : (Math.PI * c.sizes[s.cfg.size].r ** 2 * c.sizes[s.cfg.size].h * 1e6 * 1.204) / f.afr / f.rho;
  return (
    <div className="space-y-6 p-4">
      <section>
        <h2 className="mb-2 text-[19px] font-semibold">Ёмкость</h2>
        <div className="space-y-1">
          {(Object.keys(CONTAINERS) as ContainerId[]).map((id) => {
            const x = CONTAINERS[id];
            const on = id === s.cfg.container;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => !on && game.setConfig({ container: id, size: 1 })}
                className={clsx("block w-full rounded px-3 py-2 text-left transition-colors", on ? "bg-pit text-enamel-hi" : "bg-enamel-hi hover:bg-white/70")}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-[16px] font-semibold">{x.name}</span>
                  <span className="whitespace-nowrap text-[14px]">до {ruNum(x.burst / 1e5)} бар</span>
                </span>
                <span className={clsx("block text-[14px] leading-snug", on ? "text-enamel" : "text-ink-2")}>{x.note}</span>
              </button>
            );
          })}
        </div>
        <Seg
          className="mt-3"
          label="Объём камеры"
          value={s.cfg.size}
          options={c.sizes.map((z, i) => ({ value: i, label: z.label }))}
          onChange={(size) => game.setConfig({ size })}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-[19px] font-semibold">Горло</h2>
        <Slider label="Диаметр отверстия" unit="мм" digits={1} min={2} max={34} step={0.5} value={s.cfg.holeMm} onChange={(holeMm) => game.setConfig({ holeMm })} />
        <Slider
          label="Длина патрубка"
          unit="мм"
          min={0}
          max={80}
          step={1}
          value={s.cfg.neckMm}
          onChange={(neckMm) => game.setConfig({ neckMm })}
          hint="Горло можно менять на ходу, частота и тяга ответят сразу."
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-[19px] font-semibold">Топливо</h2>
        <Seg
          label="Вид топлива"
          hideLabel
          value={s.cfg.fuel}
          options={(Object.keys(FUELS) as FuelId[]).map((id) => ({ value: id, label: FUELS[id].short }))}
          onChange={(fuel) => game.setConfig({ fuel })}
        />
        <p className="text-[14px] leading-snug text-ink-2">{f.note}</p>
        <Slider
          label={f.liquid ? "Доза" : "Доза газа"}
          unit="мл"
          digits={f.liquid ? 2 : 1}
          curve={f.liquid ? 2.2 : 1}
          min={f.doseMin}
          max={f.doseMax}
          step={f.doseStep}
          value={s.cfg.dose}
          onChange={(dose) => game.setConfig({ dose })}
          hint={stoich ? `Стехиометрия для этой банки: ${ruNum(stoich)} мл газа.` : undefined}
        />
        <Slider
          label="Банка перед пуском"
          unit="°C"
          min={-20}
          max={40}
          step={1}
          value={s.cfg.startC}
          onChange={(startC) => game.setConfig({ startC })}
          hint="Холод снижает летучесть. Бензину помогает, спирту мешает."
        />
      </section>
    </div>
  );
}
