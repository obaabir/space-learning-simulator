// Loader for the Rust physics core compiled to WebAssembly (public/wasm).
// All physics happens in Rust; this module only marshals JSON.

import type { DesignInputs, MissionConfig, MissionResult, WeatherSample } from "./types";

interface SpaceCoreWasm {
  default: (input?: { module_or_path: string }) => Promise<unknown>;
  default_config(): string;
  run_mission(configJson: string): string;
  classify_insertion(altitudeM: number, speedMs: number, flightPathDeg: number): string;
  circular_velocity(altitudeM: number): number;
  nodal_precession_deg_per_day(altitudeM: number, e: number, inclinationDeg: number): number;
  sun_synchronous_inclination_deg(altitudeM: number, e: number): number;
  export_oem(configJson: string, objectName: string, creationJd: number): string;
  story_hohmann(alt1M: number, alt2M: number): string;
  story_intercept(inputJson: string): string;
  story_link_budget(inputJson: string): string;
  story_glacier(inputJson: string): string;
  story_ocean(rateKm3PerDay: number, days: number): string;
  vehicle_performance(vehicleJson: string, targetAltitudeM: number, latitudeDeg: number, lossesMs: number): string;
  rocket_summary(vehicleJson: string, latitudeDeg: number, throttle: number): string;
  rocket_simulate(inputJson: string): string;
}

let loading: Promise<SpaceCoreWasm> | null = null;

export type { SpaceCoreWasm };

export function loadSpaceCore(): Promise<SpaceCoreWasm> {
  loading ??= (async () => {
    const url = "/wasm/space_core.js";
    const mod = (await import(/* webpackIgnore: true */ url)) as SpaceCoreWasm;
    await mod.default({ module_or_path: "/wasm/space_core_bg.wasm" });
    return mod;
  })();
  return loading;
}

const DEG = Math.PI / 180;
const R_EARTH = 6_378_137.0;
const DAY = 86_400;

export const jdToDate = (jd: number) => new Date((jd - 2_440_587.5) * DAY * 1000);

export function buildConfig(base: MissionConfig, d: DesignInputs, weather: WeatherSample[]): MissionConfig {
  return {
    ...base,
    orbit: { a: R_EARTH + d.altitudeKm * 1000, e: 0, i: d.inclinationDeg * DEG, raan: d.raanDeg * DEG, argp: 0, nu: 0 },
    payload: d.payload,
    ops: d.opsMode === "duty_cycle" ? { mode: "duty_cycle", fraction: d.dutyCycle } : { mode: "target_only" },
    power: { ...base.power, array_area: d.arrayArea, battery_capacity_wh: d.batteryWh },
    duration: d.durationDays * DAY,
    weather: d.realWeather ? weather : [],
  };
}

export async function runMission(config: MissionConfig): Promise<MissionResult> {
  const core = await loadSpaceCore();
  return JSON.parse(core.run_mission(JSON.stringify(config))) as MissionResult;
}

export async function defaultConfig(): Promise<MissionConfig> {
  const core = await loadSpaceCore();
  return JSON.parse(core.default_config()) as MissionConfig;
}

/** Hourly weather from the backend, converted to seconds after the epoch. */
export async function fetchWeather(epochJd: number, days: number): Promise<{ samples: WeatherSample[]; source: string }> {
  const start = jdToDate(epochJd);
  const end = new Date(start.getTime() + (Math.ceil(days) - 1) * DAY * 1000);
  const iso = (x: Date) => x.toISOString().slice(0, 10);
  const r = await fetch(`/api/weather/sylhet?start=${iso(start)}&end=${iso(end)}`);
  if (!r.ok) throw new Error(`weather ${r.status}`);
  const body = (await r.json()) as {
    data_source: string;
    samples: { time: string; cloud_fraction: number; rain_rate_mm_h: number }[];
  };
  return {
    source: body.data_source,
    samples: body.samples.map((s) => ({
      t: (Date.parse(s.time) - start.getTime()) / 1000,
      cloud_fraction: s.cloud_fraction,
      rain_rate: s.rain_rate_mm_h,
    })),
  };
}
