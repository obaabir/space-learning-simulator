// Acceptance tests for the Rocket Builder game logic (Prototype 1).
// Physics (TWR, flight) is tested in Rust: crates/space_core/tests/rocket_flight.rs.

import { describe, expect, it } from "vitest";

import { DEFAULT_DESIGN, emptyStage, hasErrors, layout, type RocketDesign, stagePropellant, toVehicleSpec, validate } from "./assembly";
import { bulkDensity, PROPELLANTS } from "./catalog";
import type { DesignSummary, FlightConditions, FlightResult } from "./flight";
import { missionReport } from "./feedback";
import { estimatePrice, type PriceFeed } from "./pricing";
import { evaluateReadiness } from "./readiness";
import { sunPosition } from "./sun";
import type { WeatherReport, WeatherState } from "./weather";
import { windProfile, windToward } from "./weather";

const clone = (d: RocketDesign): RocketDesign => JSON.parse(JSON.stringify(d));

function feed(status: PriceFeed["status"] = "DEMO ESTIMATE"): PriceFeed {
  const m = (usd_per_kg: number) => ({ usd_per_kg, source: "baseline" as const, provider: "Baseline config", timestamp: null });
  return {
    currency: "USD",
    status,
    provider: "Baseline config",
    metal_timestamp: null,
    fetched_at: null,
    setup_hint: null,
    materials: { aluminum: m(2.6), copper: m(9.6), nickel: m(16.5), titanium: m(12), stainless_steel: m(3.2), carbon_composite: m(32) },
  };
}

const NOW = Date.parse("2026-10-09T06:20:00Z");

function weather(over: Partial<Record<string, number | null>> = {}, status: "fresh" | "stale" = "fresh"): WeatherState {
  const base: Record<string, number | null> = {
    temperature_2m: 25,
    relative_humidity_2m: 60,
    surface_pressure: 1010,
    pressure_msl: 1012,
    wind_speed_10m: 3,
    wind_direction_10m: 270,
    wind_gusts_10m: 5,
    cloud_cover: 20,
    precipitation: 0,
    rain: 0,
    visibility: 20_000,
    weather_code: 1,
    is_day: 1,
    ...over,
  };
  const report: WeatherReport = {
    provider: "Open-Meteo",
    license: "",
    data_source: "upstream",
    status,
    fetched_at: new Date(NOW).toISOString(),
    valid_time_local: "2026-10-09T12:15",
    valid_time_utc: "2026-10-09T06:15:00+00:00",
    update_interval_s: 900,
    age_s: 300,
    location: { latitude: 23.8, longitude: 90.4, elevation_m: 19, timezone: "Asia/Dhaka", timezone_abbreviation: "GMT+6", utc_offset_seconds: 21600 },
    current_kind: "model_current",
    current: Object.fromEntries(Object.entries(base).map(([k, v]) => [k, { value: v }])),
    winds_aloft: [{ altitude_m: 1500, speed_ms: 8, direction_deg: 250, level: "850 hPa", kind: "forecast" }],
    lightning_potential: { value: null },
    cape: { value: 300 },
    missing: Object.entries(base).filter(([, v]) => v === null).map(([k]) => k),
  };
  return { kind: "ok", report, receivedAt: NOW };
}

describe("assembly & validation", () => {
  it("default design is valid", () => {
    expect(hasErrors(validate(DEFAULT_DESIGN))).toBe(false);
  });

  it("detects engine/propellant incompatibility", () => {
    const d = clone(DEFAULT_DESIGN);
    d.stages[0].propellantId = "hydrolox";
    const issues = validate(d);
    expect(issues.some((i) => i.level === "error" && i.message.includes("incompatible with the propellant"))).toBe(true);
  });

  it("rejects tanks on a solid motor and liquid engines without tanks", () => {
    const solid = clone(DEFAULT_DESIGN);
    solid.stages[0] = { engineId: "spark-s20", propellantId: "solid", tankIds: ["tank-s"], fuelLoad: 1 };
    expect(validate(solid).some((i) => i.message.includes("solid motors carry their own propellant"))).toBe(true);
    const dry = clone(DEFAULT_DESIGN);
    dry.stages[0].tankIds = [];
    expect(validate(dry).some((i) => i.message.includes("needs at least one tank"))).toBe(true);
  });

  it("flags an empty added stage", () => {
    const d = clone(DEFAULT_DESIGN);
    d.stages.push(emptyStage());
    expect(validate(d).some((i) => i.message === "Stage 2: no engine installed.")).toBe(true);
  });

  it("fuel load scales loaded propellant (fuel + oxidiser at the mixture ratio)", () => {
    const d = clone(DEFAULT_DESIGN);
    const full = stagePropellant(d.stages[0]);
    d.stages[0].fuelLoad = 0.5;
    const half = stagePropellant(d.stages[0]);
    expect(half.total).toBeCloseTo(full.total / 2, 9);
    expect(half.oxidizer / half.fuel).toBeCloseTo(PROPELLANTS.kerolox.mixtureRatio, 9);
    expect(full.capacity).toBeCloseTo(0.3 * bulkDensity(PROPELLANTS.kerolox), 9);
  });

  it("vehicle spec: launch mass parts are consistent with the catalog", () => {
    const spec = toVehicleSpec(DEFAULT_DESIGN);
    expect(spec.stages).toHaveLength(1);
    expect(spec.stages[0].propellant_kg).toBeCloseTo(stagePropellant(DEFAULT_DESIGN.stages[0]).total, 9);
    expect(spec.top_mass_kg).toBe(10 + 6); // test payload + ogive
  });

  it("adding parts changes the 3D layout", () => {
    const d = clone(DEFAULT_DESIGN);
    const h0 = layout(d).height;
    d.stages[0].tankIds.push("tank-l");
    expect(layout(d).height).toBeGreaterThan(h0);
    d.finsId = "none";
    expect(layout(d).parts.some((p) => p.kind === "fins")).toBe(false);
  });
});

