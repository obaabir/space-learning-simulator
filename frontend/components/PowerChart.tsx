"use client";

import type { Sample } from "@/lib/types";

const W = 640;
const H = 160;
const PAD = { l: 44, r: 44, t: 10, b: 22 };

/** Battery energy (left axis) and net power (right axis) against time. */
export default function PowerChart({
  samples,
  capacityWh,
  floorWh,
}: {
  samples: Sample[];
  capacityWh: number;
  floorWh: number;
}) {
  if (samples.length < 2) return null;
  const t1 = samples[samples.length - 1].t;
  const pMin = Math.min(...samples.map((s) => s.p_net), -1);
  const pMax = Math.max(...samples.map((s) => s.p_net), 1);
  const x = (t: number) => PAD.l + (t / t1) * (W - PAD.l - PAD.r);
  const yE = (e: number) => PAD.t + (1 - e / capacityWh) * (H - PAD.t - PAD.b);
  const yP = (p: number) => PAD.t + ((pMax - p) / (pMax - pMin)) * (H - PAD.t - PAD.b);

  const line = (f: (s: Sample) => number) =>
    samples.map((s, i) => `${i ? "L" : "M"}${x(s.t).toFixed(1)},${f(s).toFixed(1)}`).join("");

  // Eclipse shading.
  const shadows: { a: number; b: number }[] = [];
  let start: number | null = null;
  for (const s of samples) {
    if (s.illumination < 0.5 && start === null) start = s.t;
    if (s.illumination >= 0.5 && start !== null) {
      shadows.push({ a: start, b: s.t });
      start = null;
    }
  }
  if (start !== null) shadows.push({ a: start, b: t1 });

  const hours = Math.max(1, Math.round(t1 / 3600));
  const tickEvery = hours > 48 ? 24 : hours > 12 ? 6 : 1;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Battery energy and net power over time">
      {shadows.map((s, i) => (
        <rect key={i} x={x(s.a)} y={PAD.t} width={x(s.b) - x(s.a)} height={H - PAD.t - PAD.b} className="fill-slate-700/40" />
      ))}
      <line x1={PAD.l} x2={W - PAD.r} y1={yE(floorWh)} y2={yE(floorWh)} className="stroke-red-400" strokeDasharray="4 3" />
      <line x1={PAD.l} x2={W - PAD.r} y1={yP(0)} y2={yP(0)} className="stroke-slate-500" strokeWidth={0.5} />
      <path d={line((s) => yP(s.p_net))} className="fill-none stroke-amber-400" strokeWidth={1} />
      <path d={line((s) => yE(s.battery_wh))} className="fill-none stroke-sky-400" strokeWidth={1.8} />
      {Array.from({ length: Math.floor(hours / tickEvery) + 1 }, (_, k) => k * tickEvery).map((h) => (
        <text key={h} x={x(h * 3600)} y={H - 6} className="fill-slate-400 text-[9px]" textAnchor="middle">
          {h}h
        </text>
      ))}
      <text x={4} y={yE(capacityWh) + 8} className="fill-sky-400 text-[9px]">
        {capacityWh} Wh
      </text>
      <text x={4} y={yE(floorWh) + 3} className="fill-red-400 text-[9px]">
        floor
      </text>
      <text x={W - PAD.r + 4} y={yP(pMax) + 8} className="fill-amber-400 text-[9px]">
        {Math.round(pMax)} W
      </text>
      <text x={W - PAD.r + 4} y={yP(pMin)} className="fill-amber-400 text-[9px]">
        {Math.round(pMin)} W
      </text>
    </svg>
  );
}
