import type { ReactNode } from "react";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  /** показатель нелинейности шкалы: >1 растягивает малые значения */
  pow?: number;
  step?: number;
  text: string;
  onChange: (v: number) => void;
  disabled?: boolean;
}

export function Slider({ label, value, min, max, pow = 1, step, text, onChange, disabled }: SliderProps) {
  const pos = Math.pow(Math.max(0, (value - min) / (max - min)), 1 / pow);
  return (
    <label className="block">
      <span className="flex items-baseline justify-between gap-2 text-ink-2">
        <span>{label}</span>
        <span className="font-bold text-ink">{text}</span>
      </span>
      <input
        type="range"
        min={0}
        max={1000}
        value={Math.round(pos * 1000)}
        disabled={disabled}
        aria-valuetext={text}
        onChange={(e) => {
          let v = min + (max - min) * Math.pow(+e.target.value / 1000, pow);
          if (step) v = Math.round(v / step) * step;
          onChange(Math.max(min, Math.min(max, v)));
        }}
      />
    </label>
  );
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="border-t border-line/70 px-3 py-2.5 first:border-t-0">
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <h2 className="text-[16px] font-bold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
