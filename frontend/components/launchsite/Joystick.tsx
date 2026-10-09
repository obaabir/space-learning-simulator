"use client";

import { useRef, useState } from "react";

const SIZE = 132;
const KNOB = 56;
const MAX = (SIZE - KNOB) / 2;

/**
 * Virtual thumbstick for touch and mouse. Reports a vector with x to the
 * right and y forward (up on screen), each in −1…1; springs back on release.
 */
export default function Joystick({ onChange }: { onChange: (x: number, y: number) => void }) {
  const base = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const active = useRef<number | null>(null);

  const update = (clientX: number, clientY: number) => {
    const r = base.current!.getBoundingClientRect();
    let dx = clientX - (r.left + r.width / 2);
    let dy = clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > MAX) {
      dx = (dx / d) * MAX;
      dy = (dy / d) * MAX;
    }
    setKnob({ x: dx, y: dy });
    onChange(dx / MAX, -dy / MAX);
  };

  const release = () => {
    active.current = null;
    setKnob({ x: 0, y: 0 });
    onChange(0, 0);
  };

  return (
    <div
      ref={base}
      role="application"
      aria-label="Movement joystick: drag to walk"
      className="relative touch-none select-none rounded-full border-2 border-white/40 bg-slate-950/50 backdrop-blur"
      style={{ width: SIZE, height: SIZE }}
      onPointerDown={(e) => {
        active.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (active.current === e.pointerId) update(e.clientX, e.clientY);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-[10px] font-semibold text-white/35">
        <span className="absolute top-1.5">▲</span>
        <span className="absolute bottom-1.5">▼</span>
        <span className="absolute left-2">◀</span>
        <span className="absolute right-2">▶</span>
      </div>
      <div
        className="pointer-events-none absolute rounded-full border border-white/70 bg-white/80 shadow-lg"
        style={{
          width: KNOB,
          height: KNOB,
          left: SIZE / 2 - KNOB / 2 + knob.x,
          top: SIZE / 2 - KNOB / 2 + knob.y,
        }}
      />
    </div>
  );
}
