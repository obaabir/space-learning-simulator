// LAUNCH READINESS evaluation. Every reason cites the rule that produced it;
// thresholds live in launchRules.ts. Missing or stale critical weather can
// never yield GO.

import { hasErrors, type Issue } from "./assembly";
import { finsById, type FinsId } from "./catalog";
import { LAUNCH_RULES as R } from "./launchRules";
import { type WeatherState, val } from "./weather";

export type ReadinessStatus = "GO — SIMULATION ESTIMATE" | "CAUTION — CHECK CONDITIONS" | "NO-GO — LAUNCH BLOCKED" | "UNKNOWN — INSUFFICIENT DATA";

export interface ReadinessItem {
  level: "ok" | "caution" | "nogo" | "unknown";
  area: "Rocket" | "Propulsion" | "Weather" | "Data";
  message: string;
}

export interface Readiness {
  status: ReadinessStatus;
  items: ReadinessItem[];
  /** Normal launch permitted (GO or CAUTION). */
  launchAllowed: boolean;
  checkedAt: number;
}

export function evaluateReadiness(args: {
  issues: Issue[];
  twr: number | null;
  propellantKg: number;
  finsId: FinsId;
  weather: WeatherState;
  now: number;
  /** Weather system switch; when false, weather is not part of the check. */
  weatherEnabled?: boolean;
}): Readiness {
  const items: ReadinessItem[] = [];
  const add = (level: ReadinessItem["level"], area: ReadinessItem["area"], message: string) => items.push({ level, area, message });

  // Rocket configuration.
  for (const i of args.issues) add(i.level === "error" ? "nogo" : "caution", "Rocket", i.message);
  if (!hasErrors(args.issues)) add("ok", "Rocket", "Configuration valid.");

  // Propulsion.
  if (args.propellantKg <= 0) add("nogo", "Propulsion", "No propellant loaded.");
  if (args.twr === null) add("unknown", "Propulsion", "TWR could not be computed for this configuration.");
  else if (args.twr < R.twr.noGoBelow)
    add("nogo", "Propulsion", `TWR is too low for the selected launch configuration (${args.twr.toFixed(2)} < ${R.twr.noGoBelow}).`);
  else if (args.twr < R.twr.cautionBelow) add("caution", "Propulsion", `TWR ${args.twr.toFixed(2)} is marginal (rule: ≥ ${R.twr.cautionBelow} preferred).`);
  else add("ok", "Propulsion", `TWR ${args.twr.toFixed(2)} at liftoff.`);

  // Weather data availability and freshness.
  const weatherOn = args.weatherEnabled ?? true;
  if (!weatherOn) add("ok", "Weather", "Weather system OFF: weather is not used for this check or the flight.");
  const ws = args.weather;
  const report = !weatherOn ? null : ws.kind === "ok" ? ws.report : ws.kind === "error" ? ws.last : null;
  if (weatherOn && ws.kind === "loading") add("unknown", "Data", "Weather is still loading.");
  if (weatherOn && ws.kind === "error") {
    add("unknown", "Data", report ? `Weather provider error (${ws.message}); only stale cached data is available.` : "Launch blocked: required weather data is unavailable.");
  }
  if (report) {
    const ageS = report.valid_time_utc ? (args.now - Date.parse(report.valid_time_utc)) / 1000 : null;
    if (report.status === "stale" || ageS === null || ageS > R.weatherMaxAgeS) {
      add("unknown", "Data", `Weather data is stale (valid ${report.valid_time_local ?? "?"} local); a decision needs fresh data.`);
    }
    const missingCritical = R.criticalWeather.filter((k) => val(report, k) === null);
    if (missingCritical.length) add("unknown", "Data", `Launch blocked: required weather data is unavailable (${missingCritical.join(", ")}).`);

    const wind = val(report, "wind_speed_10m");
    const gust = val(report, "wind_gusts_10m");
    if (wind !== null) {
      if (wind > R.surfaceWindMs.noGoAbove) add("nogo", "Weather", `Crosswind exceeds this simulation's configured limit (${wind.toFixed(1)} > ${R.surfaceWindMs.noGoAbove} m/s).`);
      else if (wind > R.surfaceWindMs.cautionAbove) add("caution", "Weather", `Surface wind ${wind.toFixed(1)} m/s is above the ${R.surfaceWindMs.cautionAbove} m/s caution level.`);
      else add("ok", "Weather", `Surface wind ${wind.toFixed(1)} m/s within limits.`);
    }
    if (gust !== null) {
      if (gust > R.gustMs.noGoAbove) add("nogo", "Weather", `Gusts ${gust.toFixed(1)} m/s exceed the ${R.gustMs.noGoAbove} m/s limit.`);
      else if (gust > R.gustMs.cautionAbove) add("caution", "Weather", `Gusts ${gust.toFixed(1)} m/s are above the ${R.gustMs.cautionAbove} m/s caution level.`);
      else if (finsById(args.finsId).stability === "low" && gust > R.noFinsGustCautionAbove)
        add("caution", "Weather", `No fins fitted: gusts ${gust.toFixed(1)} m/s exceed the ${R.noFinsGustCautionAbove} m/s limit for a low-stability vehicle.`);
    }
    const aloft = report.winds_aloft.filter((w) => w.altitude_m <= R.upperWindMs.maxAltitudeM);
    if (aloft.length === 0) add("caution", "Weather", "No upper-level wind profile available: flight uses the surface wind at all heights.");
    else {
      const worst = aloft.reduce((a, b) => (b.speed_ms > a.speed_ms ? b : a));
      if (worst.speed_ms > R.upperWindMs.noGoAbove) add("nogo", "Weather", `Wind aloft ${worst.speed_ms.toFixed(0)} m/s at ${(worst.altitude_m / 1000).toFixed(1)} km exceeds the ${R.upperWindMs.noGoAbove} m/s limit.`);
      else if (worst.speed_ms > R.upperWindMs.cautionAbove) add("caution", "Weather", `Wind aloft ${worst.speed_ms.toFixed(0)} m/s at ${(worst.altitude_m / 1000).toFixed(1)} km (caution above ${R.upperWindMs.cautionAbove} m/s).`);
    }
    const temp = val(report, "temperature_2m");
    if (temp !== null) {
      if (temp < R.temperatureC.noGoBelow || temp > R.temperatureC.noGoAbove) add("nogo", "Weather", `Temperature ${temp.toFixed(1)} °C is outside ${R.temperatureC.noGoBelow}…${R.temperatureC.noGoAbove} °C.`);
      else if (temp < R.temperatureC.cautionBelow || temp > R.temperatureC.cautionAbove) add("caution", "Weather", `Temperature ${temp.toFixed(1)} °C is near the operating limits.`);
    }
    const pressure = val(report, "surface_pressure");
    if (pressure !== null && pressure < R.surfacePressureHpa.cautionBelow) add("caution", "Weather", `Low surface pressure ${pressure.toFixed(0)} hPa.`);
    const precip = val(report, "precipitation");
    if (precip === null) add("caution", "Data", "Precipitation not reported by the provider.");
    else if (precip > R.precipitationMm.noGoAbove) add("nogo", "Weather", `Precipitation ${precip} mm exceeds the ${R.precipitationMm.noGoAbove} mm limit.`);
    else if (precip > R.precipitationMm.cautionAbove) add("caution", "Weather", `Light precipitation (${precip} mm).`);
    const vis = val(report, "visibility");
    if (vis === null) add("caution", "Data", "Visibility not reported by the provider.");
    else if (vis < R.visibilityM.noGoBelow) add("nogo", "Weather", `Visibility ${vis.toFixed(0)} m is below the ${R.visibilityM.noGoBelow} m limit.`);
    else if (vis < R.visibilityM.cautionBelow) add("caution", "Weather", `Visibility ${vis.toFixed(0)} m (caution below ${R.visibilityM.cautionBelow} m).`);
    const cloud = val(report, "cloud_cover");
    if (cloud !== null && cloud > R.cloudCoverPct.cautionAbove) add("caution", "Weather", `Cloud cover ${cloud}% blocks optical tracking of the flight.`);
    const code = val(report, "weather_code");
    if (code !== null && (R.thunderstormCodes as readonly number[]).includes(code)) add("nogo", "Weather", "Thunderstorm reported (WMO weather code): lightning risk.");
    const lpi = report.lightning_potential.value;
    if (lpi !== null && lpi > R.lightningPotentialJkg.noGoAbove) add("nogo", "Weather", `Lightning potential ${lpi} J/kg exceeds the ${R.lightningPotentialJkg.noGoAbove} J/kg limit.`);
    const cape = report.cape.value;
    if (cape !== null && cape > R.capeJkg.cautionAbove) add("caution", "Weather", `CAPE ${cape.toFixed(0)} J/kg indicates convective instability (thunderstorm environment).`);
  }

  const has = (l: ReadinessItem["level"]) => items.some((i) => i.level === l);
  const status: ReadinessStatus = has("nogo")
    ? "NO-GO — LAUNCH BLOCKED"
    : has("unknown")
      ? "UNKNOWN — INSUFFICIENT DATA"
      : has("caution")
        ? "CAUTION — CHECK CONDITIONS"
        : "GO — SIMULATION ESTIMATE";
  return { status, items, launchAllowed: status.startsWith("GO") || status.startsWith("CAUTION"), checkedAt: args.now };
}
