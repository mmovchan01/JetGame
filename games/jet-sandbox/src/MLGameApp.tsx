import "./ml-game.css";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ActionButton, DPad, type TouchState } from "./components/TouchControls";
import { Hud, snapshot, type HudData } from "./components/Hud";
import { Intro, Over, Pause, Title, Won, type Result } from "./components/Overlays";
import { chip } from "./game/audio";
import { botInput } from "./game/bot";
import { Game, MAX_HP, WORLD_H, WORLD_W, type Input } from "./game/engine";
import { render } from "./game/render";

type Phase = "title" | "intro" | "play" | "pause" | "won" | "over";

const SCREEN_H = 212;
const DEMO_LEVEL = 6;
const MOVE_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
};
const ACTION_KEYS = new Set(["Space", "Enter", "KeyE", "KeyJ"]);

const load = (k: string, d: number) => {
  try {
    return Number(localStorage.getItem("mlsim." + k)) || d;
  } catch {
    return d;
  }
};
const save = (k: string, v: number) => {
  try {
    localStorage.setItem("mlsim." + k, String(v));
  } catch {
    /* приватный режим: играем без сохранений */
  }
};

type Layout = { mode: "desk" | "portrait" | "landscape"; px: number };

function measure(touched: boolean): Layout {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const touch = touched || window.matchMedia("(pointer: coarse)").matches || w < 640;
  const mode = !touch ? "desk" : w > h ? "landscape" : "portrait";
  const fit =
    mode === "desk"
      ? Math.min((w - 48) / WORLD_W, (h - 136) / SCREEN_H)
      : mode === "portrait"
        ? Math.min((w - 8) / WORLD_W, (h - 270) / SCREEN_H)
        : Math.min((w - 312) / WORLD_W, (h - 8) / SCREEN_H);
  const dpr = window.devicePixelRatio || 1;
  const dev = Math.max(1, fit * dpr);
  const whole = Math.floor(dev);
  // Целый масштаб даёт ровные пиксели, но на мелких экранах важнее размер.
  return { mode, px: (whole / dev > 0.85 ? whole : dev) / dpr };
}

