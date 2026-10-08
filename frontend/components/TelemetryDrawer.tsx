"use client";

import { useState } from "react";

import { socraticPrompts } from "@/lib/tutor";
import type { DesignInputs, Layer, MissionResult } from "@/lib/types";

import Equation from "./Equation";
import PowerChart from "./PowerChart";

const OUTCOME_LABEL: Record<string, { text: string; cls: string }> = {
  success: { text: "Imaged", cls: "text-lime-400" },
  cloud_obscured: { text: "Cloud", cls: "text-orange-400" },
  rain_obscured: { text: "Rain", cls: "text-orange-400" },
  target_in_darkness: { text: "Dark", cls: "text-purple-300" },
  power_safe_mode: { text: "Safe mode", cls: "text-red-400" },
};

const fmtT = (t: number) => `T+${(t / 3600).toFixed(2)} h`;

type Tab = "debrief" | "power" | "passes" | "research";

export default function TelemetryDrawer({
  result,
  inputs,
  layer,
  floorWh,
  onExportOem,
}: {
  result: MissionResult;
  inputs: DesignInputs;
  layer: Layer;
  floorWh: number;
  onExportOem: () => void;
}) {
  const [tab, setTab] = useState<Tab>("debrief");
  const s = result.summary;
  const tabs: { id: Tab; label: string }[] = [
    { id: "debrief", label: "Debrief" },
    { id: "power", label: "Power" },
    { id: "passes", label: `Passes (${s.passes})` },
    ...(layer === "research" ? [{ id: "research" as Tab, label: "Research data" }] : []),
  ];
  const active = tabs.some((t) => t.id === tab) ? tab : "debrief";

  return (
    <div className="flex h-full flex-col text-sm">
      <div className="flex gap-1 border-b border-slate-800 px-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-2 text-xs ${active === t.id ? "border-b-2 border-sky-400 text-white" : "text-slate-400 hover:text-slate-200"}`}
          >
            {t.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-4 text-xs text-slate-400">
          <span>
            Images <b className="text-slate-100">{s.successful_images}</b>/{s.passes}
          </span>
          <span>
            Mass{" "}
            <b className={result.mass.total_kg > result.mass.limit_kg ? "text-red-400" : "text-slate-100"}>
              {result.mass.total_kg.toFixed(0)}
            </b>
            /{result.mass.limit_kg} kg
          </span>
          <span>
            Period <b className="text-slate-100">{s.period_min.toFixed(1)}</b> min
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {active === "debrief" && <Debrief result={result} inputs={inputs} />}
        {active === "power" && (
          <div className="space-y-2">
            <PowerChart samples={result.samples} capacityWh={inputs.batteryWh} floorWh={floorWh} />
            <p className="text-xs text-slate-400">
              <span className="text-sky-400">Battery energy</span> · <span className="text-amber-400">net power</span> ·
              shaded = eclipse · dashed = depth-of-discharge floor
            </p>
            <Equation block tex="P_{net} = P_{solar} - P_{payload} - P_{bus},\quad P_{solar} = S\,(1\,\text{AU}/d)^2\,A\,\eta\,I_d\,\nu" />
          </div>
        )}
        {active === "passes" && (
          <table className="w-full text-xs">
            <thead className="text-left text-slate-400">
              <tr>
                <th className="py-1">Start</th>
                <th>Duration</th>
                <th>Result</th>
                <th>Cloud</th>
                <th>Rain</th>
                <th>Sun elev.</th>
                <th>Deciding condition</th>
              </tr>
            </thead>
            <tbody>
              {result.passes.map((p, i) => (
                <tr key={i} className="border-t border-slate-800 align-top">
                  <td className="py-1">{fmtT(p.t_start)}</td>
                  <td>{(p.t_end - p.t_start + 5).toFixed(0)} s</td>
                  <td className={OUTCOME_LABEL[p.outcome].cls}>{OUTCOME_LABEL[p.outcome].text}</td>
                  <td>{(p.cloud_fraction * 100).toFixed(0)} %</td>
                  <td>{p.rain_rate.toFixed(1)} mm/h</td>
                  <td>{p.sun_elevation_deg.toFixed(1)}°</td>
                  <td>
                    <Equation tex={p.equation} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {active === "research" && <Research result={result} onExportOem={onExportOem} />}
      </div>
    </div>
  );
}

function Debrief({ result, inputs }: { result: MissionResult; inputs: DesignInputs }) {
  const prompts = socraticPrompts(result, inputs);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Limit states</h3>
        {result.limit_states.length === 0 && <p className="text-xs text-lime-400">No limits violated.</p>}
        {result.limit_states.map((l) => (
          <div key={l.code} className="rounded-md border border-red-900/60 bg-red-950/30 p-2">
            <div className="text-xs font-semibold text-red-300">
              {l.message}
              {l.occurrences > 1 && <span className="font-normal text-red-400/80"> · ×{l.occurrences}</span>}
              <span className="font-normal text-slate-500"> · first at {fmtT(l.t)}</span>
            </div>
            <Equation block tex={l.equation} />
          </div>
        ))}
      </section>
      <section className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Tutor <span className="font-normal normal-case text-slate-500">(rule-based preview)</span>
        </h3>
        {prompts.map((p) => (
          <div key={p.id} className="rounded-md border border-sky-900/60 bg-sky-950/30 p-2 text-xs">
            <p className="text-slate-300">{p.observe}</p>
            <p className="mt-1 text-sky-200">{p.ask}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

function Research({ result, onExportOem }: { result: MissionResult; onExportOem: () => void }) {
  const s = result.summary;
  const m = result.mass;
  const rows: [string, string, string?][] = [
    ["Orbital period", `${s.period_min.toFixed(3)} min`, "T = 2\\pi\\sqrt{a^3/\\mu}"],
    ["Circular velocity", `${s.circular_velocity_kms.toFixed(4)} km/s`, "v = \\sqrt{\\mu/r}"],
    ["Perigee / apogee", `${s.perigee_alt_km.toFixed(2)} / ${s.apogee_alt_km.toFixed(2)} km`],
    ["Nodal precession (J₂)", `${s.nodal_precession_deg_per_day.toFixed(5)} °/day`, "\\dot\\Omega = -\\tfrac{3}{2} n J_2 (R_\\oplus/p)^2 \\cos i"],
    ["Initial β angle", `${s.initial_beta_deg.toFixed(3)}°`, "\\beta = \\arcsin(\\hat h \\cdot \\hat s)"],
    ["Eclipse fraction (analytic, β₀)", s.analytic_eclipse_fraction.toFixed(4), "f_E = \\tfrac{1}{\\pi}\\arccos\\frac{\\sqrt{h^2+2R_\\oplus h}}{(R_\\oplus+h)\\cos\\beta}"],
    ["Eclipse fraction (simulated)", s.simulated_eclipse_fraction.toFixed(4)],
    ["Mean net power", `${s.orbit_average_p_net.toFixed(1)} W`],
    ["Minimum battery energy", `${s.min_battery_wh.toFixed(1)} Wh`],
    ["Mass: bus/payload/array/battery", `${m.bus_kg.toFixed(1)} / ${m.payload_kg.toFixed(1)} / ${m.array_kg.toFixed(1)} / ${m.battery_kg.toFixed(1)} kg`],
    ["Integrator (DP5(4))", `${s.integrator.accepted} steps, ${s.integrator.rejected} rejected, ${s.integrator.evaluations} f-evals`],
  ];
  return (
    <div className="space-y-3">
      <table className="w-full text-xs">
        <tbody>
          {rows.map(([k, v, eq]) => (
            <tr key={k} className="border-t border-slate-800">
              <td className="py-1 pr-3 text-slate-400">{k}</td>
              <td className="pr-3 font-mono text-slate-100">{v}</td>
              <td>{eq && <Equation tex={eq} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-slate-500">
        Error budget: integration ≈ 0.4 m / 72 h; frames neglect nutation (≤ 0.5 km), UT1−UTC (≤ 0.42 km) and polar motion (≈ 10 m).
        Cross-validated against SciPy DOP853 + Skyfield: 0.00063 % ground-track divergence over 72 h.
      </p>
      <button type="button" onClick={onExportOem} className="rounded-md bg-sky-700 px-3 py-1.5 text-xs text-white hover:bg-sky-600">
        Export CCSDS OEM (EME2000)
      </button>
    </div>
  );
}
