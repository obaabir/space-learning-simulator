// Bridge to the Rust physics core (space_core::rocket_flight via WASM).

import { loadSpaceCore } from "@/lib/spaceCore";

import { effectiveThrottle, type RocketDesign, toVehicleSpec } from "./assembly";
import { TARGET_ALTITUDE_M } from "./launchRules";
import { val, type WeatherReport, windProfile } from "./weather";

export interface DesignSummary {
  engine_mass_kg: number;
  structure_mass_kg: number;
  top_mass_kg: number;
  fin_mass_kg: number;
  dry_mass_kg: number;
  propellant_kg: number;
  launch_mass_kg: number;
  liftoff_thrust_n: number;
  local_gravity_ms2: number;
  twr: number;
  total_delta_v_ms: number;
  stages: { name: string; dry_mass_kg: number; propellant_kg: number; burn_time_s: number; delta_v_ms: number }[];
}

export interface FlightSample {
  t: number;
  east: number;
  north: number;
  up: number;
  v_east: number;
  v_north: number;
  v_up: number;
  accel: number;
  mass: number;
  propellant_remaining: number;
  stage: number;
  thrust: number;
  drag: number;
  mach: number;
  density: number;
  wind_east: number;
  wind_north: number;
}

export interface FlightResult {
  samples: FlightSample[];
  detached: { stage: number; separation_t: number; track: [number, number, number, number][] }[];
  events: { t: number; kind: string; message: string }[];
  lifted_off: boolean;
  max_altitude_m: number;
  apogee_time_s: number;
  max_speed_ms: number;
  max_q_pa: number;
  max_mach: number;
  drift_at_apogee_m: number;
  max_drift_m: number;
  propellant_loaded_kg: number;
  propellant_used_kg: number;
  burnout_time_s: number;
  flight_time_s: number;
  objective_reached: boolean;
  still_air_drift_m: number;
  still_air_max_altitude_m: number;
}

/** Inputs actually used for a flight, with their provenance. */
export interface FlightConditions {
  groundTempC: number;
  groundPressureHpa: number;
  atmosphereSource: "weather provider (model current)" | "assumed ISA (15 °C, 1013.25 hPa)";
  windLayers: number;
  windSource: string;
  latitude: number;
  throttle: number;
}

export async function summarizeDesign(d: RocketDesign, latitude: number): Promise<DesignSummary | null> {
  const spec = toVehicleSpec(d);
  if (spec.stages.length === 0) return null;
  const core = await loadSpaceCore();
  return JSON.parse(core.rocket_summary(JSON.stringify(spec), latitude, effectiveThrottle(d))) as DesignSummary;
}

export async function simulateFlight(
  d: RocketDesign,
  latitude: number,
  weather: WeatherReport | null,
): Promise<{ result: FlightResult; conditions: FlightConditions }> {
  const temp = val(weather, "temperature_2m");
  const pressure = val(weather, "surface_pressure");
  const haveAtmos = temp !== null && pressure !== null;
  const layers = windProfile(weather);
  const conditions: FlightConditions = {
    groundTempC: haveAtmos ? temp : 15,
    groundPressureHpa: haveAtmos ? pressure : 1013.25,
    atmosphereSource: haveAtmos ? "weather provider (model current)" : "assumed ISA (15 °C, 1013.25 hPa)",
    windLayers: layers.length,
    windSource: layers.length
      ? `${layers.length} layers (10 m model current + forecast levels; linearly interpolated between them)`
      : "no wind data: still air assumed",
    latitude,
    throttle: effectiveThrottle(d),
  };
  const input = {
    vehicle: toVehicleSpec(d),
    atmosphere: { ground_temp_c: conditions.groundTempC, ground_pressure_hpa: conditions.groundPressureHpa },
    wind: layers.map((l) => ({ altitude_m: l.altitude_m, speed_ms: l.speed_ms, direction_from_deg: l.direction_from_deg })),
    latitude_deg: latitude,
    throttle: conditions.throttle,
    target_altitude_m: TARGET_ALTITUDE_M,
    separation_delay_s: 1.0,
    max_time_s: 900,
  };
  const core = await loadSpaceCore();
  return { result: JSON.parse(core.rocket_simulate(JSON.stringify(input))) as FlightResult, conditions };
}

/** Linear interpolation of the sample list at time t. */
export function sampleAt(samples: FlightSample[], t: number): FlightSample | null {
  if (samples.length === 0) return null;
  if (t <= samples[0].t) return samples[0];
  const last = samples[samples.length - 1];
  if (t >= last.t) return last;
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = samples[lo];
  const b = samples[hi];
  const f = (t - a.t) / (b.t - a.t);
  const mix = (x: number, y: number) => x + (y - x) * f;
  return {
    ...a,
    t,
    east: mix(a.east, b.east),
    north: mix(a.north, b.north),
    up: mix(a.up, b.up),
    v_east: mix(a.v_east, b.v_east),
    v_north: mix(a.v_north, b.v_north),
    v_up: mix(a.v_up, b.v_up),
    accel: mix(a.accel, b.accel),
    mass: mix(a.mass, b.mass),
    propellant_remaining: mix(a.propellant_remaining, b.propellant_remaining),
    thrust: a.thrust,
    mach: mix(a.mach, b.mach),
  };
}
