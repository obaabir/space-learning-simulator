// Weather & location client for the Rocket Builder game. Data comes from the
// backend proxy (/api/game/*) which wraps Open-Meteo; values the provider
// returns as null stay null and are shown as unavailable.

export interface GameLocation {
  name: string;
  latitude: number;
  longitude: number;
  timezone: string | null;
}

export const DEFAULT_LOCATION: GameLocation = { name: "Dhaka, Bangladesh", latitude: 23.8103, longitude: 90.4125, timezone: "Asia/Dhaka" };

/** How often the client re-requests weather (the backend caches for 10 min). */
export const WEATHER_REFRESH_MS = 10 * 60 * 1000;

export interface Valued {
  value: number | null;
  unit?: string | null;
}

export interface WindAloft {
  altitude_m: number;
  speed_ms: number;
  direction_deg: number;
  level: string;
  kind: "forecast";
}

export interface WeatherReport {
  provider: string;
  license: string;
  data_source: "upstream" | "cache" | "stale-disk";
  status: "fresh" | "stale";
  fetched_at: string;
  valid_time_local: string | null;
  valid_time_utc: string | null;
  update_interval_s: number | null;
  age_s: number | null;
  location: {
    latitude: number;
    longitude: number;
    elevation_m: number;
    timezone: string | null;
    timezone_abbreviation: string | null;
    utc_offset_seconds: number;
  };
  current_kind: "model_current";
  current: Record<string, Valued>;
  winds_aloft: WindAloft[];
  lightning_potential: Valued;
  cape: Valued;
  missing: string[];
}

export type WeatherState =
  | { kind: "loading" }
  | { kind: "ok"; report: WeatherReport; receivedAt: number }
  | { kind: "error"; message: string; last: WeatherReport | null; receivedAt: number | null };

export async function fetchWeather(loc: GameLocation): Promise<WeatherReport> {
  const r = await fetch(`/api/game/weather?lat=${loc.latitude}&lon=${loc.longitude}`);
  if (!r.ok) {
    const body = await r.json().catch(() => null);
    throw new Error(body?.detail ?? `weather request failed (${r.status})`);
  }
  return (await r.json()) as WeatherReport;
}

export interface GeoResult {
  name: string;
  country: string | null;
  admin1: string | null;
  latitude: number;
  longitude: number;
  elevation: number | null;
  timezone: string | null;
}

export async function searchLocation(name: string): Promise<GeoResult[]> {
  const r = await fetch(`/api/game/geocode?name=${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error(`location search failed (${r.status})`);
  return ((await r.json()) as { results: GeoResult[] }).results;
}

export const val = (w: WeatherReport | null, key: string): number | null => w?.current[key]?.value ?? null;

/** WMO weather interpretation codes (WMO 4677 subset used by Open-Meteo). */
export function weatherText(code: number | null): string {
  if (code === null) return "Unavailable";
  const t: Record<number, string> = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Drizzle",
    55: "Dense drizzle",
    56: "Freezing drizzle",
    57: "Dense freezing drizzle",
    61: "Light rain",
    63: "Rain",
    65: "Heavy rain",
    66: "Freezing rain",
    67: "Heavy freezing rain",
    71: "Light snow",
    73: "Snow",
    75: "Heavy snow",
    77: "Snow grains",
    80: "Light rain showers",
    81: "Rain showers",
    82: "Violent rain showers",
    85: "Snow showers",
    86: "Heavy snow showers",
    95: "Thunderstorm",
    96: "Thunderstorm, slight hail",
    99: "Thunderstorm, heavy hail",
  };
  return t[code] ?? `WMO code ${code}`;
}

export const compass = (deg: number) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((((deg % 360) + 360) % 360) / 45) % 8];

export interface ProfileLayer {
  altitude_m: number;
  speed_ms: number;
  direction_from_deg: number;
  /** Provenance shown in the UI. */
  kind: "model current (10 m)" | "forecast" ;
  level: string;
}

/**
 * Wind layers for the flight model: the 10 m model-current wind plus every
 * forecast level the provider returned. Values between layers are linearly
 * interpolated by the physics core; the UI labels those "estimated".
 */
export function windProfile(w: WeatherReport | null): ProfileLayer[] {
  if (!w) return [];
  const out: ProfileLayer[] = [];
  const s = val(w, "wind_speed_10m");
  const d = val(w, "wind_direction_10m");
  if (s !== null && d !== null) out.push({ altitude_m: 10, speed_ms: s, direction_from_deg: d, kind: "model current (10 m)", level: "10 m" });
  for (const a of w.winds_aloft) {
    out.push({ altitude_m: a.altitude_m, speed_ms: a.speed_ms, direction_from_deg: a.direction_deg, kind: "forecast", level: a.level });
  }
  return out.sort((a, b) => a.altitude_m - b.altitude_m);
}

/** Wind (east, north) the air moves TOWARD [m/s], from a meteorological "from" direction. */
export function windToward(speed: number, fromDeg: number): { east: number; north: number } {
  const a = (fromDeg * Math.PI) / 180;
  return { east: -speed * Math.sin(a), north: -speed * Math.cos(a) };
}

/** Local wall-clock time at the launch site. */
export function localTime(now: number, w: WeatherReport | null, fallbackTz: string | null): { text: string; date: string } {
  const tz = w?.location.timezone ?? fallbackTz ?? undefined;
  try {
    const d = new Date(now);
    return {
      text: d.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      date: d.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: "numeric" }),
    };
  } catch {
    return { text: new Date(now).toUTCString().slice(17, 25) + " UTC", date: new Date(now).toUTCString().slice(0, 16) };
  }
}
