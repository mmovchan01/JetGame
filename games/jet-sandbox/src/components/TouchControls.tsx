import { useRef, useState, type PointerEvent } from "react";

export interface TouchState {
  x: number;
  y: number;
  action: boolean;
}

/** Крестовина: палец можно водить, не отрывая. Поддерживает диагонали. */
export function DPad({ touch }: { touch: React.RefObject<TouchState> }) {
  const [dir, setDir] = useState({ x: 0, y: 0 });
  const pointer = useRef<number | null>(null);

  const set = (x: number, y: number) => {
    touch.current.x = x;
    touch.current.y = y;
    setDir((d) => (d.x === x && d.y === y ? d : { x, y }));
  };
  const track = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - r.left - r.width / 2) / (r.width / 2);
    const dy = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    if (Math.hypot(dx, dy) < 0.16) return set(0, 0);
    const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    set(Math.round(Math.cos(a)), Math.round(Math.sin(a)));
  };
  const end = (e: PointerEvent) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    set(0, 0);
  };

  return (
    <div
      className="dpad"
      aria-label="Крестовина: движение"
      role="group"
      onPointerDown={(e) => {
        if (pointer.current !== null) return;
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        track(e);
      }}
      onPointerMove={(e) => pointer.current === e.pointerId && track(e)}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span className="arm arm-v" />
      <span className="arm arm-h" />
      <i className="tri up" data-on={dir.y < 0} />
      <i className="tri down" data-on={dir.y > 0} />
      <i className="tri left" data-on={dir.x < 0} />
      <i className="tri right" data-on={dir.x > 0} />
    </div>
  );
}

export function ActionButton({ touch, onPress }: { touch: React.RefObject<TouchState>; onPress: () => void }) {
  const [on, setOn] = useState(false);
  const release = () => {
    touch.current.action = false;
    setOn(false);
  };
  return (
    <button
      type="button"
      className="abtn"
      data-on={on}
      tabIndex={-1}
      aria-label="Действие"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        touch.current.action = true;
        setOn(true);
        onPress();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      A
    </button>
  );
}
