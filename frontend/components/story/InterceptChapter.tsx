"use client";

import { useEffect, useState } from "react";

import Equation from "@/components/Equation";
import { loadSpaceCore } from "@/lib/spaceCore";

import { Ask, Panel, Slider, Stat } from "./ui";

type V3 = { x: number; y: number; z: number };
interface CwTransfer {
  dv1: V3;
  arrival_velocity: V3;
  dv2: V3;
  dv_total: number;
  trajectory: [number, number, number, number][];
}
interface InterceptPlan {
  period_s: number;
  approach: CwTransfer;
  probe: CwTransfer;
  approach_miss_nonlinear_m: number;
  probe_miss_nonlinear_m: number;
  probe_impact_speed: number;
}
interface Hohmann {
  dv1: number;
  dv2: number;
  dv_total: number;
  time_of_flight: number;
}

const PARKING_ALT_KM = 300;
const norm = (v: V3) => Math.hypot(v.x, v.y, v.z);

export default function InterceptChapter() {
  const [ufoAlt, setUfoAlt] = useState(800);
  const [startKm, setStartKm] = useState(20);
  const [holdKm, setHoldKm] = useState(1.5);
  const [approachFrac, setApproachFrac] = useState(0.5);
  const [probeTime, setProbeTime] = useState(600);
  const [plan, setPlan] = useState<InterceptPlan | null>(null);
  const [hohmann, setHohmann] = useState<Hohmann | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadSpaceCore().then((core) => {
      const r = 6378.137 + ufoAlt;
      const period = 2 * Math.PI * Math.sqrt((r * 1e3) ** 3 / 3.986004418e14);
      try {
        const p = JSON.parse(
          core.story_intercept(
            JSON.stringify({
              target_altitude_m: ufoAlt * 1e3,
              start: { r: { x: 0, y: -startKm * 1e3, z: 0 }, v: { x: 0, y: 0, z: 0 } },
              hold_point: { x: 0, y: -holdKm * 1e3, z: 0 },
              approach_tof_s: approachFrac * period,
              probe_tof_s: probeTime,
              samples: 120,
            }),
          ),
        ) as InterceptPlan;
        const h = JSON.parse(core.story_hohmann(PARKING_ALT_KM * 1e3, ufoAlt * 1e3)) as Hohmann;
        if (live) {
          setPlan(p);
          setHohmann(h);
          setError(null);
        }
      } catch (e) {
        if (live) setError(String(e));
      }
    });
    return () => {
      live = false;
    };
  }, [ufoAlt, startKm, holdKm, approachFrac, probeTime]);

  // Interceptor Δv budget (the probe carries its own small motor).
  const total = plan && hohmann ? hohmann.dv_total + plan.approach.dv_total : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
      <div className="space-y-4">
        <Panel title="1 · Reach the UFO's orbit">
          <Slider label="UFO orbit altitude" value={ufoAlt} min={350} max={2000} step={10} onChange={setUfoAlt} format={(v) => `${v} km`} />
          <p className="text-[11px] text-slate-500">Interceptor launches into a {PARKING_ALT_KM} km parking orbit first.</p>
        </Panel>
        <Panel title="2 · Close in">
          <Slider label="Distance behind UFO after transfer" value={startKm} min={3} max={60} step={1} onChange={setStartKm} format={(v) => `${v} km`} />
          <Slider label="Stand-off point (story: 1–2 km)" value={holdKm} min={0.5} max={5} step={0.1} onChange={setHoldKm} format={(v) => `${v.toFixed(1)} km`} />
          <Slider label="Approach time" value={approachFrac} min={0.1} max={0.95} step={0.05} onChange={setApproachFrac} format={(v) => `${v.toFixed(2)} orbit`} />
        </Panel>
        <Panel title="3 · Launch the probe">
          <Slider label="Probe flight time" value={probeTime} min={30} max={2400} step={30} onChange={setProbeTime} format={(v) => `${v} s`} />
        </Panel>
      </div>

      <div className="space-y-4">
        {error && <div className="rounded-md bg-red-950/80 p-2 text-xs text-red-200">{error}</div>}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Hohmann transfer Δv" value={hohmann ? `${(hohmann.dv_total / 1000).toFixed(3)} km/s` : "…"} />
          <Stat label="Approach Δv" value={plan ? `${plan.approach.dv_total.toFixed(2)} m/s` : "…"} />
          <Stat label="Probe launch Δv" value={plan ? `${norm(plan.probe.dv1).toFixed(2)} m/s` : "…"} />
          <Stat label="Probe impact speed" value={plan ? `${plan.probe_impact_speed.toFixed(2)} m/s` : "…"} />
        </div>
        {plan && <RvPlot plan={plan} />}
        {plan && (
          <div className="grid gap-2 text-xs text-slate-400 md:grid-cols-2">
            <div>
              <Equation block tex={`\\Delta v_{\\text{Hohmann}} = \\sqrt{\\tfrac{\\mu}{r_1}}\\Big(\\sqrt{\\tfrac{2r_2}{r_1+r_2}}-1\\Big) + \\sqrt{\\tfrac{\\mu}{r_2}}\\Big(1-\\sqrt{\\tfrac{2r_1}{r_1+r_2}}\\Big)`} />
              <Equation block tex={`\\mathbf{v}_0^+ = \\Phi_{rv}^{-1}(t)\\,\\big(\\mathbf{r}_f - \\Phi_{rr}(t)\\,\\mathbf{r}_0\\big)`} />
            </div>
            <div className="space-y-1 font-mono">
              <div>Linear (CW) plan vs full orbit physics:</div>
              <div>approach miss {plan.approach_miss_nonlinear_m.toFixed(2)} m · probe miss {plan.probe_miss_nonlinear_m.toFixed(3)} m</div>
              <div>transfer time {hohmann ? (hohmann.time_of_flight / 60).toFixed(1) : "…"} min · orbit period {(plan.period_s / 60).toFixed(1)} min</div>
              <div>interceptor Δv budget {total ? (total / 1000).toFixed(3) : "…"} km/s</div>
            </div>
          </div>
        )}
        <Ask>
          Look at the approach path: the interceptor first swings above or below the UFO&apos;s orbit before it arrives. Why can&apos;t it just fly
          straight forward along the orbit? What happens to an orbit&apos;s period when you add speed?
        </Ask>
      </div>
    </div>
  );
}

