import { clsx } from "clsx";
import { useRef } from "react";
import type { Game, UiState } from "../game/Game";
import { FUELS } from "../sim/configs";
import { Btn, Seg, Slider, Switch } from "./controls";

export function StatusLine({ s }: { s: UiState }) {
  const { tone, title, text } = s.status;
  return (
    <div
      role="status"
      className={clsx(
        "flex min-h-[84px] flex-col justify-center px-4 py-2 sm:min-h-[64px]",
        tone === "fail" ? "bg-fire text-white" : tone === "warn" ? "bg-[#e3b558] text-ink" : tone === "run" ? "bg-pit text-enamel-hi" : "bg-enamel-hi",
      )}
    >
      <strong className="text-[17px] font-semibold">{title}</strong>
      <span className="text-[15px] leading-snug">{text}</span>
    </div>
  );
}

export function Console({ game, s }: { game: Game; s: UiState }) {
  const f = FUELS[s.cfg.fuel];
  const failed = !!s.failure;
  const burning = s.tele.burning;
  const shakeT = useRef(0);
  const shakeFrom = useRef(0);
  const holding = useRef(false);

  const shakeDown = () => {
    if (failed || s.busy || burning) return;
    holding.current = true;
    shakeT.current = performance.now();
    shakeFrom.current = game.sim.time;
    game.setShaking(true);
  };
  const shakeUp = () => {
    if (!holding.current) return;
    holding.current = false;
    void game.shakeFor(shakeFrom.current);
  };

  return (
    <div className="space-y-3 px-4 pb-4 pt-3">
      <div className="flex flex-wrap gap-2">
        <Btn tone="fire" onClick={() => void game.quickStart()}>
          Быстрый пуск
        </Btn>
        <Btn onClick={() => void game.fill()} disabled={failed || s.busy || s.shaking || (burning && f.liquid)}>
          Заправить
        </Btn>
        <Btn
          pressed={s.shaking}
          disabled={failed || s.busy || burning}
          onPointerDown={shakeDown}
          onPointerUp={shakeUp}
          onClick={() => {
            // запуск с клавиатуры
            if (performance.now() - shakeT.current > 1600 && !s.shaking) {
              shakeDown();
              shakeUp();
            }
          }}
        >
          Взболтать
        </Btn>
        <Btn onClick={() => void game.ignite()} disabled={failed || s.busy || s.shaking}>
          Искра
        </Btn>
        <Btn pressed={s.torch} disabled={failed || s.shaking} onClick={() => game.setTorch(!s.torch)}>
          Горелка
        </Btn>
        <Btn onClick={() => game.purge()} disabled={failed || burning}>
          Продуть
        </Btn>
        <Btn onClick={() => game.newJar()}>Новая банка</Btn>
      </div>

      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {f.liquid ? (
          <div className="text-[15px] leading-snug text-ink-2 sm:pt-1">Вентиль газа работает с бутаном. Жидкое топливо испаряется со дна само.</div>
        ) : (
          <Slider label="Подача газа" unit="мг/с" min={0} max={1000} step={5} curve={2.2} value={s.gasMg} disabled={failed} onChange={(v) => game.setGas(v)} />
        )}
        <Slider label="Наддув воздухом" unit="г/с" digits={1} min={0} max={14} step={0.1} curve={1.6} value={s.airG} disabled={failed} onChange={(v) => game.setAir(v)} />
        <Seg
          label="Ход времени"
          value={s.timeScale}
          options={[
            { value: 1, label: "1×" },
            { value: 0.2, label: "1/5" },
            { value: 0.04, label: "1/25" },
          ]}
          onChange={(v) => game.setTimeScale(v)}
        />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <Switch label="Обдув" on={s.cooling} onChange={(v) => game.setCooling(v)} />
        {s.cfg.container !== "glass" && <Switch label="Разрез стенки" on={s.cutaway} onChange={(v) => game.setCutaway(v)} />}
        <Switch label="Стробоскоп" on={s.strobe.on} onChange={(on) => game.setStrobe({ on })} />
        {s.strobe.on && (
          <>
            <Seg
              label="Запуск стробоскопа"
              hideLabel
              value={s.strobe.mode}
              options={[
                { value: "sync", label: "От датчика" },
                { value: "free", label: "Свободный" },
              ]}
              onChange={(mode) => game.setStrobe({ mode })}
            />
            <div className="w-52">
              {s.strobe.mode === "sync" ? (
                <Slider label="Сдвиг фазы" unit="об/с" digits={2} min={0} max={1.5} step={0.05} value={s.strobe.drift} onChange={(drift) => game.setStrobe({ drift })} />
              ) : (
                <Slider label="Частота" unit="Гц" digits={1} min={2} max={60} step={0.1} value={s.strobe.hz} onChange={(hz) => game.setStrobe({ hz })} />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