describe("Approximate Price", () => {
  it("updates when components or fuel change", () => {
    const d = clone(DEFAULT_DESIGN);
    const p0 = estimatePrice(d, feed()).total;
    d.stages[0].tankIds.push("tank-l");
    const p1 = estimatePrice(d, feed()).total;
    expect(p1).toBeGreaterThan(p0);
    d.stages[0].fuelLoad = 0.2;
    expect(estimatePrice(d, feed()).propellant).toBeLessThan(estimatePrice({ ...d, stages: [{ ...d.stages[0], fuelLoad: 1 }] }, feed()).propellant);
    d.stages.push(emptyStage());
    expect(estimatePrice(d, feed()).total).toBeGreaterThan(p1);
  });

  it("does not add material cost to engines or payloads whose price includes materials", () => {
    const d = clone(DEFAULT_DESIGN);
    const cheap = estimatePrice(d, feed());
    const expensive = { ...feed(), materials: Object.fromEntries(Object.entries(feed().materials).map(([k, v]) => [k, { ...v, usd_per_kg: v.usd_per_kg * 100 }])) } as PriceFeed;
    const pricey = estimatePrice(d, expensive);
    expect(pricey.engines).toBe(cheap.engines);
    expect(pricey.payload).toBe(cheap.payload);
    expect(pricey.rawMaterials).toBeCloseTo(cheap.rawMaterials * 100, 6);
  });

  it("carries the feed status (never LIVE for demo data)", () => {
    expect(estimatePrice(DEFAULT_DESIGN, feed()).status).toBe("DEMO ESTIMATE");
    expect(estimatePrice(DEFAULT_DESIGN, null).status).toBe("UNAVAILABLE");
  });
});

