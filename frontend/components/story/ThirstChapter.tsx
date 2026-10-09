"use client";

import { useEffect, useState } from "react";

import Equation from "@/components/Equation";
import { loadSpaceCore } from "@/lib/spaceCore";

import { Ask, Panel, Slider, Stat, sci } from "./ui";

interface OceanDrawdown {
  volume_removed_m3: number;
  sea_level_change_m: number;
  fraction_of_ocean: number;
  equation: string;
}

/** IPCC AR6 WG1 SPM A.1.7: global mean sea-level rise 2006–2018. */
const OBSERVED_RISE_MM_PER_YEAR = 3.7;

const fmtLevel = (m: number) => {
  const a = Math.abs(m);
  return a >= 1 ? `${m.toFixed(2)} m` : a >= 1e-3 ? `${(m * 1000).toFixed(1)} mm` : `${(m * 1e6).toFixed(1)} µm`;
};

export default function ThirstChapter() {
  const [rate, setRate] = useState(1000);
  const [days, setDays] = useState(30);
  const [result, setResult] = useState<OceanDrawdown | null>(null);

  useEffect(() => {
    let live = true;
    loadSpaceCore().then((core) => {
      const r = JSON.parse(core.story_ocean(rate, days)) as OceanDrawdown;
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [rate, days]);

  const yearsOfRise = result ? Math.abs(result.sea_level_change_m * 1000) / OBSERVED_RISE_MM_PER_YEAR : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
      <Panel title="The fleet's pumps">
        <Slider label="Water taken per day" value={rate} min={1} max={1e6} log onChange={setRate} format={(v) => `${sci(v)} km³`} />
        <Slider label="Days of pumping" value={days} min={1} max={365} onChange={setDays} format={(v) => `${v} days`} />
      </Panel>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Sea level change" value={result ? fmtLevel(result.sea_level_change_m) : "…"} tone="bad" />
          <Stat label="Water taken" value={result ? `${sci(result.volume_removed_m3 / 1e9)} km³` : "…"} />
          <Stat label="Share of all ocean water" value={result ? `${sci(result.fraction_of_ocean * 100)} %` : "…"} />
          <Stat label="= years of today's sea-level rise" value={result ? yearsOfRise.toPrecision(3) : "…"} />
        </div>
        {result && <Equation block tex={result.equation} />}
        <Ask>
          The ocean looks endless from the beach. Compare the volume taken with the share of the ocean it represents: why can a tiny fraction of the
          ocean still move the shoreline? Today, melting ice adds water instead. What would that same equation say about it?
        </Ask>
        <p className="text-[11px] text-slate-500">
          Ocean area 361.9 million km² and volume 1.335 billion km³ (Eakins &amp; Sharman 2010, NOAA ETOPO1). Observed rise: IPCC AR6, 3.7 mm/yr
          (2006–2018). Ignores the land rebounding as the water load changes.
        </p>
      </div>
    </div>
  );
}
