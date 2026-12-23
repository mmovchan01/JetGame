import { clsx } from "clsx";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Game } from "./game/Game";
import type { ViewPreset } from "./three/World";
import { BuildPanel } from "./ui/BuildPanel";
import { Console, StatusLine } from "./ui/Console";
import { Seg } from "./ui/controls";
import { TelemetryPanel } from "./ui/Telemetry";

const VIEWS: { value: ViewPreset; label: string }[] = [
  { value: "general", label: "Стенд" },
  { value: "chamber", label: "Камера" },
  { value: "nozzle", label: "Сопло" },
  { value: "top", label: "Термодатчики" },
];

const noop = () => () => {};
const none = () => null;

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState<"build" | "data">("build");

  useEffect(() => {
    if (!host.current) return;
    let g: Game;
    try {
      g = new Game(host.current);
    } catch (e) {
      console.info("WebGL недоступен:", e);
      setError(true);
      return;
    }
    if (location.hash === "#debug") (window as unknown as { game: Game }).game = g;
    setGame(g);
    return () => {
      g.dispose();
      setGame(null);
    };
  }, []);

  const s = useSyncExternalStore(game ? game.subscribe : noop, game ? game.getState : none, none);
  const label = useCallback((i: number) => (el: HTMLDivElement | null) => {
    if (game) game.world.labelEls[i] = el;
  }, [game]);

  return (
    <div className="flex min-h-full flex-col lg:grid lg:h-dvh lg:grid-cols-[290px_minmax(0,1fr)_320px] lg:grid-rows-1 lg:overflow-hidden">
      <aside className={clsx("panel-scroll order-3 lg:order-1 lg:block lg:overflow-y-auto lg:border-r lg:border-seam", tab !== "build" && "hidden")}>
        <h1 className="hidden px-4 pt-4 text-[22px] font-semibold leading-tight lg:block">Реактивный двигатель из банки</h1>
        {game && s && <BuildPanel game={game} s={s} />}
      </aside>

      <main className="contents min-w-0 flex-col lg:order-2 lg:flex lg:min-h-0">
        <div className="sticky top-0 z-10 h-[46dvh] min-h-[280px] bg-[#0c0c0b] lg:relative lg:h-auto lg:min-h-0 lg:flex-1">
          <div ref={host} className="absolute inset-0 overflow-hidden" />
          {error && (
            <p className="absolute inset-0 grid place-items-center p-6 text-center text-enamel-hi">
              Браузер не отдал WebGL 2. Включите аппаратное ускорение и обновите страницу.
            </p>
          )}
          {game && s && (
            <>
              <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
                {s.tele.Tw.map((_, i) => (
                  <div key={i} ref={label(i)} className="absolute left-0 top-0 opacity-0 transition-opacity">
                    <span className="ml-3 -mt-3 block whitespace-nowrap rounded-sm bg-screen/90 px-1.5 text-[15px] font-semibold text-amber">
                      TC{i + 1} {Math.round(s.tele.Tw[2 - i])} °C
                    </span>
                  </div>
                ))}
              </div>
              <div className="absolute left-3 right-3 top-3 sm:right-auto">
                <Seg label="Ракурс камеры" hideLabel value={s.view} options={VIEWS} onChange={(v) => game.setView(v)} />
              </div>
              <label className="absolute bottom-3 right-3 flex items-center gap-2 rounded bg-enamel-lo px-2.5 text-[15px]">
                Звук
                <span className="w-20">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={s.volume}
                    aria-label="Громкость"
                    style={{ "--fill": `${s.volume * 100}%` } as React.CSSProperties}
                    onChange={(e) => game.setVolume(Number(e.target.value))}
                  />
                </span>
              </label>
            </>
          )}
        </div>
        {game && s && (
          <>
            <StatusLine s={s} />
            <Console game={game} s={s} />
            <p className="px-4 pb-3 text-[14px] leading-snug text-ink-2">
              Это модель. Настоящую банку с горючим так не запускайте: стекло и жесть разлетаются осколками.
            </p>
          </>
        )}
      </main>

      <div className="order-2 border-y border-seam px-4 py-2 lg:hidden">
        <Seg
          label="Раздел"
          hideLabel
          value={tab}
          options={[
            { value: "build", label: "Сборка" },
            { value: "data", label: "Приборы" },
          ]}
          onChange={setTab}
        />
      </div>

      <aside className={clsx("panel-scroll order-4 lg:order-3 lg:block lg:overflow-y-auto lg:border-l lg:border-seam", tab !== "data" && "hidden")}>
        {game && s && <TelemetryPanel game={game} s={s} />}
      </aside>
    </div>
  );
}
