"use client";

import { useEffect, useState } from "react";

import Equation from "@/components/Equation";
import { loadSpaceCore } from "@/lib/spaceCore";
import { SCENARIOS, WARMING_TO_DATE, YEARS_TO_2090 } from "@/lib/story";

import { Ask, Panel, Slider, Stat } from "./ui";

interface GlacierYear {
  year: number;
  mean_temp_c: number;
  ice_remaining_m: number;
  melt_m_we: number;
}
interface GlacierResult {
  years_to_exposure: number | null;
  series: GlacierYear[];
  equation: string;
}

const MAX_YEARS = 3000;

export default function ThawChapter() {
  const [scenario, setScenario] = useState<(typeof SCENARIOS)[number]["id"]>("SSP2-4.5");
  const [ice, setIce] = useState(150);
  const [siteTemp, setSiteTemp] = useState(-6);
  const [ddf, setDdf] = useState(7);
  const [accumulation, setAccumulation] = useState(0.6);
  const [result, setResult] = useState<GlacierResult | null>(null);

  const s = SCENARIOS.find((x) => x.id === scenario)!;
  const extraWarming = s.warming2100 - WARMING_TO_DATE;

  useEffect(() => {
    let live = true;
    loadSpaceCore().then((core) => {
      const r = JSON.parse(
        core.story_glacier(
          JSON.stringify({
            ice_thickness_m: ice,
            mean_annual_temp_c: siteTemp,
            annual_amplitude_c: 8,
            warming_rate_c_per_year: extraWarming / YEARS_TO_2090,
            max_warming_c: extraWarming,
            ddf_ice_mm: ddf,
            accumulation_m_we: accumulation,
            max_years: MAX_YEARS,
          }),
        ),
      ) as GlacierResult;
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [ice, siteTemp, ddf, accumulation, extraWarming]);

  const last = result?.series.at(-1);
  const freed = result?.years_to_exposure != null;

  return (
    <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
      <Panel title="Your planet's future">
        <div className="grid gap-1">
          {SCENARIOS.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => setScenario(x.id)}
              className={`rounded-md px-3 py-1.5 text-left text-xs ${scenario === x.id ? "bg-amber-600 text-white" : "bg-slate-900 text-slate-300 hover:bg-slate-800"}`}
            >
              {x.label} · +{x.warming2100} °C by 2090
            </button>
          ))}
        </div>
        <Slider label="Ice above the UFO" value={ice} min={20} max={500} step={5} onChange={setIce} format={(v) => `${v} m`} />
        <Slider label="Mean temperature at the site today" value={siteTemp} min={-15} max={-1} step={0.5} onChange={setSiteTemp} format={(v) => `${v} °C`} />
        <Slider label="Degree-day factor (ice)" value={ddf} min={4} max={14} step={0.5} onChange={setDdf} format={(v) => `${v} mm/°C/day`} />
        <Slider label="Snowfall (water equivalent)" value={accumulation} min={0} max={2} step={0.05} onChange={setAccumulation} format={(v) => `${v.toFixed(2)} m/yr`} />
      </Panel>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Aliens freed after" value={freed ? `${result!.years_to_exposure} yr` : `> ${MAX_YEARS} yr`} tone={freed ? "bad" : "good"} />
          <Stat label="Site temp. at the end" value={last ? `${last.mean_temp_c.toFixed(1)} °C` : "…"} />
          <Stat label="Melt in final year" value={last ? `${last.melt_m_we.toFixed(2)} m` : "…"} />
          <Stat label="Ice left" value={last ? `${last.ice_remaining_m.toFixed(0)} m` : "…"} />
        </div>
        {result && <IceChart series={result.series} initial={ice} />}
        {result && <Equation block tex={result.equation} />}
        <Ask>
          {freed
            ? "The ice is gone. Which mattered more for how fast it went: the thickness of the ice, or how many days each year climb above 0 °C? Try halving one and then the other."
            : "The ice survives. Melt only happens on days above 0 °C. What has to change at this site for summer days to cross that line, and which of your choices controls it?"}
        </Ask>
        <p className="text-[11px] text-slate-500">
          Model: positive-degree-day melt (Hock 2003), one point on the glacier, no ice flow, constant snowfall, warming held flat after
          2090. Scenarios: IPCC AR6 SPM Table SPM.1.
        </p>
      </div>
    </div>
  );
}

function IceChart({ series, initial }: { series: GlacierYear[]; initial: number }) {
  const W = 600;
  const H = 150;
  const n = series.length;
  const maxIce = Math.max(initial, ...series.map((s) => s.ice_remaining_m));
  const x = (i: number) => 40 + (i / Math.max(1, n - 1)) * (W - 50);
  const y = (h: number) => 10 + (1 - h / maxIce) * (H - 30);
  const d = series.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(s.ice_remaining_m).toFixed(1)}`).join("");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Ice thickness over time">
      <path d={`${d}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`} className="fill-sky-500/20" />
      <path d={d} className="fill-none stroke-sky-300" strokeWidth={1.5} />
      <line x1={40} x2={W - 10} y1={y(0)} y2={y(0)} className="stroke-slate-600" />
      <text x={4} y={y(maxIce) + 4} className="fill-slate-400 text-[10px]">
        {Math.round(maxIce)} m
      </text>
      <text x={4} y={y(0)} className="fill-slate-400 text-[10px]">
        0
      </text>
      <text x={W - 10} y={H - 4} textAnchor="end" className="fill-slate-400 text-[10px]">
        year {series.at(-1)?.year ?? 0}
      </text>
      <text x={40} y={H - 4} className="fill-slate-400 text-[10px]">
        now
      </text>
    </svg>
  );
}
