"use client";

import { useState } from "react";

import type { PriceBreakdown, PriceFeed } from "@/lib/game/pricing";
import { usd } from "@/lib/game/pricing";
import type { Readiness } from "@/lib/game/readiness";
import { compass, type GameLocation, localTime, val, type WeatherState, weatherText, windProfile } from "@/lib/game/weather";

const STATUS_STYLE: Record<string, string> = {
  GO: "bg-emerald-600 text-white",
  CAUTION: "bg-amber-500 text-black",
  "NO-GO": "bg-red-600 text-white",
  UNKNOWN: "bg-slate-500 text-white",
};

export const statusKey = (s: string) => s.split(" ")[0];

function PriceStatus({ status }: { status: PriceBreakdown["status"] }) {
  const cls = status === "LIVE" ? "bg-emerald-700" : status === "DELAYED" ? "bg-amber-600" : status === "UNAVAILABLE" ? "bg-red-700" : "bg-slate-600";
  return <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold text-white ${cls}`}>{status}</span>;
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-2 text-[11px]">
      <span className="text-slate-400">{k}</span>
      <span className="text-right font-mono text-slate-100">{v}</span>
    </div>
  );
}

export function PriceBadge({ price, onExpand }: { price: PriceBreakdown; onExpand: () => void }) {
  return (
    <button type="button" onClick={onExpand} className="rounded-lg border border-slate-700 bg-slate-950/85 px-3 py-2 text-left backdrop-blur hover:border-sky-500">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Approximate Price</div>
      <div className="flex items-center gap-2">
        <span className="font-mono text-base font-bold">{usd(price.total)}</span>
        <span className="text-[10px] text-slate-400">USD</span>
        <PriceStatus status={price.status} />
      </div>
      <div className="text-[9px] text-sky-300">Show panel ▸</div>
    </button>
  );
}

export default function InfoPanel({
  price,
  priceFeed,
  priceError,
  location,
  onChangeLocation,
  weather,
  weatherOn,
  onToggleWeather,
  now,
  readiness,
  checked,
  onRunCheck,
  onLaunch,
  onOverride,
  launchBusy,
  onCollapse,
}: {
  price: PriceBreakdown;
  priceFeed: PriceFeed | null;
  priceError: string | null;
  location: GameLocation;
  onChangeLocation: () => void;
  weather: WeatherState;
  weatherOn: boolean;
  onToggleWeather: () => void;
  now: number;
  readiness: Readiness;
  checked: Readiness | null;
  onRunCheck: () => void;
  onLaunch: () => void;
  onOverride: () => void;
  launchBusy: boolean;
  onCollapse: () => void;
}) {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [showWeather, setShowWeather] = useState(false);
  const report = weather.kind === "ok" ? weather.report : weather.kind === "error" ? weather.last : null;
  const clock = localTime(now, report, location.timezone);
  const wStatus = weather.kind === "loading" ? "LOADING" : weather.kind === "error" ? (report ? "STALE (ERROR)" : "ERROR") : report?.status === "stale" ? "STALE" : "FRESH";
  const wStatusCls = wStatus === "FRESH" ? "bg-emerald-700" : wStatus === "LOADING" ? "bg-slate-600" : wStatus.startsWith("STALE") ? "bg-amber-600" : "bg-red-700";
  const fmt = (k: string, unit: string, digits = 1) => {
    const v = val(report, k);
    return v === null ? <span className="text-slate-500">unavailable</span> : `${v.toFixed(digits)} ${unit}`;
  };
  const wind = val(report, "wind_speed_10m");
  const dir = val(report, "wind_direction_10m");
  const profile = windProfile(report);
  const current = checked ?? readiness;

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto rounded-lg border border-slate-700/70 bg-slate-950/80 p-2.5 backdrop-blur">
      {/* Approximate Price — always visible */}
      <section className="rounded-md border border-sky-800/70 bg-sky-950/40 p-2">
        <div className="flex items-center justify-between">
          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">Approximate Price</div>
          <button type="button" onClick={onCollapse} className="rounded bg-slate-800 px-1.5 text-[10px] hover:bg-slate-700" title="Collapse panel">
            ⇥
          </button>
        </div>
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-xl font-bold">{usd(price.total)}</span>
          <span className="text-[11px] text-slate-400">USD</span>
          <PriceStatus status={price.status} />
        </div>
        <div className="text-[10px] text-slate-400">
          {price.provider} · {price.timestamp ? new Date(price.timestamp).toLocaleString() : "no market timestamp"}
        </div>
        {priceError && <div className="text-[10px] text-red-300">Price feed error: {priceError}</div>}
        {priceFeed?.setup_hint && <div className="text-[10px] text-amber-300">{priceFeed.setup_hint}</div>}
        <button type="button" onClick={() => setShowBreakdown(!showBreakdown)} className="mt-1 text-[10px] text-sky-300 hover:underline">
          {showBreakdown ? "Hide" : "Show"} cost breakdown
        </button>
        {showBreakdown && (
          <div className="mt-1 space-y-0.5">
            <Row k="Engines (incl. materials)" v={usd(price.engines)} />
            <Row k="Tank & structure fabrication" v={usd(price.structureFabrication)} />
            <Row k="Raw materials" v={usd(price.rawMaterials)} />
            <Row k="Propellant" v={usd(price.propellant)} />
            <Row k="Payload" v={usd(price.payload)} />
            <Row k="Manufacturing & assembly" v={usd(price.integration)} />
            <div className="pt-1 text-[10px] text-slate-500">
              Materials priced from live data: {price.liveMaterialKg.toFixed(0)} kg; from baseline estimates: {price.baselineMaterialKg.toFixed(0)} kg.
            </div>
          </div>
        )}
      </section>

      {/* Location & local time */}
      <section className="space-y-0.5">
        <div className="flex items-center justify-between">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Launch location</div>
          <button type="button" onClick={onChangeLocation} className="text-[10px] text-sky-300 hover:underline">
            Change ▸
          </button>
        </div>
        <div className="text-[12px] font-semibold">{location.name}</div>
        <div className="text-[10px] text-slate-400">
          {location.latitude.toFixed(4)}°, {location.longitude.toFixed(4)}° · {report?.location.timezone ?? location.timezone ?? "timezone pending"}
        </div>
        <div className="font-mono text-[13px]">
          {clock.text} <span className="text-[10px] text-slate-400">{clock.date} (local)</span>
        </div>
      </section>

      {/* Weather */}
      <section className="space-y-0.5">
        <div className="flex items-center justify-between">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Weather</div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleWeather}
              className={`rounded px-1.5 py-0.5 text-[9px] font-bold text-white ${weatherOn ? "bg-sky-700 hover:bg-sky-600" : "bg-slate-600 hover:bg-slate-500"}`}
              title="Use weather for launch readiness and flight"
            >
              WEATHER {weatherOn ? "ON" : "OFF"}
            </button>
            <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold text-white ${wStatusCls}`}>{wStatus}</span>
          </div>
        </div>
        {!weatherOn && (
          <div className="text-[10px] text-sky-300">Weather OFF: not used for launch readiness or the flight (still air, standard ISA atmosphere).</div>
        )}
        {weather.kind === "error" && <div className="text-[10px] text-red-300">{weather.message}</div>}
        {report && (
          <>
            <div className="text-[12px]">
              {weatherText(val(report, "weather_code"))} · {fmt("temperature_2m", "°C")}
            </div>
            <Row k="Wind (10 m)" v={wind === null || dir === null ? "unavailable" : `${wind.toFixed(1)} m/s from ${compass(dir)} (${dir.toFixed(0)}°)`} />
            <Row k="Gusts" v={fmt("wind_gusts_10m", "m/s")} />
            <Row k="Precipitation" v={fmt("precipitation", "mm")} />
            <Row k="Cloud cover" v={fmt("cloud_cover", "%", 0)} />
            <Row k="Visibility" v={val(report, "visibility") === null ? <span className="text-slate-500">unavailable</span> : `${(val(report, "visibility")! / 1000).toFixed(1)} km`} />
            <div className="text-[10px] text-slate-500">
              {report.provider} · model current (not a station measurement) · valid {report.valid_time_local} local · fetched{" "}
              {new Date(report.fetched_at).toLocaleTimeString()}
            </div>
            <button type="button" onClick={() => setShowWeather(!showWeather)} className="text-[10px] text-sky-300 hover:underline">
              {showWeather ? "Hide" : "Show"} details & wind profile
            </button>
            {showWeather && (
              <div className="space-y-0.5">
                <Row k="Humidity" v={fmt("relative_humidity_2m", "%", 0)} />
                <Row k="Surface pressure" v={fmt("surface_pressure", "hPa", 0)} />
                <Row k="Sea-level pressure" v={fmt("pressure_msl", "hPa", 0)} />
                <Row k="Lightning potential" v={report.lightning_potential.value === null ? <span className="text-slate-500">not supplied here</span> : `${report.lightning_potential.value} J/kg`} />
                <Row k="CAPE" v={report.cape.value === null ? <span className="text-slate-500">unavailable</span> : `${report.cape.value} J/kg`} />
                <div className="pt-1 text-[10px] font-bold text-slate-400">Wind profile (altitude above site)</div>
                {profile.map((l) => (
                  <div key={l.level} className="flex justify-between text-[10px]">
                    <span className="text-slate-400">
                      {l.altitude_m >= 1000 ? `${(l.altitude_m / 1000).toFixed(1)} km` : `${l.altitude_m.toFixed(0)} m`} ({l.level})
                    </span>
                    <span className="font-mono">
                      {l.speed_ms.toFixed(1)} m/s {compass(l.direction_from_deg)} · <span className="text-slate-500">{l.kind}</span>
                    </span>
                  </div>
                ))}
                <div className="text-[10px] text-slate-500">Values between levels are estimated by linear interpolation. {report.license}</div>
                {report.missing.length > 0 && <div className="text-[10px] text-amber-300">Not supplied by provider: {report.missing.join(", ")}</div>}
              </div>
            )}
          </>
        )}
      </section>

      {/* Launch readiness */}
      <section className="space-y-1">
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Launch readiness</div>
        <div className={`rounded px-2 py-1 text-center text-[11px] font-bold ${STATUS_STYLE[statusKey(current.status)]}`}>{current.status}</div>
        <div className="text-[10px] text-slate-500">
          {checked ? `Checked ${new Date(checked.checkedAt).toLocaleTimeString()} · educational rules for this fictional rocket` : "Live preview · run the check before launch"}
        </div>
        <div className="max-h-36 space-y-0.5 overflow-y-auto">
          {current.items
            .filter((i) => i.level !== "ok")
            .map((i, k) => (
              <div key={k} className={`text-[10px] ${i.level === "nogo" ? "text-red-300" : i.level === "unknown" ? "text-slate-300" : "text-amber-300"}`}>
                {i.level === "nogo" ? "✖" : i.level === "unknown" ? "?" : "⚠"} {i.message}
              </div>
            ))}
          {current.items.every((i) => i.level === "ok") && <div className="text-[10px] text-emerald-300">All configured checks passed.</div>}
        </div>
        <div className="flex gap-1">
          <button type="button" onClick={onRunCheck} className="flex-1 rounded bg-slate-700 px-2 py-1.5 text-[11px] font-semibold hover:bg-slate-600">
            RUN READINESS CHECK
          </button>
          <button
            type="button"
            disabled={!checked || !checked.launchAllowed || launchBusy}
            onClick={onLaunch}
            className="flex-1 rounded bg-emerald-600 px-2 py-1.5 text-[11px] font-bold hover:bg-emerald-500 disabled:opacity-35"
          >
            START COUNTDOWN
          </button>
        </div>
        {checked && !checked.launchAllowed && (
          <button type="button" onClick={onOverride} disabled={launchBusy} className="w-full rounded border border-amber-600 px-2 py-1 text-[10px] text-amber-300 hover:bg-amber-950/50 disabled:opacity-35">
            Sandbox TEST OVERRIDE…
          </button>
        )}
      </section>
    </div>
  );
}
