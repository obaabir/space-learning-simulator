"use client";

import type { ReactNode } from "react";

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
  log = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  /** Logarithmic slider for quantities spanning many orders of magnitude. */
  log?: boolean;
}) {
  const toPos = (v: number) => (log ? Math.log10(v) : v);
  const fromPos = (p: number) => (log ? 10 ** p : p);
  return (
    <label className="block">
      <div className="flex justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="font-mono text-slate-100">{format ? format(value) : value}</span>
      </div>
      <input
        type="range"
        min={toPos(min)}
        max={toPos(max)}
        step={log ? 0.01 : (step ?? 1)}
        value={toPos(value)}
        onChange={(e) => onChange(fromPos(Number(e.target.value)))}
        className="w-full accent-amber-400"
      />
    </label>
  );
}

export function Stat({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "good" | "bad" }) {
  const color = tone === "good" ? "text-lime-400" : tone === "bad" ? "text-red-400" : "text-slate-100";
  return (
    <div className="rounded-md border border-slate-800 bg-slate-900/60 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wider text-slate-400">{label}</div>
      <div className={`font-mono text-lg ${color}`}>{value}</div>
    </div>
  );
}

/** Socratic prompt: asks, never answers with a number (CLAUDE.md §5.4). */
export function Ask({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-sky-900/60 bg-sky-950/30 p-3 text-sm text-sky-100">
      <span className="mr-2 text-xs font-semibold uppercase tracking-wider text-sky-400">Think</span>
      {children}
    </div>
  );
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/60 p-4">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">{title}</h3>
      {children}
    </section>
  );
}

export const sci = (x: number, digits = 2) => (x === 0 ? "0" : x.toExponential(digits).replace("e+", "e"));
