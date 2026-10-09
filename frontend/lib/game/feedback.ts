// Mission report and learning feedback. Every statement is derived from the
// simulation result and the inputs actually used; no cause is asserted that
// the simulation cannot support.

import type { DesignSummary, FlightConditions, FlightResult } from "./flight";
import { TARGET_ALTITUDE_M } from "./launchRules";

export interface MissionReport {
  success: boolean;
  headline: string;
  stats: [string, string][];
  factors: string[];
  improvements: string[];
  overrideNote: string | null;
}

const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m.toFixed(0)} m`);

export function missionReport(
  r: FlightResult,
  s: DesignSummary,
  c: FlightConditions,
  overridden: string[] | null,
): MissionReport {
  const success = r.objective_reached;
  const usedPct = r.propellant_loaded_kg > 0 ? (100 * r.propellant_used_kg) / r.propellant_loaded_kg : 0;
  const stats: [string, string][] = [
    ["Objective (10 km apogee)", success ? "ACHIEVED" : "NOT ACHIEVED"],
    ["Maximum altitude", km(r.max_altitude_m)],
    ["Time to apogee", `${r.apogee_time_s.toFixed(1)} s`],
    ["Maximum velocity", `${r.max_speed_ms.toFixed(0)} m/s (Mach ${r.max_mach.toFixed(2)})`],
    ["Maximum dynamic pressure", `${(r.max_q_pa / 1000).toFixed(1)} kPa`],
    ["Fuel used", `${r.propellant_used_kg.toFixed(0)} of ${r.propellant_loaded_kg.toFixed(0)} kg (${usedPct.toFixed(0)} %)`],
    ["Horizontal drift at apogee", km(r.drift_at_apogee_m)],
    ["Maximum horizontal drift", km(r.max_drift_m)],
    ["Flight time", `${r.flight_time_s.toFixed(0)} s`],
    ["Liftoff TWR", s.twr.toFixed(2)],
    ["Ideal Δv (no drag, no gravity)", `${s.total_delta_v_ms.toFixed(0)} m/s`],
  ];

  const factors: string[] = [];
  if (!r.lifted_off) {
    factors.push(
      `Liftoff thrust (${(s.liftoff_thrust_n / 1000).toFixed(1)} kN at sea level) did not exceed the weight (${((s.launch_mass_kg * s.local_gravity_ms2) / 1000).toFixed(1)} kN); TWR was ${s.twr.toFixed(2)}.`,
    );
  } else {
    factors.push(`Engines burned ${usedPct.toFixed(0)} % of the loaded propellant; burnout at ${r.burnout_time_s.toFixed(1)} s.`);
    const calmDiff = r.max_altitude_m - r.still_air_max_altitude_m;
    if (r.max_drift_m > 1) {
      factors.push(
        `Wind drift: the same rocket in still air drifts ${km(r.still_air_drift_m)}; with this wind profile it drifted up to ${km(r.max_drift_m)} (aerodynamic drag on the wind-relative airspeed).`,
      );
    }
    if (Math.abs(calmDiff) > 1) factors.push(`Wind changed apogee by ${calmDiff > 0 ? "+" : ""}${calmDiff.toFixed(0)} m versus still air.`);
    if (r.max_mach > 0.8) {
      const regime = r.max_mach >= 5 ? "hypersonic" : r.max_mach >= 1.2 ? "supersonic" : "transonic";
      factors.push(
        `Peak speed was ${regime} (Mach ${r.max_mach.toFixed(2)}).${r.max_mach > 1.2 ? " The rocket passed through the transonic region (Mach 0.8–1.2), where drag rises sharply in this model." : " Drag rises sharply near Mach 1 in this model."}`,
      );
    }
  }
  factors.push(`Atmosphere: ${c.atmosphereSource}. Wind: ${c.windSource}.`);

  const improvements: string[] = [];
  if (!r.lifted_off) {
    improvements.push("Raise TWR above about 1.5: fit a more powerful first-stage engine, use fewer or smaller tanks, or reduce the fuel load.");
  } else if (!success) {
    const shortfall = TARGET_ALTITUDE_M - r.max_altitude_m;
    improvements.push(`You were ${km(shortfall)} short. Add propellant (a larger tank or higher fuel load) or a second stage to increase Δv.`);
    if (s.top_mass_kg > 20) improvements.push("A lighter payload raises the mass ratio and Δv.");
    improvements.push("A lower-drag nose cone (ogive) and smaller fins reduce drag losses.");
  } else {
    const margin = r.max_altitude_m - TARGET_ALTITUDE_M;
    if (margin > 20_000) improvements.push(`You overshot the target by ${km(margin)}: a smaller tank or lower fuel load could reach 10 km at lower cost.`);
    else improvements.push("Good margin. Try a cheaper configuration that still reaches 10 km.");
  }
  if (r.max_drift_m > 2000) improvements.push("Large drift: in this simulation drift comes from crosswind drag, so calmer winds reduce it.");

  return {
    success,
    headline: !r.lifted_off ? "Pad abort: the rocket never left the pad" : success ? "Mission success: 10 km reached" : "Mission not achieved",
    stats,
    factors,
    improvements,
    overrideNote: overridden && overridden.length
      ? `TEST OVERRIDE was used. Readiness warnings ignored: ${overridden.map((m) => m.replace(/\.+$/, "")).join(" · ")}. This is a sandbox result, not a safety approval.`
      : null,
  };
}
