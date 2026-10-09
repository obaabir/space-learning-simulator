"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { buildConfig, defaultConfig, fetchWeather, jdToDate, loadSpaceCore, runMission } from "@/lib/spaceCore";
import type { DesignInputs, Layer, MissionConfig, MissionResult, WeatherSample } from "@/lib/types";

import DesignPanel from "./DesignPanel";
import Globe from "./Globe";
import TelemetryDrawer from "./TelemetryDrawer";

// Productive failure: the starting design is plausible but will not image the
// flood. Students discover why and iterate.
const INITIAL: DesignInputs = {
  altitudeKm: 500,
  inclinationDeg: 45,
  raanDeg: 0,
  payload: "optical",
  opsMode: "target_only",
  dutyCycle: 0.5,
  arrayArea: 2.0,
  batteryWh: 800,
  durationDays: 3,
  realWeather: true,
};

const WEATHER_DAYS = 7;

export default function Simulator() {
  const [layer, setLayer] = useState<Layer>("learning");
  const [inputs, setInputs] = useState<DesignInputs>(INITIAL);
  const [base, setBase] = useState<MissionConfig | null>(null);
  const [weather, setWeather] = useState<{ samples: WeatherSample[]; source: string } | null>(null);
  const [result, setResult] = useState<MissionResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [precip, setPrecip] = useState(false);
  const [dayNight, setDayNight] = useState(false);

  useEffect(() => {
    defaultConfig()
      .then(setBase)
      .catch((e: unknown) => setError(`Physics core failed to load: ${String(e)}`));
  }, []);

  useEffect(() => {
    if (!base) return;
    fetchWeather(base.epoch_jd, WEATHER_DAYS)
      .then(setWeather)
      .catch(() => setWeather({ samples: [], source: "unavailable (clear sky assumed)" }));
  }, [base]);

  const config = useMemo(
    () => (base ? buildConfig(base, inputs, weather?.samples ?? []) : null),
    [base, inputs, weather],
  );

  useEffect(() => {
    if (!config) return;
    const id = setTimeout(() => {
      runMission(config)
        .then((r) => {
          setResult(r);
          setError(null);
        })
        .catch((e: unknown) => setError(String(e)));
    }, 200);
    return () => clearTimeout(id);
  }, [config]);

  const epoch = base ? jdToDate(base.epoch_jd) : null;
  const epochIso = epoch?.toISOString() ?? "2022-06-17T00:00:00Z";

  async function exportOem() {
    if (!config) return;
    const core = await loadSpaceCore();
    const nowJd = Date.now() / 86_400_000 + 2_440_587.5;
    const text = core.export_oem(JSON.stringify(config), "SYLHET-WATCH", nowJd);
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "sylhet_watch.oem";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex h-dvh flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center gap-4 border-b border-slate-800 px-4 py-2">
        <div>
          <h1 className="text-sm font-semibold">Watch Over Bangladesh</h1>
          <p className="text-xs text-slate-400">
            Design a satellite that can image the June 2022 Sylhet Basin floods · epoch {epochIso.slice(0, 10)}
          </p>
        </div>
        <Link href="/launch-site" className="ml-auto rounded-md border border-sky-700 px-3 py-1 text-xs text-sky-300 hover:bg-sky-950/40">
          Texas launch site →
        </Link>
        <Link href="/story" className="rounded-md border border-amber-700 px-3 py-1 text-xs text-amber-300 hover:bg-amber-950/40">
          Story: The Thaw →
        </Link>
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={dayNight} onChange={(e) => setDayNight(e.target.checked)} className="accent-sky-400" />
          Day/night
        </label>
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={precip} onChange={(e) => setPrecip(e.target.checked)} className="accent-sky-400" />
          IMERG rain overlay
        </label>
        <div className="grid grid-flow-col rounded-md border border-slate-700 text-xs">
          {(["learning", "research"] as Layer[]).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLayer(l)}
              className={`px-3 py-1 capitalize ${layer === l ? "bg-sky-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}
            >
              {l}
            </button>
          ))}
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside className="max-h-[35dvh] shrink-0 overflow-y-auto border-b border-slate-800 p-4 md:max-h-none md:w-80 md:border-b-0 md:border-r">
          <DesignPanel inputs={inputs} onChange={setInputs} weatherSource={weather?.source ?? null} />
        </aside>
        <main className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-48 flex-1">
            <Globe result={result} epochIso={epochIso} imageryDate={epochIso.slice(0, 10)} showPrecipitation={precip} dayNight={dayNight} />
            {error && (
              <div className="absolute left-3 top-3 max-w-md rounded-md bg-red-950/90 p-3 text-xs text-red-200">{error}</div>
            )}
          </div>
          <div className="h-[38%] max-h-80 min-h-36 shrink-0 border-t border-slate-800 bg-slate-950">
            {result && base ? (
              <TelemetryDrawer
                result={result}
                inputs={inputs}
                layer={layer}
                floorWh={inputs.batteryWh * (1 - base.power.max_depth_of_discharge)}
                onExportOem={exportOem}
              />
            ) : (
              <div className="grid h-full place-items-center text-xs text-slate-500">Running physics core…</div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
