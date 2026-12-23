import type { ReactNode } from "react";
import { FUELS, type FuelId, VESSELS, type VesselId } from "../sim/data";
import type { Rig, Snapshot, World } from "../world";

const rgb = (c: [number, number, number]) => `rgb(${c.map((v) => Math.round(Math.pow(Math.min(1, v), 0.45) * 255)).join(",")})`;

function Slider(p: { label: string; value: number; min: number; max: number; step: number; text: string; disabled?: boolean; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>
        {p.label}
        <b>{p.text}</b>
      </span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} disabled={p.disabled} onChange={(e) => p.onChange(Number(e.target.value))} />
    </label>
  );
}

function Seg<T extends string>(p: { label: string; value: T; options: [T, ReactNode][]; disabled?: boolean; onChange: (v: T) => void; className?: string }) {
  return (
    <fieldset className={"seg " + (p.className ?? "")} disabled={p.disabled}>
      <legend>{p.label}</legend>
      <div>
        {p.options.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={p.value === id} onClick={() => p.onChange(id)}>
            {name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Check(p: { label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check" data-disabled={p.disabled}>
      <input type="checkbox" checked={p.checked} disabled={p.disabled} onChange={(e) => p.onChange(e.target.checked)} />
      <span>
        {p.label}
        <small>{p.hint}</small>
      </span>
    </label>
  );
}

export function JarBuild({ s, world }: { s: Snapshot; world: World }) {
  const c = s.cfg;
  const locked = s.jar.running || s.busy;
  const set = (patch: Parameters<World["setConfig"]>[0]) => world.setConfig(patch);
  const fuel = FUELS[c.fuel];
  return (
    <>
      {locked && <p className="locked">Пока двигатель работает, переделывать нельзя.</p>}
      <Seg<VesselId>
        label="Сосуд"
        value={c.vessel}
        disabled={locked}
        options={Object.values(VESSELS).map((v) => [v.id, v.name])}
        onChange={(vessel) => set({ vessel })}
      />
      <Slider label="Отверстие в крышке" text={Math.round(c.hole * 1000) + " мм"} min={4} max={32} step={1} value={Math.round(c.hole * 1000)} disabled={locked} onChange={(v) => set({ hole: v / 1000 })} />
      <Slider
        label="Трубка-резонатор"
        text={c.tube ? Math.round(c.tube * 100) + " см" : "нет"}
        min={0}
        max={30}
        step={1}
        value={Math.round(c.tube * 100)}
        disabled={locked}
        onChange={(v) => set({ tube: v / 100 })}
      />
      <Seg<FuelId>
        label="Топливо"
        className="fuels"
        value={c.fuel}
        disabled={locked}
        options={Object.values(FUELS).map((f) => [
          f.id,
          <>
            <i style={{ background: rgb(f.core) }} />
            {f.name}
          </>,
        ])}
        onChange={(f) => set({ fuel: f })}
      />
      <p className="note">
        {fuel.formula}. {fuel.note}
      </p>
      <Seg<Rig>
        label="Стенд"
        value={s.rig}
        disabled={locked}
        options={[
          ["bench", "Верстак"],
          ["scale", "Весы"],
          ["cart", "Тележка"],
        ]}
        onChange={(r) => world.setRig(r)}
      />
      <Check label="Медный диффузор" hint="конус внутри: пульсирует ровнее" checked={c.diffuser} disabled={locked} onChange={(diffuser) => set({ diffuser })} />
      <Check label="Капельница" hint="подливает топливо на ходу" checked={c.drip} disabled={locked || s.rig === "cart"} onChange={(drip) => set({ drip })} />
      <Check label="Лоток с водой" hint="не даёт топливу перегреться" checked={c.bath} disabled={locked || s.rig !== "bench"} onChange={(bath) => set({ bath })} />
      <Slider label="Температура в гараже" text={s.ambient + " °C"} min={-10} max={35} step={1} value={s.ambient} disabled={locked} onChange={(v) => world.setAmbient(v)} />
    </>
  );
}

export function PipeBuild({ s, world }: { s: Snapshot; world: World }) {
  const p = s.pipe;
  return (
    <>
      <p className="note">U-образная труба без единой движущейся детали. Короткий патрубок впускает воздух, длинный выхлоп задаёт ритм.</p>
      <ol className="steps">
        <li data-done={p.blower || p.running}>Включите продувку и искру</li>
        <li data-done={p.running}>Откройте вентиль на 50–90%</li>
        <li data-done={p.running && !p.blower && !p.spark}>Как запоёт, выключите обе</li>
      </ol>
      <Slider label="Вентиль пропана" text={Math.round(p.gas * 100) + "%"} min={0} max={100} step={1} value={Math.round(p.gas * 100)} onChange={(v) => world.pipeControl({ gas: v / 100 })} />
    </>
  );
}

export function TurboBuild({ s, world }: { s: Snapshot; world: World }) {
  const t = s.turbo;
  const STAGE: Record<string, string> = {
    off: t.lit ? "Ручное управление" : "Двигатель стоит",
    spool: "Стартер раскручивает ротор",
    gas: "Розжиг на газе",
    ramp: "Переход на керосин",
    run: "Работает",
    cool: "Продувка и охлаждение",
  };
  return (
    <>
      <p className="stage" data-bad={t.destroyed || t.surge}>
        {t.destroyed ? "Двигатель разрушен" : t.surge ? "ПОМПАЖ" : STAGE[t.stage]}
      </p>
      <p className="note">Центробежный компрессор, кольцевая камера и осевая турбина на одном валу. Корпус разрезан, чтобы было видно всё.</p>
      <Slider label="РУД (газ)" text={Math.round(t.throttle * 100) + "%"} min={0} max={100} step={1} value={Math.round(t.throttle * 100)} onChange={(v) => world.turboControl({ throttle: v / 100 })} />
      <Check label="Блок управления (ECU)" hint="сам запускает и не даёт уйти в помпаж" checked={t.ecu} disabled={t.destroyed} onChange={(ecu) => world.turboControl({ ecu })} />
      {!t.ecu && <p className="note">Порядок: стартер, выше 8 000 об/мин свеча и клапан, потом плавно газ. Свечу и стартер выключите после 30 000.</p>}
      <button type="button" className="wide" onClick={() => world.newTurbo()}>
        Новый двигатель
      </button>
    </>
  );
}
