import { useCallback, useEffect, useRef, useState } from 'react';
import { LEVELS, levelById, type LevelDef } from './game/engines';
import { Session } from './game/session';
import { Workshop } from './three/workshop';
import { audio } from './sim/audio';
import { heatTint } from './sim/core';
import { Cutaway, Hud, Modal, Theory } from './ui/ui';
import type { PulseJetSnapshot } from './sim/pulsejet';
import type { TurbineSnapshot } from './sim/turbine';

const SAVE_KEY = 'jew.done';

function loadDone(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(SAVE_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [levelId, setLevelId] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState(loadDone);

  const finish = useCallback((id: number) => {
    setDone((d) => {
      if (d.includes(id)) return d;
      const next = [...d, id];
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(next)); } catch { /* приватный режим */ }
      return next;
    });
  }, []);

  if (levelId === null) return <Menu done={done} onPick={(id) => { audio.resume(); setLevelId(id); }} />;
  return (
    <Game
      key={`${levelId}-${attempt}`}
      level={levelById(levelId)}
      onBack={() => setLevelId(null)}
      onRetry={() => setAttempt((a) => a + 1)}
      onComplete={finish}
      onNext={setLevelId}
    />
  );
}

function Menu({ done, onPick }: { done: number[]; onPick: (id: number) => void }) {
  return (
    <div className="min-h-screen bg-[#0d0f13] px-6 py-10 text-slate-200">
      <div className="mx-auto max-w-3xl">
        <h1 className="text-3xl font-semibold text-amber-100">Jet Engine Workshop</h1>
        <p className="mt-2 text-slate-400">
          Соберите двигатель в гараже, поставьте на стенд и запустите. Управление: мышь и WASD или кнопки на экране.
        </p>
        <div className="mt-6 space-y-3">
          {LEVELS.map((l) => (
            <button key={l.id} onClick={() => onPick(l.id)}
              className="block w-full rounded-xl border border-white/10 bg-white/5 p-4 text-left hover:border-amber-400/70">
              <div className="font-semibold text-amber-50">{l.title} {done.includes(l.id) && <span className="text-emerald-400">✓ пройден</span>}</div>
              <div className="mt-1 text-sm text-slate-400">{l.subtitle}</div>
            </button>
          ))}
        </div>
        <p className="mt-6 text-xs text-slate-500">
          Это упрощённая игровая модель, а не инструкция: не повторяйте опыты с банками и газом.
        </p>
      </div>
    </div>
  );
}

