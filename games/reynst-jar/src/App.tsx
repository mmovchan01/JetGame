import { useEffect, useRef, useState } from "react";
import { EngineAudio } from "./audio/EngineAudio";
import { World, type PresetId } from "./scene/World";
import { Bench } from "./sim/bench";
import { BuildPanel } from "./ui/BuildPanel";
import { Dock } from "./ui/Dock";
import { Instruments } from "./ui/Instruments";
import { useTick } from "./ui/hooks";
import { cn } from "./utils/cn";

const PRESETS: { id: PresetId; name: string }[] = [
  { id: "overview", name: "Стенд" },
  { id: "nozzle", name: "Сопло" },
  { id: "chamber", name: "Камера" },
  { id: "top", name: "Термопары" },
];

function Fps({ world }: { world: World | null }) {
  useTick(500);
  return <span className="w-[52px] text-right text-[14px] text-ink-2">{world ? Math.round(world.fps) : 0} к/с</span>;
}

export default function App() {
  const [bench] = useState(() => new Bench());
  const [audio] = useState(() => new EngineAudio());
  const host = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const [world, setWorld] = useState<World | null>(null);
  const [error, setError] = useState("");
  const [preset, setPreset] = useState<PresetId>("overview");
  const [sound, setSound] = useState(true);
  const [sheet, setSheet] = useState<"build" | "tools" | null>(null);

  useEffect(() => {
    let w: World | null = null;
    let dead = false;
    // подписи на реквизите рисуются на canvas, поэтому сначала нужен шрифт
    const font = Promise.all([document.fonts.load("700 40px 'PT Sans Narrow'", "ДЮШЕС"), document.fonts.load("400 40px 'PT Sans Narrow'", "газ")]);
    void Promise.race([font, new Promise((r) => setTimeout(r, 1200))])
      .catch(() => undefined)
      .then(() => {
        if (dead || !host.current) return;
        try {
          w = new World(host.current, bench, audio);
          w.onPreset = () => w && setPreset(w.preset);
          setWorld(w);
          if (new URLSearchParams(location.search).has("debug")) Object.assign(window, { world: w, bench, audio });
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        }
      });
    return () => {
      dead = true;
      w?.dispose();
      setWorld(null);
    };
  }, [bench, audio]);

  // на узком экране панели раскрываются ровно над доком, какой бы высоты он ни был
  useEffect(() => {
    if (!dock.current) return;
    const ro = new ResizeObserver(([e]) => root.current?.style.setProperty("--dock-h", `${e.contentRect.height}px`));
    ro.observe(dock.current);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const unlock = () => void audio.unlock();
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      unlock();
      const el = e.target as HTMLElement;
      if (e.code === "Space" && (el.tagName === "BUTTON" || el.tagName === "INPUT")) return;
      const tool = ({ KeyF: "fill", KeyV: "shake", Space: "piezo", KeyG: "torch", KeyP: "purge" } as const)[e.code as "KeyF"];
      if (tool) {
        e.preventDefault();
        bench.use(tool);
      }
      const i = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(e.code);
      if (i >= 0) world?.setPreset(PRESETS[i].id);
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", key);
    };
  }, [audio, bench, world]);

  const side = "panel panel-scroll absolute z-20 max-lg:inset-x-2 max-lg:top-14 max-lg:bottom-[calc(var(--dock-h,220px)+1rem)] lg:top-3 lg:bottom-3";
  return (
    <div ref={root} className="relative h-full w-full overflow-hidden">
      <div ref={host} className="absolute inset-0" />
      {error && (
        <div className="panel absolute left-1/2 top-1/2 z-30 w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 p-4">
          <h1 className="text-[18px] font-bold">Не удалось запустить WebGL</h1>
          <p className="mt-1 text-ink-2">Включите аппаратное ускорение в браузере и перезагрузите страницу. Ошибка: {error}</p>
        </div>
      )}

      <aside aria-label="Сборка двигателя" className={cn(side, "lg:left-3 lg:w-[264px]", sheet !== "build" && "max-lg:hidden")}>
        <h1 className="border-b border-line/70 px-3 pb-2 pt-2.5 text-[21px] font-bold leading-none max-lg:hidden">Банка Рейнста</h1>
        <BuildPanel bench={bench} />
      </aside>
      <aside aria-label="Приборы" className={cn(side, "lg:right-3 lg:w-[284px]", sheet !== "tools" && "max-lg:hidden")}>
        <Instruments bench={bench} />
      </aside>

      <nav aria-label="Камера" className="panel absolute left-1/2 top-2 z-10 flex -translate-x-1/2 items-center gap-1 p-1 max-lg:w-[calc(100%-1rem)] max-lg:justify-between lg:top-3">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" aria-pressed={preset === p.id} className="btn !min-h-8 !px-2.5 text-[14px] max-sm:!px-1.5" onClick={() => world?.setPreset(p.id)}>
            {p.name}
          </button>
        ))}
        <button
          type="button"
          className="btn !min-h-8 !px-2.5 text-[14px] max-sm:!px-1.5"
          aria-pressed={sound}
          onClick={() => {
            const v = !sound;
            setSound(v);
            audio.setVolume(v ? 0.7 : 0);
          }}
        >
          Звук
        </button>
        <span className="max-sm:hidden">
          <Fps world={world} />
        </span>
      </nav>

      <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 lg:bottom-3 lg:left-[288px] lg:right-[308px]">
        <div ref={dock} className="pointer-events-auto mx-auto max-w-[760px]">
          <div className="mb-2 flex gap-1.5 lg:hidden">
            {([["build", "Сборка"], ["tools", "Приборы"]] as const).map(([id, n]) => (
              <button key={id} type="button" aria-pressed={sheet === id} className="btn flex-1" onClick={() => setSheet(sheet === id ? null : id)}>
                {n}
              </button>
            ))}
          </div>
          <Dock bench={bench} />
        </div>
      </div>
    </div>
  );
}
