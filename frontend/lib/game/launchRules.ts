// Launch-readiness thresholds for the FICTIONAL Prototype 1 sounding rocket.
// Educational rules for this game only — NOT real-world launch criteria.
// Edit freely; lib/game/readiness.ts reads everything from here.

export const LAUNCH_RULES = {
  /** Liftoff thrust-to-weight ratio. */
  twr: { noGoBelow: 1.15, cautionBelow: 1.5 },
  /** Sustained 10 m wind (crosswind for a vertical launch) [m/s]. */
  surfaceWindMs: { cautionAbove: 8, noGoAbove: 12 },
  /** 10 m gusts [m/s]. */
  gustMs: { cautionAbove: 11, noGoAbove: 16 },
  /** Gust caution threshold when no fins are fitted (low passive stability) [m/s]. */
  noFinsGustCautionAbove: 6,
  /** Winds aloft up to `maxAltitudeM` [m/s]. */
  upperWindMs: { maxAltitudeM: 12_000, cautionAbove: 30, noGoAbove: 45 },
  temperatureC: { noGoBelow: -10, noGoAbove: 40, cautionBelow: 0, cautionAbove: 35 },
  surfacePressureHpa: { cautionBelow: 850 },
  /** Precipitation in the last model interval [mm]. */
  precipitationMm: { cautionAbove: 0, noGoAbove: 0.5 },
  visibilityM: { noGoBelow: 1_000, cautionBelow: 3_000 },
  /** Cloud cover above this blocks optical tracking of the flight [%]. */
  cloudCoverPct: { cautionAbove: 90 },
  /** WMO weather codes for thunderstorms. */
  thunderstormCodes: [95, 96, 99],
  /** Convective available potential energy: thunderstorm-environment indicator [J/kg]. */
  capeJkg: { cautionAbove: 1_500 },
  /** Lightning potential index, when the provider supplies it [J/kg]. */
  lightningPotentialJkg: { noGoAbove: 1 },
  /** Weather older than this is stale and makes the status UNKNOWN [s]. */
  weatherMaxAgeS: 3_600,
  /** Weather variables without which the decision is UNKNOWN. */
  criticalWeather: ["temperature_2m", "surface_pressure", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m"],
} as const;

/** Mission objective (Prototype 1). */
export const TARGET_ALTITUDE_M = 10_000;
