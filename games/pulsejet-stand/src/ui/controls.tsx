import { clsx } from "clsx";
import { useId, type CSSProperties, type ReactNode } from "react";

export function Slider(p: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  digits?: number;
  disabled?: boolean;
  /** показатель степени шкалы: >1 растягивает начало */
  curve?: number;
  hint?: ReactNode;
  onChange: (v: number) => void;
}) {
  const id = useId();
  const k = p.curve ?? 1;
  const span = p.max - p.min;
  const pos = Math.pow((p.value - p.min) / span, 1 / k);
  const snap = (x: number) => {
    const raw = p.min + Math.pow(x, k) * span;
    return Math.min(p.max, Math.max(p.min, Number((Math.round(raw / p.step) * p.step).toFixed(4))));
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[15px]">
          {p.label}
        </label>
        <output htmlFor={id} className="whitespace-nowrap text-[17px] font-semibold">
          {p.value.toFixed(p.digits ?? 0).replace(".", ",")} {p.unit}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={1}
        step={k === 1 ? p.step / span : 0.005}
        value={pos}
        disabled={p.disabled}
        aria-valuetext={`${p.value.toFixed(p.digits ?? 0)} ${p.unit}`}
        style={{ "--fill": `${pos * 100}%` } as CSSProperties}
        onChange={(e) => p.onChange(snap(Number(e.target.value)))}
      />
      {p.hint && <p className="text-[14px] leading-snug text-ink-2">{p.hint}</p>}
    </div>
  );
}

export function Seg<T extends string | number>(p: {
  label: string;
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  hideLabel?: boolean;
  className?: string;
}) {
  return (
    <fieldset className={clsx("min-w-0", p.className)}>
      <legend className={p.hideLabel ? "sr-only" : "mb-1 text-[15px]"}>{p.label}</legend>
      <div className="flex rounded bg-enamel-lo p-0.5">
        {p.options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={o.value === p.value}
            onClick={() => p.onChange(o.value)}
            className={clsx(
              "min-h-9 flex-1 whitespace-nowrap rounded-[3px] px-2 text-[15px] transition-colors",
              o.value === p.value ? "bg-pit font-semibold text-enamel-hi" : "hover:bg-enamel-hi",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Btn(p: {
  children: ReactNode;
  onClick?: () => void;
  tone?: "plain" | "dark" | "fire";
  pressed?: boolean;
  disabled?: boolean;
  className?: string;
  title?: string;
  onPointerDown?: () => void;
  onPointerUp?: () => void;
}) {
  const tone = p.pressed ? "dark" : (p.tone ?? "plain");
  return (
    <button
      type="button"
      title={p.title}
      aria-pressed={p.pressed}
      disabled={p.disabled}
      onClick={p.onClick}
      onPointerDown={p.onPointerDown}
      onPointerUp={p.onPointerUp}
      onPointerCancel={p.onPointerUp}
      onPointerLeave={p.onPointerUp}
      className={clsx(
        "min-h-11 select-none whitespace-nowrap rounded px-3 text-[16px] font-semibold transition-colors active:translate-y-px disabled:opacity-45 disabled:active:translate-y-0",
        tone === "plain" && "bg-enamel-hi ring-1 ring-inset ring-seam enabled:hover:bg-white/70",
        tone === "dark" && "bg-pit text-enamel-hi enabled:hover:bg-[#2c3b33]",
        tone === "fire" && "bg-fire text-white enabled:hover:bg-[#c43d1d]",
        p.className,
      )}
    >
      {p.children}
    </button>
  );
}

export function Switch(p: { label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={p.on}
      disabled={p.disabled}
      onClick={() => p.onChange(!p.on)}
      className="flex min-h-11 items-center gap-2.5 text-[15px] disabled:opacity-45"
    >
      <span className={clsx("relative h-6 w-11 shrink-0 rounded transition-colors", p.on ? "bg-pit" : "bg-seam")}>
        <span className={clsx("absolute top-0.5 h-5 w-5 rounded-[3px] bg-enamel-hi transition-[left]", p.on ? "left-[22px]" : "left-0.5")} />
      </span>
      <span className="text-left">{p.label}</span>
    </button>
  );
}