export default function App() {
  const [phase, setPhaseState] = useState<Phase>("title");
  const [level, setLevel] = useState(1);
  const [hud, setHud] = useState<HudData | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [best, setBest] = useState(() => load("best", 0));
  const [unlocked, setUnlocked] = useState(() => load("level", 1));
  const [muted, setMuted] = useState(() => load("muted", 0) === 1);
  const [touched, setTouched] = useState(false);
  const [layout, setLayout] = useState<Layout>(() => measure(false));

  const canvas = useRef<HTMLCanvasElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const game = useRef<Game | null>(null);
  const phaseRef = useRef<Phase>("title");
  const phaseAt = useRef(-1000);
  const keys = useRef(new Set<string>());
  const touch = useRef<TouchState>({ x: 0, y: 0, action: false });
  // Нажатие короче одного кадра всё равно должно сработать.
  const tapped = useRef(false);

  const setPhase = useCallback((p: Phase) => {
    phaseRef.current = p;
    phaseAt.current = performance.now();
    keys.current.clear();
    tapped.current = false;
    if (p === "play") (document.activeElement as HTMLElement | null)?.blur();
    setPhaseState(p);
  }, []);

  const prepare = useCallback(
    (lvl: number, score: number, hp: number) => {
      chip.unlock();
      const g = new Game(lvl, score, hp);
      game.current = g;
      setLevel(lvl);
      setHud(snapshot(g));
      setPhase("intro");
    },
    [setPhase],
  );

  const pause = useCallback(() => {
    if (phaseRef.current === "play") setPhase("pause");
    else if (phaseRef.current === "pause") setPhase("play");
  }, [setPhase]);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);
  useEffect(() => {
    chip.setMuted(muted);
    save("muted", muted ? 1 : 0);
  }, [muted]);

  const pressPrimary = useCallback(() => {
    if (phaseRef.current === "play") {
      tapped.current = true;
      return;
    }
    if (performance.now() - phaseAt.current < 450) return;
    screen.current?.querySelector<HTMLButtonElement>("[data-primary]")?.click();
  }, []);

  useLayoutEffect(() => {
    const fit = () => setLayout(measure(touched));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [touched]);

  useEffect(() => {
    const onTouch = () => setTouched(true);
    window.addEventListener("touchstart", onTouch, { passive: true, once: true });
    return () => window.removeEventListener("touchstart", onTouch);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const onButton = document.activeElement instanceof HTMLButtonElement;
      if (e.code === "KeyM" && !e.repeat) return toggleMute();
      if ((e.code === "Escape" || e.code === "KeyP") && !e.repeat) return pause();
      if (phaseRef.current === "play") {
        if (onButton && e.code === "Enter") return;
        if (e.code in MOVE_KEYS || ACTION_KEYS.has(e.code)) {
          e.preventDefault();
          keys.current.add(e.code);
          if (ACTION_KEYS.has(e.code) && !e.repeat) tapped.current = true;
        }
        return;
      }
      if (e.code === "Space" || e.code === "Enter") {
        // Зажатая с уровня клавиша не должна проскочить экран итогов.
        if (e.repeat || performance.now() - phaseAt.current < 450) e.preventDefault();
        else if (!onButton) {
          e.preventDefault();
          pressPrimary();
        }
      } else if (e.code in MOVE_KEYS && screen.current) {
        e.preventDefault();
        const list = [...screen.current.querySelectorAll<HTMLButtonElement>(".btn")];
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        const [x, y] = MOVE_KEYS[e.code];
        list[(i + x + y + list.length) % list.length]?.focus();
      }
    };
    const up = (e: KeyboardEvent) => {
      keys.current.delete(e.code);
      if (phaseRef.current === "play" && e.code === "Space") e.preventDefault();
    };
    const leave = () => {
      keys.current.clear();
      if (phaseRef.current === "play") setPhase("pause");
    };
    const hide = () => document.hidden && leave();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", leave);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", leave);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [pause, pressPrimary, setPhase, toggleMute]);

  useEffect(() => {
    void document.fonts.load('8px "Press Start 2P"', "АБВ ABC 123");
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ctx = canvas.current!.getContext("2d")!;
    let demo = new Game(DEMO_LEVEL);
    let last = performance.now();
    let acc = 0;
    let hudAt = 0;
    let raf = 0;
    const STEP = 1 / 60;

    const finish = (g: Game) => {
      const won = g.status === "won";
      const bonus = won ? g.cfg.n * 100 + g.hp * 200 : 0;
      g.score += bonus;
      const old = load("best", 0);
      const record = g.score > old;
      if (record) {
        save("best", g.score);
        setBest(g.score);
      }
      if (won && g.cfg.n + 1 > load("level", 1)) {
        save("level", g.cfg.n + 1);
        setUnlocked(g.cfg.n + 1);
      }
      setResult({ level: g.cfg.n, rank: g.cfg.rank, score: g.score, bonus, bestCombo: g.bestCombo, squashed: g.squashed, done: g.done, record });
      setHud(snapshot(g));
      chip.jingle(won);
      setPhase(won ? "won" : "over");
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      acc += Math.min(0.1, (now - last) / 1000);
      last = now;
      const ph = phaseRef.current;
      const g = ph === "title" ? demo : game.current;
      while (acc >= STEP) {
        acc -= STEP;
        if (ph === "title") {
          demo.update(STEP, botInput(demo));
          demo.sfx.length = 0;
          if (demo.status !== "play") {
            demo = new Game(DEMO_LEVEL);
            break;
          }
        } else if (ph === "play" && g && g.status === "play") {
          const input: Input = { x: touch.current.x, y: touch.current.y, action: touch.current.action || tapped.current };
          tapped.current = false;
          for (const k of keys.current) {
            const m = MOVE_KEYS[k];
            if (m) {
              input.x += m[0];
              input.y += m[1];
            } else input.action = true;
          }
          g.update(STEP, input);
          for (const s of g.sfx) chip.play(s);
          g.sfx.length = 0;
        }
      }
      if (!g) return;
      if (ph === "play") {
        chip.music(g.cfg.n);
        if (now - hudAt > 80) {
          hudAt = now;
          setHud(snapshot(g));
        }
        if (g.status !== "play") finish(g);
      }
      render(ctx, g, { arrow: ph === "play" && g.cfg.n === 1, calm, demo: ph === "title" });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [setPhase]);

  const quit = () => setPhase("title");
  const canPause = phase === "play" || phase === "pause";

  return (
    <div className="shell" data-mode={layout.mode} style={{ "--px": layout.px + "px" } as React.CSSProperties}>
      <main className="screen" ref={screen} data-phase={phase}>
        {hud && phase !== "title" && <Hud d={hud} />}
        <canvas ref={canvas} width={WORLD_W} height={WORLD_H} role="img" aria-label="Офис ML-команды, вид сверху" />
        {hud && phase !== "title" && (
          <p className="hint" data-on={hud.hint.active}>
            {hud.hint.text}
          </p>
        )}
        {phase === "title" && <Title best={best} unlocked={unlocked} onStart={(l) => prepare(l, 0, MAX_HP)} />}
        {phase === "intro" && <Intro level={level} onStart={() => setPhase("play")} />}
        {phase === "pause" && <Pause onResume={() => setPhase("play")} onQuit={quit} />}
        {phase === "won" && result && (
          <Won r={result} onNext={() => prepare(result.level + 1, result.score, Math.min(MAX_HP, (game.current?.hp ?? 2) + 1))} />
        )}
        {phase === "over" && result && (
          <Over r={result} onRetry={() => prepare(result.level, 0, MAX_HP)} onRestart={() => prepare(1, 0, MAX_HP)} />
        )}
      </main>

      <button type="button" className="sys sys-pause" onClick={pause} disabled={!canPause}>
        {phase === "pause" ? "ИГРАТЬ" : "ПАУЗА"}
      </button>
      <button type="button" className="sys sys-sound" onClick={toggleMute} aria-pressed={!muted}>
        ЗВУК {muted ? "ВЫКЛ" : "ВКЛ"}
      </button>

      {layout.mode === "desk" ? (
        <p className="keys">
          <span>
            <kbd>WASD</kbd> или <kbd>СТРЕЛКИ</kbd> ходить
          </span>
          <span>
            <kbd>ПРОБЕЛ</kbd> действие
          </span>
        </p>
      ) : (
        <>
          <DPad touch={touch} />
          <ActionButton touch={touch} onPress={pressPrimary} />
        </>
      )}
    </div>
  );
}
