// Low-precision solar position (NOAA / Astronomical Almanac algorithm,
// ≈0.01° over 1950–2050) for scene lighting from the launch site's real time.

const DEG = Math.PI / 180;

export interface SunPosition {
  /** Elevation above the horizon [deg]. */
  elevation: number;
  /** Azimuth clockwise from north [deg]. */
  azimuth: number;
}

export function sunPosition(utcMs: number, latDeg: number, lonDeg: number): SunPosition {
  const jd = utcMs / 86_400_000 + 2_440_587.5;
  const n = jd - 2_451_545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * n) * DEG;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (gmst * 15 + lonDeg) * DEG;
  const ha = lst - ra;
  const lat = latDeg * DEG;
  const el = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(ha));
  return { elevation: el / DEG, azimuth: ((az / DEG) % 360 + 360) % 360 };
}