function Game({ level, onBack, onRetry, onComplete, onNext }: {
  level: LevelDef;
  onBack: () => void;
  onRetry: () => void;
  onComplete: (id: number) => void;
  onNext: (id: number) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const session = useRef<Session>(null as unknown as Session);
  if (!session.current) session.current = new Session(level);
  const shop = useRef<Workshop | null>(null);
  const paused = useRef(false);
  const [, setTick] = useState(0);
  const [snap, setSnap] = useState<{ pj: PulseJetSnapshot | null; tb: TurbineSnapshot | null }>({ pj: null, tb: null });
  const [prompt, setPrompt] = useState<string | null>(null);
  const [showCut, setShowCut] = useState(false);
  const [journal, setJournal] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);
  const [won, setWon] = useState<'no' | 'show' | 'closed'>('no');
  const [webglError, setWebglError] = useState(false);
  paused.current = journal || failure !== null || won === 'show';

  const refresh = () => setTick((t) => t + 1);

  const partName = (id: string) => level.parts.find((p) => p.id === id)?.name ?? id;

  const take = (id: string) => {
    if (!session.current.take(id)) return;
    shop.current?.removePart(id);
    audio.click('pick');
    refresh();
  };

  const mount = () => {
    const s = session.current;
    if (!s.mount()) return;
    audio.click('place');
    if (s.assembled) shop.current?.buildEngine(level, s.mounted);
    refresh();
  };

  const toStand = () => {
    const s = session.current;
    if (!s.assembled || s.onStand) return;
    s.onStand = true;
    shop.current?.setEngineOnStand(true);
    shop.current?.viewStand();
    audio.click('place');
    refresh();
  };

  const fuel = (cmd: number) => { session.current.setFuel(cmd); audio.click('switch'); refresh(); };
  const spark = () => { session.current.spark(); audio.click('spark'); };
  const starter = () => { session.current.toggleStarter(); audio.click('switch'); refresh(); };
  const bleed = () => { session.current.toggleBleed(); audio.click('switch'); refresh(); };

  /** Действие по клавише E над объектом под прицелом */
  const interact = () => {
    const it = shop.current?.pick();
    const s = session.current;
    if (!it) return;
    if (it.id.startsWith('part:')) take(it.id.slice(5));
    else if (it.id === 'jig') mount();
    else if (it.id === 'stand') toStand();
    else if (it.id === 'ignition') spark();
    else if (it.id === 'fuel') fuel(s.fuelCmd >= 1 ? 0 : Math.round((s.fuelCmd + 0.2) * 5) / 5);
    else if (it.id === 'throttle') starter();
    else if (it.id === 'bleed') bleed();
  };

  const describe = (id: string, label: string) => {
    const s = session.current;
    if (id.startsWith('part:')) return s.carried ? 'Руки заняты' : `взять: ${label}`;
    if (id === 'jig') return s.carried ? `установить: ${partName(s.carried)}` : 'кондуктор для сборки';
    if (id === 'stand') return s.onStand ? 'двигатель на стенде' : s.assembled ? 'поставить двигатель на стенд' : 'сначала соберите двигатель';
    if (id === 'ignition') return 'дать искру';
    if (id === 'fuel') return 'прибавить подачу топлива';
    if (id === 'throttle') return 'стартер';
    return 'сброс воздуха';
  };

  const actions = useRef({ interact, spark, fuel, starter, bleed });
  actions.current = { interact, spark, fuel, starter, bleed };
  const describeRef = useRef(describe);
  describeRef.current = describe;

  // сцена и игровой цикл
  useEffect(() => {
    const el = canvas.current!;
    let w: Workshop;
    try {
      w = new Workshop(el);
    } catch {
      setWebglError(true);
      return;
    }
    shop.current = w;
    w.setLevel(level);
    w.look(0, 170);
    w.onFootstep = () => audio.footstep();
    const resize = () => w.resize(el.clientWidth, el.clientHeight);
    resize();
    window.addEventListener('resize', resize);

    let raf = 0;
    let last = performance.now();
    let ui = 0;
    let failSeen = '';
    let finished = false;
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const s = session.current;
      const stop = paused.current;
      const { pj, tb } = s.advance(stop ? 0 : dt);

      const fail = pj?.failure || tb?.failure || '';
      if (fail !== failSeen) {
        failSeen = fail;
        if (fail && level.failures[fail]) {
          setFailure(fail);
          if (fail === 'crack') audio.click('crack');
        }
      }
      if (!finished && s.complete) {
        finished = true;
        setWon('show');
        onComplete(level.id);
      }

      const running = pj ? pj.running : !!tb?.combustorLit;
      if (pj) audio.updatePulse(pj.freq, pj.flameIntensity, running && !stop, pj.soot);
      if (tb) audio.updateTurbine(tb.n, running && !stop, tb.starterOn && !stop, tb.egt, tb.failure === 'surge');

      w.update(stop ? 0 : dt, {
        fuelCmd: s.fuelCmd,
        spark: false,
        running,
        flame: pj ? pj.flameIntensity : tb?.combustorLit ? 0.7 : 0,
        flamePos: pj?.flamePos ?? 0.5,
        exhaust: running ? Math.min(1, 0.3 + s.fuelCmd) : 0,
        exhaustTemp: pj?.exhaustTemp ?? tb!.exhaustTemp,
        wallTemp: pj?.wallTemp ?? tb!.egt * 0.5,
        wallTint: heatTint(pj?.wallTemp ?? 20),
        soot: pj?.soot ?? 0,
        freq: pj?.freq ?? tb!.n / 60,
        pressure: pj?.pressure ?? tb!.pr * 101325,
        thrust: pj?.thrust ?? tb!.thrust,
        egt: pj?.exhaustTemp ?? tb!.egt,
        rpm: tb ? tb.nFrac * 1000 : 0,
        mach: tb?.exhaustMach ?? 0,
        choked: tb?.choked ?? false,
        onStand: s.onStand,
        quality: 'med',
      });

      if (now - ui > 120) {
        ui = now;
        setSnap(s.onStand ? { pj, tb } : { pj: null, tb: null });
        const it = w.pick();
        setPrompt(it ? describeRef.current(it.id, it.label) : null);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      audio.stopAll();
      w.dispose();
      shop.current = null;
      if (document.pointerLockElement) document.exitPointerLock();
    };
  }, [level, onComplete]);

  // клавиатура и мышь
  useEffect(() => {
    const move = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Escape') { setJournal(false); setFailure(null); setWon((v) => (v === 'show' ? 'closed' : v)); return; }
      if (e.code === 'KeyJ') { setJournal((v) => !v); return; }
      if (e.code === 'Tab') { e.preventDefault(); setShowCut((v) => !v); return; }
      if (paused.current) return;
      if (move.includes(e.code)) { e.preventDefault(); shop.current?.key(e.code, true); return; }
      if (e.repeat) return;
      const digit = /^(?:Digit|Numpad)([0-5])$/.exec(e.code);
      if (digit) actions.current.fuel(Number(digit[1]) / 5);
      else if (e.code === 'KeyE') actions.current.interact();
      else if (e.code === 'Space') { e.preventDefault(); actions.current.spark(); }
      else if (e.code === 'KeyR') actions.current.starter();
      else if (e.code === 'KeyB') actions.current.bleed();
    };
    const up = (e: KeyboardEvent) => shop.current?.key(e.code, false);
    const releaseAll = () => move.forEach((k) => shop.current?.key(k, false));
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', releaseAll);
    };
  }, []);

  const drag = useRef<{ x: number; y: number } | null>(null);
  const s = session.current;
  const btn = 'rounded border border-white/15 bg-black/75 px-2.5 py-1.5 text-[12px] hover:border-amber-400/70 disabled:opacity-40';
  const hotBtn = `${btn} !border-amber-400/70 text-amber-200`;
  const nextLevel = LEVELS[LEVELS.findIndex((l) => l.id === level.id) + 1];
  const info = failure ? level.failures[failure] : null;

  if (webglError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0d0f13] text-slate-200">
        <p>Не удалось запустить WebGL в этом браузере.</p>
        <button className={btn} onClick={onBack}>В меню</button>
      </div>
    );
  }

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-black text-slate-200">
      <canvas
        ref={canvas}
        className="block h-full w-full touch-none"
        onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); audio.resume(); }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          shop.current?.look((e.clientX - drag.current.x) * 2, (e.clientY - drag.current.y) * 2);
          drag.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
      />

      <div className="hidden md:block">
        <Hud
          level={level}
          prompt={prompt}
          goals={level.goals.map((def) => ({ def, done: s.done.has(def.id) }))}
          pj={snap.pj}
          tb={snap.tb}
          fuelCmd={s.fuelCmd}
          showCut={showCut}
          onToggleCut={() => setShowCut((v) => !v)}
          onJournal={() => setJournal(true)}
          onBack={onBack}
          hint={s.hint}
        />
      </div>

      {/* кнопки управления — всё можно пройти без клавиатуры */}
      <div className="absolute inset-x-2 top-2 z-10 flex max-h-[45vh] flex-col gap-2 overflow-auto rounded-lg border border-white/10 bg-black/65 p-2.5 md:left-auto md:right-4 md:top-4 md:w-[290px]">
        <div className="text-[13px] text-amber-200">{s.hint}</div>
        <div className="flex flex-wrap gap-1.5">
          {!s.assembled && !s.carried && level.parts.filter((p) => !s.mounted.includes(p.id)).map((p) => (
            <button key={p.id} className={btn} title={p.desc} onClick={() => take(p.id)}>{p.name}</button>
          ))}
          {s.carried && <button className={hotBtn} onClick={mount}>Установить: {partName(s.carried)}</button>}
          {s.assembled && !s.onStand && <button className={hotBtn} onClick={toStand}>Перенести на стенд</button>}
          {s.onStand && (
            <>
              <div className="flex w-full flex-wrap items-center gap-1">
                <span className="w-full text-[11px] text-slate-400">Подача, %</span>
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <button key={i} className={Math.round(s.fuelCmd * 5) === i ? hotBtn : btn} onClick={() => fuel(i / 5)}>{i * 20}</button>
                ))}
              </div>
              {s.turbine && <button className={s.starter ? hotBtn : btn} onClick={starter}>Стартер (R)</button>}
              <button className={btn} onClick={spark}>Искра (пробел)</button>
              {s.turbine && <button className={s.bleed ? hotBtn : btn} onClick={bleed}>Сброс воздуха (B)</button>}
            </>
          )}
        </div>
        {/* на узком экране панели Hud скрыты — показываем главное здесь */}
        <div className="text-[11px] text-slate-400 md:hidden">
          {level.goals.map((g) => <div key={g.id}>{s.done.has(g.id) ? '✓' : '○'} {g.text}</div>)}
          {snap.pj && <div>{snap.pj.freq.toFixed(0)} Гц · стенка {snap.pj.wallTemp.toFixed(0)} °C · {snap.pj.thrust.toFixed(2)} Н</div>}
          {snap.tb && <div>{(snap.tb.nFrac * 100).toFixed(0)} % об. · газы {snap.tb.egt.toFixed(0)} °C · {snap.tb.thrust.toFixed(0)} Н</div>}
        </div>
        <div className="flex gap-1.5 md:hidden">
          <button className={btn} onClick={() => setJournal(true)}>Журнал</button>
          <button className={btn} onClick={onBack}>Уровни</button>
        </div>
      </div>

      {showCut && (
        <div className="absolute bottom-28 left-1/2 z-20 w-[min(520px,96vw)] -translate-x-1/2 [&>canvas]:w-full">
          <Cutaway level={level} pj={snap.pj} tb={snap.tb} />
        </div>
      )}

      {journal && (
        <Modal title={level.title} onClose={() => setJournal(false)} wide>
          <p className="mb-4 text-[14px] text-slate-200">{level.brief}</p>
          <Theory level={level} />
          <button className={`${hotBtn} mt-5`} onClick={() => { audio.resume(); setJournal(false); }}>К верстаку</button>
        </Modal>
      )}

      {info && (
        <Modal title={info.title} onClose={() => setFailure(null)}>
          <div className="space-y-2 text-[13px] leading-relaxed">
            <p>{info.what}</p>
            <p className="text-slate-400">{info.why}</p>
            <p className="text-amber-200">{info.fix}</p>
          </div>
          <div className="mt-4 flex gap-2">
            {s.pulse?.isBroken || s.turbine?.isBroken
              ? <button className={hotBtn} onClick={onRetry}>Начать уровень заново</button>
              : <button className={hotBtn} onClick={() => setFailure(null)}>Продолжить</button>}
          </div>
        </Modal>
      )}

      {won === 'show' && !failure && (
        <Modal title="Уровень пройден" onClose={() => setWon('closed')}>
          <p className="text-[14px]">Все цели выполнены.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {nextLevel && <button className={hotBtn} onClick={() => onNext(nextLevel.id)}>Следующий уровень</button>}
            <button className={btn} onClick={onBack}>К списку уровней</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