describe("launch readiness", () => {
  const base = { issues: validate(DEFAULT_DESIGN), twr: 4.5, propellantKg: 300, finsId: "small" as const, now: NOW };

  it("GO with good weather and design", () => {
    expect(evaluateReadiness({ ...base, weather: weather() }).status).toBe("GO — SIMULATION ESTIMATE");
  });

  it("low TWR is NO-GO with a reason", () => {
    const r = evaluateReadiness({ ...base, twr: 0.9, weather: weather() });
    expect(r.status).toBe("NO-GO — LAUNCH BLOCKED");
    expect(r.items.some((i) => i.message.startsWith("TWR is too low"))).toBe(true);
    expect(r.launchAllowed).toBe(false);
  });

  it("excessive wind is NO-GO; moderate wind is CAUTION", () => {
    const strong = evaluateReadiness({ ...base, weather: weather({ wind_speed_10m: 15, wind_gusts_10m: 18 }) });
    expect(strong.status).toBe("NO-GO — LAUNCH BLOCKED");
    expect(strong.items.some((i) => i.message.startsWith("Crosswind exceeds this simulation's configured limit"))).toBe(true);
    expect(evaluateReadiness({ ...base, weather: weather({ wind_speed_10m: 9 }) }).status).toBe("CAUTION — CHECK CONDITIONS");
  });

  it("missing critical weather is UNKNOWN, never GO", () => {
    const r = evaluateReadiness({ ...base, weather: weather({ wind_gusts_10m: null }) });
    expect(r.status).toBe("UNKNOWN — INSUFFICIENT DATA");
    expect(r.items.some((i) => i.message.startsWith("Launch blocked: required weather data is unavailable"))).toBe(true);
    const failed = evaluateReadiness({ ...base, weather: { kind: "error", message: "down", last: null, receivedAt: null } });
    expect(failed.status).toBe("UNKNOWN — INSUFFICIENT DATA");
    expect(evaluateReadiness({ ...base, weather: { kind: "loading" } }).status).toBe("UNKNOWN — INSUFFICIENT DATA");
  });

  it("stale weather is UNKNOWN", () => {
    expect(evaluateReadiness({ ...base, weather: weather({}, "stale") }).status).toBe("UNKNOWN — INSUFFICIENT DATA");
  });

  it("weather system OFF ignores weather; design rules still apply", () => {
    const off = evaluateReadiness({ ...base, weather: weather({ weather_code: 95, precipitation: 2 }), weatherEnabled: false });
    expect(off.status).toBe("GO — SIMULATION ESTIMATE");
    expect(evaluateReadiness({ ...base, weather: { kind: "loading" }, weatherEnabled: false }).status).toBe("GO — SIMULATION ESTIMATE");
    expect(evaluateReadiness({ ...base, twr: 0.9, weather: weather(), weatherEnabled: false }).status).toBe("NO-GO — LAUNCH BLOCKED");
  });

  it("thunderstorm and rain are NO-GO; invalid design is NO-GO", () => {
    expect(evaluateReadiness({ ...base, weather: weather({ weather_code: 95 }) }).status).toBe("NO-GO — LAUNCH BLOCKED");
    expect(evaluateReadiness({ ...base, weather: weather({ precipitation: 2 }) }).status).toBe("NO-GO — LAUNCH BLOCKED");
    const bad = clone(DEFAULT_DESIGN);
    bad.stages[0].propellantId = "methalox";
    expect(evaluateReadiness({ ...base, issues: validate(bad), weather: weather() }).status).toBe("NO-GO — LAUNCH BLOCKED");
  });
});

describe("weather helpers", () => {
  it("meteorological direction converts to the toward-vector", () => {
    const w = windToward(10, 270); // from the west → toward the east
    expect(w.east).toBeCloseTo(10, 9);
    expect(w.north).toBeCloseTo(0, 9);
  });

  it("wind profile keeps provenance and sorts by altitude", () => {
    const ws = weather();
    const p = windProfile(ws.kind === "ok" ? ws.report : null);
    expect(p[0]).toMatchObject({ altitude_m: 10, kind: "model current (10 m)" });
    expect(p[1]).toMatchObject({ altitude_m: 1500, kind: "forecast" });
  });

  it("sun is up at Dhaka local noon and down at Reykjavik 06:24 in October", () => {
    expect(sunPosition(Date.parse("2026-10-09T06:00:00Z"), 23.81, 90.41).elevation).toBeGreaterThan(55);
    expect(sunPosition(Date.parse("2026-10-09T06:24:00Z"), 64.14, -21.9).elevation).toBeLessThan(0);
  });
});

describe("learning feedback", () => {
  const summary = { twr: 0.8, liftoff_thrust_n: 6000, launch_mass_kg: 800, local_gravity_ms2: 9.79, top_mass_kg: 16, total_delta_v_ms: 900 } as DesignSummary;
  const cond: FlightConditions = { groundTempC: 25, groundPressureHpa: 1010, atmosphereSource: "weather provider (model current)", windLayers: 2, windSource: "x", latitude: 23.8, throttle: 1 };
  const result = (over: Partial<FlightResult>): FlightResult =>
    ({
      samples: [],
      detached: [],
      events: [],
      lifted_off: true,
      max_altitude_m: 0,
      apogee_time_s: 0,
      max_speed_ms: 0,
      max_q_pa: 0,
      max_mach: 0,
      drift_at_apogee_m: 0,
      max_drift_m: 0,
      propellant_loaded_kg: 100,
      propellant_used_kg: 100,
      burnout_time_s: 10,
      flight_time_s: 60,
      objective_reached: false,
      still_air_drift_m: 0,
      still_air_max_altitude_m: 0,
      ...over,
    }) as FlightResult;

  it("explains a pad abort from TWR, not an invented cause", () => {
    const r = missionReport(result({ lifted_off: false }), summary, cond, null);
    expect(r.headline).toContain("never left the pad");
    expect(r.factors[0]).toContain("did not exceed the weight");
  });

  it("reports shortfall and the override", () => {
    const r = missionReport(result({ max_altitude_m: 7000 }), { ...summary, twr: 3 }, cond, ["Gusts exceed limit."]);
    expect(r.success).toBe(false);
    expect(r.improvements[0]).toContain("3.00 km short");
    expect(r.overrideNote).toContain("TEST OVERRIDE");
    expect(r.overrideNote).not.toContain("..");
  });
});