/** Classic rendezvous plot: V-bar (along-track) horizontal, R-bar (radial) vertical. */
function RvPlot({ plan }: { plan: InterceptPlan }) {
  const W = 640;
  const H = 240;
  const pts = [...plan.approach.trajectory, ...plan.probe.trajectory];
  const ys = pts.map((p) => p[2] / 1000);
  const xs = pts.map((p) => p[1] / 1000);
  const yMin = Math.min(...ys, 0) * 1.05;
  const yMax = Math.max(0.5, Math.max(...ys) * 1.05);
  const xAbs = Math.max(0.2, ...xs.map(Math.abs)) * 1.2;
  const px = (y: number) => 30 + ((y - yMin) / (yMax - yMin)) * (W - 50);
  const py = (x: number) => H / 2 - (x / xAbs) * (H / 2 - 20);
  const path = (t: [number, number, number, number][]) =>
    t.map((p, i) => `${i ? "L" : "M"}${px(p[2] / 1000).toFixed(1)},${py(p[1] / 1000).toFixed(1)}`).join("");
  const hold = plan.approach.trajectory.at(-1)!;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-md border border-slate-800 bg-slate-950" role="img" aria-label="Interceptor approach trajectory">
      <line x1={20} x2={W - 10} y1={py(0)} y2={py(0)} className="stroke-slate-600" strokeDasharray="3 3" />
      <text x={(px(yMin) + px(0)) / 2} y={py(0) - 8} textAnchor="middle" className="fill-slate-500 text-[10px]">
        UFO&apos;s orbit (V-bar) · direction of travel →
      </text>
      <text x={px(yMin) + 4} y={16} className="fill-slate-500 text-[10px]">
        ↑ higher orbit (R-bar) ±{xAbs.toFixed(2)} km
      </text>
      <path d={path(plan.approach.trajectory)} className="fill-none stroke-amber-400" strokeWidth={2} />
      <path d={path(plan.probe.trajectory)} className="fill-none stroke-lime-400" strokeWidth={2} strokeDasharray="5 3" />
      <circle cx={px(plan.approach.trajectory[0][2] / 1000)} cy={py(0)} r={5} className="fill-sky-400" />
      <text x={px(plan.approach.trajectory[0][2] / 1000)} y={py(0) + 18} textAnchor="middle" className="fill-sky-300 text-[10px]">
        interceptor
      </text>
      <circle cx={px(hold[2] / 1000)} cy={py(hold[1] / 1000)} r={4} className="fill-amber-300" />
      <text x={px(hold[2] / 1000)} y={py(0) + 18} textAnchor="middle" className="fill-amber-300 text-[10px]">
        hold {(-hold[2] / 1000).toFixed(1)} km
      </text>
      <polygon points={`${px(0)},${py(0) - 8} ${px(0) + 8},${py(0)} ${px(0)},${py(0) + 8} ${px(0) - 8},${py(0)}`} className="fill-red-500" />
      <text x={px(0)} y={py(0) - 12} textAnchor="middle" className="fill-red-400 text-[10px]">
        UFO
      </text>
    </svg>
  );
}
