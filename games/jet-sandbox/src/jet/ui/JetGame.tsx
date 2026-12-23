import "./jet.css";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { GOALS, load, loadJournal, save } from "../goals";
import { FUELS, VESSELS } from "../sim/data";
import type { JarConfig } from "../sim/jar";
import { type Mode, type Quality, type Run, type Snapshot, type Tone, type View, World } from "../world";
import * as I from "./Icons";
import { Instruments } from "./Instruments";
import { JarBuild, PipeBuild, TurboBuild } from "./Panels";

const DEFAULT_CFG: JarConfig = { vessel: "j05", hole: 0.012, tube: 0, diffuser: false, drip: false, bath: false, fuel: "methanol" };
const SPEEDS = [1, 0.2, 0.05, 0.01];
const MODES: [Mode, string, string][] = [
  ["jar", "Банка", "пульсирующий"],
  ["pipe", "Труба", "бесклапанный"],
  ["turbo", "Турбина", "турбореактивный"],
];

const loadCfg = (): JarConfig => {
  const c = { ...DEFAULT_CFG, ...load<Partial<JarConfig>>("cfg", {}) };
  if (!(c.vessel in VESSELS) || !(c.fuel in FUELS)) return DEFAULT_CFG;
  return c;
};

const autoQuality = (): Quality => (window.matchMedia("(pointer: coarse)").matches ? "medium" : "high");

function Action(p: { icon: ReactNode; label: string; k?: string; onClick: () => void; disabled?: boolean; next?: boolean; on?: boolean; danger?: boolean }) {
  return (
    <button type="button" className="act" data-next={p.next || undefined} data-danger={p.danger || undefined} aria-pressed={p.on} disabled={p.disabled} onClick={p.onClick}>
      {p.icon}
      <span>{p.label}</span>
      {p.k && <kbd>{p.k}</kbd>}
    </button>
  );
}

export default function JetGame() {
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<World | null>(null);
  const top = useRef<HTMLElement>(null);
  const left = useRef<HTMLElement>(null);
  const right = useRef<HTMLElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState(false);
  const [s, setS] = useState<Snapshot | null>(null);
  const [started, setStarted] = useState(false);
  const [view, setView] = useState<View>({ xray: false, thermal: false, dark: false, speed: 1, paused: false });
  const [muted, setMuted] = useState(() => load("muted", false));
  const [quality, setQuality] = useState<Quality>(() => load("quality", autoQuality()));
  const [done, setDone] = useState<string[]>(() => load<string[]>("goals", []));
  const [journal, setJournal] = useState<Run[]>(loadJournal);
  const [drawer, setDrawer] = useState<"goals" | "help" | null>(null);
  const [sheet, setSheet] = useState<"build" | "gauges" | null>(null);
  const [msg, setMsg] = useState<{ text: string; tone: Tone; id: number }>({ text: "Налейте топливо в банку: кнопка «Налить» или клик по бутылке.", tone: "info", id: 0 });
  const [toast, setToast] = useState<string | null>(null);
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const [compact, setCompact] = useState(() => window.innerWidth < 900);
  const doneRef = useRef(new Set(done));
  const qualityRef = useRef(quality);

  const say = useCallback((text: string, tone: Tone) => setMsg((m) => ({ text, tone, id: m.id + 1 })), []);

  // ---------- создание мира ----------
  useEffect(() => {
    let cancelled = false;
    let w: World | null = null;
    const fonts = ["400 20px 'IBM Plex Sans'", "600 20px 'IBM Plex Sans'", "600 20px 'IBM Plex Mono'"].map((f) => document.fonts.load(f, "АБВ abc 123").catch(() => []));
    const timeout = new Promise((r) => setTimeout(r, 1500));
    void Promise.race([Promise.all(fonts), timeout]).then(() => {
      // даём браузеру нарисовать экран загрузки до тяжёлой сборки сцены
      setTimeout(() => {
        if (cancelled || !host.current) return;
        try {
          w = new World(
            host.current,
            {
              message: say,
              snapshot: setS,
              hover: (label, x, y) => setHover(label ? { label, x, y } : null),
              quality: (q) => {
                qualityRef.current = q;
                setQuality(q);
              },
              run: (r) =>
                setJournal((j) => {
                  const next = [{ ...r, id: Date.now() }, ...j].slice(0, 8);
                  save("journal", next);
                  return next;
                }),
              achieve: (id) => {
                if (doneRef.current.has(id)) return;
                doneRef.current.add(id);
                const list = [...doneRef.current];
                save("goals", list);
                setDone(list);
                setToast(GOALS.find((g) => g.id === id)?.title ?? id);
                w?.sound.chime();
              },
              action: (a) => window.dispatchEvent(new CustomEvent("jet-action", { detail: a })),
            },
            qualityRef.current,
            loadCfg(),
          );
        } catch (e) {
          console.error(e);
          setError(true);
          return;
        }
        w.startDemo();
        world.current = w;
        setReady(true);
      }, 30);
    });
    return () => {
      cancelled = true;
      w?.dispose();
      world.current = null;
    };
  }, [say]);

  useEffect(() => {
    const w = world.current;
    if (!w || !started) return;
    w.view = view;
  }, [view, started]);

  useEffect(() => {
    world.current?.sound.setMuted(muted);
    save("muted", muted);
  }, [muted, ready]);

  useEffect(() => {
    if (qualityRef.current === quality) return;
    qualityRef.current = quality;
    world.current?.setQuality(quality);
    save("quality", quality);
  }, [quality]);

  const cfgKey = s ? JSON.stringify(s.cfg) : "";
  useEffect(() => {
    if (started && cfgKey) save("cfg", JSON.parse(cfgKey));
  }, [cfgKey, started]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onResize = () => setCompact(window.innerWidth < 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // ---------- отступы камеры под панели ----------
  useLayoutEffect(() => {
    if (!ready) return;
    const update = () => {
      const w = world.current;
      if (!w) return;
      if (!started) return w.setInsets(0, 0, 0, compact ? window.innerHeight * 0.3 : 0);
      const h = (el: HTMLElement | null) => el?.offsetHeight ?? 0;
      const wd = (el: HTMLElement | null) => el?.offsetWidth ?? 0;
      w.setInsets(compact ? 0 : wd(left.current), compact ? 0 : wd(right.current), h(top.current), h(dock.current));
    };
    update();
    const ro = new ResizeObserver(update);
    for (const el of [top.current, left.current, right.current, dock.current]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [ready, started, compact, sheet]);

  const enter = () => {
    const w = world.current;
    if (!w) return;
    w.sound.unlock();
    w.sound.setMuted(muted);
    w.endDemo();
    w.sound.ui();
    setStarted(true);
  };

  // ---------- действия ----------
  const act = useCallback(
    (a: string) => {
      const w = world.current;
      if (!w) return;
      w.sound.unlock();
      if (a === "spark") w.pipeControl({ spark: !w.pipe.spark });
      else if (a === "blower") w.pipeControl({ blower: !w.pipe.blower });
      else if (a === "pipeStop") w.pipeControl({ stop: true });
      else if (a === "pipeHelp") say("Газ регулируется ползунком «Вентиль пропана».", "info");
      else if (a === "ecu") {
        if (w.turbo.stage === "off" && !w.turbo.lit) w.turboControl({ auto: true });
        else w.turboControl({ stop: true });
      } else if (a === "jar") {
        if (w.jar.running) say("Горячо! Чтобы погасить, накройте отверстие колпачком.", "warn");
        else w.act("shake");
      } else w.act(a);
    },
    [say],
  );

  useEffect(() => {
    const on = (e: Event) => act((e as CustomEvent<string>).detail);
    window.addEventListener("jet-action", on);
    return () => window.removeEventListener("jet-action", on);
  }, [act]);

  const setMode = useCallback(
    (m: Mode) => {
      const w = world.current;
      if (!w || w.mode === m) return;
      w.setMode(m);
      setView((v) => ({ ...v, xray: false }));
      say(
        m === "jar"
          ? "Пульсирующий двигатель из банки. Налейте топливо."
          : m === "pipe"
            ? "Бесклапанный двигатель: включите продувку и искру, затем дайте газ."
            : "Микротурбина. Нажмите «Автозапуск» или выключите ECU и запускайте вручную.",
        "info",
      );
    },
    [say],
  );

  const toggle = useCallback((k: "xray" | "thermal" | "dark" | "paused") => {
    world.current?.sound.ui();
    setView((v) => ({ ...v, [k]: !v[k], ...(k === "xray" && !v.xray ? { thermal: false } : {}), ...(k === "thermal" && !v.thermal ? { xray: false } : {}) }));
  }, []);

  const closeUp = useRef(false);
  const zoomHole = useCallback(() => {
    closeUp.current = !closeUp.current;
    if (closeUp.current) world.current?.focusHole();
    else world.current?.focusReset();
  }, []);

  // ---------- клавиатура ----------
  useEffect(() => {
    if (!started) return;
    const down = (e: KeyboardEvent) => {
      const w = world.current;
      if (!w || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement).tagName;
      const onRange = tag === "INPUT" && (e.target as HTMLInputElement).type === "range";
      const c = e.code;
      if (onRange && c.startsWith("Arrow")) return;
      if (c === "Escape") return setDrawer(null);
      if (c.startsWith("Arrow")) {
        e.preventDefault();
        w.orbit(c === "ArrowLeft" ? -0.09 : c === "ArrowRight" ? 0.09 : 0, c === "ArrowUp" ? -0.07 : c === "ArrowDown" ? 0.07 : 0, 1);
        return;
      }
      if (c === "Equal" || c === "NumpadAdd") return w.orbit(0, 0, 0.9);
      if (c === "Minus" || c === "NumpadSubtract") return w.orbit(0, 0, 1.11);
      if (c === "KeyW" || c === "KeyS") {
        const d = c === "KeyW" ? 0.05 : -0.05;
        if (w.mode === "pipe") w.pipeControl({ gas: Math.max(0, Math.min(1, w.pipe.gas + d)) });
        if (w.mode === "turbo") w.turboControl({ throttle: Math.max(0, Math.min(1, w.turbo.throttle + d)) });
        return;
      }
      if (e.repeat) return;
      if (c === "KeyX") return toggle("xray");
      if (c === "KeyT") return toggle("thermal");
      if (c === "KeyL") return toggle("dark");
      if (c === "KeyP") return toggle("paused");
      if (c === "KeyM") return setMuted((m) => !m);
      if (c === "KeyC") return zoomHole();
      if (c === "KeyH") return setDrawer((d) => (d === "help" ? null : "help"));
      if (c === "BracketLeft" || c === "BracketRight") {
        return setView((v) => {
          const i = SPEEDS.indexOf(v.speed) + (c === "BracketLeft" ? 1 : -1);
          return { ...v, speed: SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i))], paused: false };
        });
      }
      // кнопка и флажок, выбранные клавишей Tab, сами обрабатывают пробел и Enter
      const onCheck = tag === "INPUT" && (e.target as HTMLInputElement).type === "checkbox";
      if ((tag === "BUTTON" || onCheck) && (c === "Space" || c === "Enter")) return;
      if (w.mode === "jar") {
        const map: Record<string, string> = { Digit1: "pour", Digit2: "shake", Digit3: "ignite", Space: "ignite", Digit4: "cover", Digit5: "air", Digit6: "splash", KeyR: "new", KeyF: "ext" };
        if (map[c]) {
          e.preventDefault();
          act(map[c]);
        }
      } else if (w.mode === "pipe") {
        const map: Record<string, string> = { Digit1: "blower", Digit2: "spark", Digit3: "pipeStop", Space: "spark" };
        if (map[c]) {
          e.preventDefault();
          act(map[c]);
        }
      } else {
        const t = w.turbo;
        if (c === "Space") {
          e.preventDefault();
          act("ecu");
        } else if (c === "KeyA") w.turboControl({ ab: !t.afterburner });
        else if (c === "Digit1") w.turboControl({ starter: !t.starter });
        else if (c === "Digit2") w.turboControl({ glow: !t.glow });
        else if (c === "Digit3") w.turboControl({ valve: !t.valve });
        else if (c === "KeyR") w.newTurbo();
      }
    };
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [started, act, toggle, zoomHole]);

  // после клика мышью или касания фокус не должен «залипать» на кнопке, иначе пробел нажимал бы её снова
  useEffect(() => {
    const up = (e: PointerEvent) => {
      const b = (e.target as HTMLElement).closest?.("button, label");
      if (b) setTimeout(() => (document.activeElement as HTMLElement | null)?.blur(), 0);
    };
    window.addEventListener("pointerup", up);
    return () => window.removeEventListener("pointerup", up);
  }, []);

  useEffect(() => {
    const hide = () => {
      const c = world.current?.sound.ctx;
      if (!c) return;
      if (document.hidden) void c.suspend();
      else void c.resume();
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  // ---------- разметка ----------
  const jar = s?.jar;
  let next: string | null = null;
  if (s && s.mode === "jar" && !s.busy && jar) {
    if (jar.broken || !jar.lidOn) next = "new";
    else if (!jar.running) next = jar.ml < 0.1 ? "pour" : jar.mixture < FUELS[s.cfg.fuel].lfl ? "shake" : "ignite";
  }

  const actions = () => {
    const w = world.current!;
    if (!s) return null;
    if (s.mode === "jar") {
      const locked = s.busy;
      const run = s.jar.running;
      const dead = s.jar.broken || !s.jar.lidOn;
      return (
        <>
          <Action icon={<I.IconDrop />} label="Налить" k="1" next={next === "pour"} disabled={locked || run || dead} onClick={() => act("pour")} />
          <Action icon={<I.IconShake />} label="Взболтать" k="2" next={next === "shake"} disabled={locked || run || dead} onClick={() => act("shake")} />
          <Action icon={<I.IconFlame />} label="Поджечь" k="3" next={next === "ignite"} disabled={locked || run || dead} onClick={() => act("ignite")} />
          <Action icon={<I.IconCap />} label="Накрыть" k="4" disabled={locked || s.jar.broken} onClick={() => act("cover")} />
          <Action icon={<I.IconWind />} label="Проветрить" k="5" disabled={locked || run || dead} onClick={() => act("air")} />
          <Action icon={<I.IconWater />} label="Облить" k="6" disabled={locked || s.jar.broken} onClick={() => act("splash")} />
          <Action icon={<I.IconNew />} label="Новая банка" k="R" next={next === "new"} onClick={() => act("new")} />
          {s.spill && <Action icon={<I.IconExt />} label="Огнетушитель" k="F" danger onClick={() => act("ext")} />}
        </>
      );
    }
    if (s.mode === "pipe") {
      const p = s.pipe;
      return (
        <>
          <Action icon={<I.IconFan />} label="Продувка" k="1" on={p.blower} next={!p.running && !p.blower} onClick={() => act("blower")} />
          <Action icon={<I.IconSpark />} label="Искра" k="2" on={p.spark} next={!p.running && !p.spark} onClick={() => act("spark")} />
          <Action icon={<I.IconStop />} label="Стоп" k="3" onClick={() => act("pipeStop")} />
        </>
      );
    }
    const t = s.turbo;
    return (
      <>
        {t.ecu ? (
          <Action icon={<I.IconPower />} label="Автозапуск" k="Пробел" disabled={t.destroyed || t.stage !== "off"} next={t.stage === "off" && !t.destroyed} onClick={() => w.turboControl({ auto: true })} />
        ) : (
          <>
            <Action icon={<I.IconFan />} label="Стартер" k="1" on={t.starter} onClick={() => w.turboControl({ starter: !t.starter })} />
            <Action icon={<I.IconSpark />} label="Свеча" k="2" on={t.glow} onClick={() => w.turboControl({ glow: !t.glow })} />
            <Action icon={<I.IconDrop />} label="Клапан" k="3" on={t.valve} onClick={() => w.turboControl({ valve: !t.valve })} />
          </>
        )}
        <Action icon={<I.IconStop />} label="Стоп" disabled={t.destroyed} onClick={() => w.turboControl({ stop: true })} />
        <Action icon={<I.IconFlame />} label="Форсаж" k="A" on={t.ab} disabled={t.destroyed} onClick={() => w.turboControl({ ab: !t.ab })} />
        {t.destroyed && <Action icon={<I.IconNew />} label="Новый двигатель" k="R" next onClick={() => w.newTurbo()} />}
      </>
    );
  };

  const build = s && world.current && (s.mode === "jar" ? <JarBuild s={s} world={world.current} /> : s.mode === "pipe" ? <PipeBuild s={s} world={world.current} /> : <TurboBuild s={s} world={world.current} />);
  const gauges = s && <Instruments s={s} world={world} />;

  return (
    <div className="jet" data-compact={compact} data-thermal={view.thermal}>
      <div className="stage3d" ref={host} />

      {!ready && !error && <p className="loading">Открываем мастерскую…</p>}
      {error && <p className="loading">Не получилось запустить 3D. Нужен браузер с поддержкой WebGL 2.</p>}

      {ready && !started && (
        <div className="title">
          <div className="title-head">
            <p>песочница реактивных двигателей</p>
            <h1>Реактивная мастерская</h1>
          </div>
          <div className="title-foot">
            <p>От банки из-под варенья до микротурбины в разрезе. Физика горения, настоящий звук пульсаций, замедление и тепловизор.</p>
            <button type="button" className="cta" onClick={enter} autoFocus>
              Войти в мастерскую
            </button>
            <small>Это симулятор. Не повторяйте опыты с банкой дома: стекло лопается, а пламя спирта почти не видно.</small>
          </div>
        </div>
      )}

      {ready && started && s && (
        <>
          <header className="top" ref={top}>
            <nav className="modes" aria-label="Двигатель">
              {MODES.map(([id, name, sub]) => (
                <button key={id} type="button" aria-pressed={s.mode === id} onClick={() => setMode(id)}>
                  <b>{name}</b>
                  <span>{sub}</span>
                </button>
              ))}
            </nav>
            <div className="tools">
              <button type="button" className="tool" aria-pressed={view.xray} onClick={() => toggle("xray")} title="Рентген (X)">
                <I.IconXray />
                <span>Рентген</span>
              </button>
              <button type="button" className="tool" aria-pressed={view.thermal} onClick={() => toggle("thermal")} title="Тепловизор (T)">
                <I.IconThermal />
                <span>Тепловизор</span>
              </button>
              <button type="button" className="tool" aria-pressed={view.dark} onClick={() => toggle("dark")} title="Выключить свет (L)">
                <I.IconMoon />
                <span>Темнота</span>
              </button>
              {s.mode === "jar" && (
                <button type="button" className="tool" onClick={zoomHole} title="Крупный план отверстия (C)">
                  <I.IconZoom />
                  <span>Крупно</span>
                </button>
              )}
              <div className="speed" role="group" aria-label="Скорость времени">
                {SPEEDS.map((v) => (
                  <button key={v} type="button" aria-pressed={view.speed === v && !view.paused} onClick={() => setView((x) => ({ ...x, speed: v, paused: false }))}>
                    {String(v).replace(".", ",")}×
                  </button>
                ))}
                <button type="button" aria-pressed={view.paused} onClick={() => toggle("paused")} aria-label="Пауза (P)">
                  <I.IconPause paused={view.paused} />
                </button>
              </div>
              <button type="button" className="tool icon" aria-pressed={!muted} onClick={() => setMuted((m) => !m)} title="Звук (M)" aria-label="Звук">
                <I.IconSound off={muted} />
              </button>
              <button type="button" className="tool icon" aria-pressed={drawer === "goals"} onClick={() => setDrawer((d) => (d === "goals" ? null : "goals"))} title="Задания и журнал" aria-label="Задания и журнал">
                <I.IconFlag />
                <em>
                  {done.length}/{GOALS.length}
                </em>
              </button>
              <button type="button" className="tool icon" aria-pressed={drawer === "help"} onClick={() => setDrawer((d) => (d === "help" ? null : "help"))} title="Помощь (H)" aria-label="Помощь">
                <I.IconHelp />
              </button>
            </div>
          </header>

          {!compact && (
            <>
              <aside className="panel left" ref={left} aria-label="Сборка">
                <h2>{s.mode === "jar" ? "Сборка" : s.mode === "pipe" ? "Двигатель Локвуда" : "Турбореактивный"}</h2>
                {build}
              </aside>
              <aside className="panel right" ref={right} aria-label="Приборы">
                <h2>Приборы</h2>
                {gauges}
              </aside>
            </>
          )}

          <div className="dock" ref={dock}>
            <p className="msg" data-tone={msg.tone} key={msg.id} role="status">
              {msg.text}
            </p>
            <div className="actions">{actions()}</div>
            {compact && (
              <>
                <div className="tabs">
                  <button type="button" aria-pressed={sheet === "build"} onClick={() => setSheet((v) => (v === "build" ? null : "build"))}>
                    Сборка
                  </button>
                  <button type="button" aria-pressed={sheet === "gauges"} onClick={() => setSheet((v) => (v === "gauges" ? null : "gauges"))}>
                    Приборы
                  </button>
                </div>
                {sheet && <div className="panel sheet">{sheet === "build" ? build : gauges}</div>}
              </>
            )}
          </div>

          {drawer && (
            <div className="drawer" role="dialog" aria-label={drawer === "goals" ? "Задания" : "Помощь"}>
              <button type="button" className="close" onClick={() => setDrawer(null)} aria-label="Закрыть">
                <I.IconClose />
              </button>
              {drawer === "goals" ? (
                <>
                  <h2>Задания</h2>
                  {(["Банка", "Труба", "Турбина"] as const).map((g) => (
                    <section key={g}>
                      <h3>{g}</h3>
                      <ul className="goals">
                        {GOALS.filter((x) => x.group === g).map((x) => (
                          <li key={x.id} data-done={done.includes(x.id)}>
                            <b>{x.title}</b>
                            <span>{x.hint}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                  <h2>Журнал испытаний</h2>
                  {journal.length === 0 ? (
                    <p className="note">Здесь появятся ваши запуски банки: параметры, время работы, частота и тяга.</p>
                  ) : (
                    <table>
                      <thead>
                        <tr>
                          <th>Банка</th>
                          <th>Дырка</th>
                          <th>Топливо</th>
                          <th>Время</th>
                          <th>Гц</th>
                          <th>Тяга</th>
                        </tr>
                      </thead>
                      <tbody>
                        {journal.map((r) => (
                          <tr key={r.id}>
                            <td>
                              {r.vessel}
                              {r.tube ? ` + ${r.tube} см` : ""}
                            </td>
                            <td>{r.hole} мм</td>
                            <td>{r.fuel}</td>
                            <td>{r.time.toFixed(1)} с</td>
                            <td>{r.freq.toFixed(0)}</td>
                            <td>{r.thrust.toFixed(0)} гс</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </>
              ) : (
                <>
                  <h2>Как дышит банка</h2>
                  <ol className="cycle">
                    <li>
                      <b>Вспышка.</b> Пары спирта с воздухом загораются, давление подскакивает.
                    </li>
                    <li>
                      <b>Выхлоп.</b> Горячий газ вылетает через отверстие. Это и есть реактивная тяга.
                    </li>
                    <li>
                      <b>Вдох.</b> Газ по инерции вылетает «с запасом» и остывает, в банке возникает разрежение, снаружи врывается свежий воздух.
                    </li>
                    <li>
                      <b>Смешение.</b> Воздух перемешивается с парами и поджигается от остатков пламени. Всё повторяется 10–30 раз в секунду.
                    </li>
                  </ol>
                  <p className="note">Замедлите время до 0,05× и включите рентген: синие молекулы — воздух, зелёные — пары топлива, оранжевые — горячие продукты.</p>
                  <h2>Управление</h2>
                  <dl className="keys">
                    {[
                      ["Мышь / палец", "крутить камеру, колесо или щипок — приблизить"],
                      ["Клик по предмету", "бутылка, зажигалка, колпачок, банка"],
                      ["Стрелки, + −", "камера"],
                      ["1–6", "налить, взболтать, поджечь, накрыть, проветрить, облить"],
                      ["Пробел", "поджечь / искра / автозапуск"],
                      ["R, F", "новая банка, огнетушитель"],
                      ["W, S", "газ трубы и турбины"],
                      ["X, T, L, C", "рентген, тепловизор, свет, крупный план"],
                      ["[ ] и P", "замедление и пауза"],
                      ["M, H", "звук, помощь"],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <h2>Графика</h2>
                  <div className="quality">
                    {(
                      [
                        ["low", "Лёгкая"],
                        ["medium", "Средняя"],
                        ["high", "Максимум"],
                      ] as const
                    ).map(([q, name]) => (
                      <button key={q} type="button" aria-pressed={quality === q} onClick={() => setQuality(q)}>
                        {name}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {view.thermal && <p className="thermal-note">ИК-камера · автошкала · стекло для неё непрозрачно</p>}
          {(view.paused || view.speed < 1) && <p className="slow">{view.paused ? "Пауза" : `Замедление ${String(view.speed).replace(".", ",")}×`}</p>}
          {toast && (
            <p className="toast" role="status">
              <span>Задание выполнено</span>
              {toast}
            </p>
          )}
          {hover && (
            <p className="tip" style={{ left: hover.x + 14, top: hover.y + 12 }}>
              {hover.label}
            </p>
          )}
        </>
      )}
    </div>
  );
}
