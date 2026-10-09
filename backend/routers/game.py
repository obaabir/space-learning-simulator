"""Rocket Builder game (Prototype 1): location search, weather and material prices.

* Geocoding + weather: Open-Meteo (free for non-commercial use; data CC BY 4.0;
  commercial use requires an Open-Meteo API subscription).
* Material prices: Metals.Dev when ``SLS_METALS_DEV_API_KEY`` is set (key stays
  server-side), otherwise configurable baseline prices labelled DEMO ESTIMATE.

Values that the provider returns as null are reported as missing, never filled in.
"""

from __future__ import annotations

import json
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from cache import DataGateway, DataSource, UpstreamError
from settings import settings

router = APIRouter(prefix="/api/game", tags=["game"])

PROVIDER = "Open-Meteo"
PROVIDER_LICENSE = "Data CC BY 4.0 (open-meteo.com). Free API is for non-commercial use; commercial use needs a subscription."

CURRENT_VARS = [
    "temperature_2m",
    "relative_humidity_2m",
    "surface_pressure",
    "pressure_msl",
    "wind_speed_10m",
    "wind_direction_10m",
    "wind_gusts_10m",
    "cloud_cover",
    "precipitation",
    "rain",
    "visibility",
    "weather_code",
    "is_day",
]
NEAR_SURFACE_M = [80, 120, 180]
PRESSURE_LEVELS = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200]
HOURLY_EXTRA = ["lightning_potential", "cape"]

# troy ounce, gram, kilogram, metric tonne, avoirdupois ounce, pound → kg
UNIT_TO_KG = {"toz": 0.0311034768, "g": 0.001, "kg": 1.0, "mt": 1000.0, "oz": 0.028349523125, "lb": 0.45359237}
PRICE_CONFIG = Path(__file__).resolve().parents[1] / "config" / "material_prices.json"


async def _get_json(request: Request, url: str, params: dict) -> dict:
    client: httpx.AsyncClient = request.app.state.http
    try:
        r = await client.get(url, params=params)
    except httpx.HTTPError as exc:
        raise UpstreamError(str(exc)) from exc
    if r.status_code != 200:
        raise UpstreamError(f"{url} {r.status_code}")
    try:
        return r.json()
    except ValueError as exc:
        raise UpstreamError(f"invalid JSON from {url}") from exc


# ------------------------------------------------------------------ geocoding


@router.get("/geocode")
async def geocode(request: Request, name: str = Query(..., min_length=2, max_length=80), count: int = Query(6, ge=1, le=10)):
    async def fetch() -> bytes:
        data = await _get_json(
            request, settings.open_meteo_geocoding_url, {"name": name, "count": count, "language": "en", "format": "json"}
        )
        return json.dumps(data).encode()

    gateway: DataGateway = request.app.state.gateway
    got = await gateway.get(f"geocode:{name.lower()}:{count}", fetch, 24 * 3600)
    if got is None:
        raise HTTPException(503, "location search is unavailable (geocoding provider unreachable)")
    results = json.loads(got.body).get("results") or []
    return {
        "provider": PROVIDER,
        "results": [
            {
                "name": r.get("name"),
                "country": r.get("country"),
                "admin1": r.get("admin1"),
                "latitude": r.get("latitude"),
                "longitude": r.get("longitude"),
                "elevation": r.get("elevation"),
                "timezone": r.get("timezone"),
            }
            for r in results
            if r.get("latitude") is not None and r.get("longitude") is not None
        ],
    }


# ------------------------------------------------------------------ weather


def _hourly_vars() -> list[str]:
    out = []
    for h in NEAR_SURFACE_M:
        out += [f"wind_speed_{h}m", f"wind_direction_{h}m"]
    for p in PRESSURE_LEVELS:
        out += [f"wind_speed_{p}hPa", f"wind_direction_{p}hPa", f"geopotential_height_{p}hPa"]
    return out + HOURLY_EXTRA


def normalize_weather(raw: dict, fetched_at: float, source: str, now: float | None = None) -> dict:
    """Shape the Open-Meteo payload for the game; nulls stay null and are listed in ``missing``."""
    now = time.time() if now is None else now
    current = raw.get("current") or {}
    units = raw.get("current_units") or {}
    offset = int(raw.get("utc_offset_seconds") or 0)
    elevation = raw.get("elevation") or 0.0

    values = {k: {"value": current.get(k), "unit": units.get(k)} for k in CURRENT_VARS}
    missing = [k for k, v in values.items() if v["value"] is None]

    valid_utc = None
    if current.get("time"):
        local = datetime.fromisoformat(current["time"])
        valid_utc = (local - timedelta(seconds=offset)).replace(tzinfo=timezone.utc)

    # Hourly forecast for the hour containing the current time.
    hourly = raw.get("hourly") or {}
    idx = None
    if current.get("time") and hourly.get("time"):
        hour = current["time"][:13] + ":00"
        if hour in hourly["time"]:
            idx = hourly["time"].index(hour)

    def h(name: str):
        series = hourly.get(name)
        return series[idx] if idx is not None and series and idx < len(series) else None

    winds = []
    for m in NEAR_SURFACE_M:
        s, d = h(f"wind_speed_{m}m"), h(f"wind_direction_{m}m")
        if s is not None and d is not None:
            winds.append({"altitude_m": float(m), "speed_ms": s, "direction_deg": d, "level": f"{m} m", "kind": "forecast"})
    for p in PRESSURE_LEVELS:
        s, d, z = h(f"wind_speed_{p}hPa"), h(f"wind_direction_{p}hPa"), h(f"geopotential_height_{p}hPa")
        if None in (s, d, z) or z - elevation <= 200:
            continue  # level below/at ground, or not returned
        winds.append(
            {"altitude_m": round(z - elevation, 1), "speed_ms": s, "direction_deg": d, "level": f"{p} hPa", "kind": "forecast"}
        )
    winds.sort(key=lambda w: w["altitude_m"])

    age_s = (now - valid_utc.timestamp()) if valid_utc else None
    stale = source == DataSource.STALE or age_s is None or age_s > settings.game_weather_stale_after_s
    return {
        "provider": PROVIDER,
        "license": PROVIDER_LICENSE,
        "data_source": source,
        "status": "stale" if stale else "fresh",
        "fetched_at": datetime.fromtimestamp(fetched_at, timezone.utc).isoformat(),
        "valid_time_local": current.get("time"),
        "valid_time_utc": valid_utc.isoformat() if valid_utc else None,
        "update_interval_s": current.get("interval"),
        "age_s": round(age_s) if age_s is not None else None,
        "location": {
            "latitude": raw.get("latitude"),
            "longitude": raw.get("longitude"),
            "elevation_m": elevation,
            "timezone": raw.get("timezone"),
            "timezone_abbreviation": raw.get("timezone_abbreviation"),
            "utc_offset_seconds": offset,
        },
        # Open-Meteo "current" values are model-based conditions, not station measurements.
        "current_kind": "model_current",
        "current": values,
        "winds_aloft": winds,
        "lightning_potential": {"value": h("lightning_potential"), "unit": "J/kg"},
        "cape": {"value": h("cape"), "unit": "J/kg"},
        "missing": missing,
    }


@router.get("/weather")
async def weather(request: Request, lat: float = Query(..., ge=-90, le=90), lon: float = Query(..., ge=-180, le=180)):
    params = {
        "latitude": round(lat, 4),
        "longitude": round(lon, 4),
        "timezone": "auto",
        "wind_speed_unit": "ms",
        "current": ",".join(CURRENT_VARS),
        "hourly": ",".join(_hourly_vars()),
        "forecast_days": 2,
    }

    async def fetch() -> bytes:
        data = await _get_json(request, settings.open_meteo_forecast_url, params)
        if "current" not in data:
            raise UpstreamError(f"Open-Meteo error: {data.get('reason', 'no current block')}")
        return json.dumps({"fetched_at": time.time(), "raw": data}).encode()

    gateway: DataGateway = request.app.state.gateway
    got = await gateway.get(f"meteo:{lat:.3f},{lon:.3f}", fetch, settings.game_weather_ttl_s)
    if got is None:
        raise HTTPException(503, "weather provider unavailable and no cached data for this location")
    envelope = json.loads(got.body)
    return normalize_weather(envelope["raw"], envelope["fetched_at"], got.source)


# ------------------------------------------------------------------ material prices


def load_baseline() -> dict:
    return json.loads(PRICE_CONFIG.read_text(encoding="utf-8"))["materials"]


def to_usd_per_kg(price: float, unit: str) -> float:
    if unit not in UNIT_TO_KG:
        raise ValueError(f"unsupported price unit {unit!r}")
    return price / UNIT_TO_KG[unit]


def build_prices(baseline: dict, live: dict | None, fetched_at: float | None, source: str | None) -> dict:
    """Merge live Metals.Dev prices into the baseline table, labelling every entry."""
    materials = {}
    live_ok = False
    metal_ts = None
    for name, cfg in baseline.items():
        entry = {
            "usd_per_kg": cfg["usd_per_kg"],
            "source": "baseline",
            "provider": "Baseline config",
            "timestamp": None,
            "note": cfg.get("note"),
        }
        key = cfg.get("live_key")
        if live and key and isinstance(live.get("metals", {}).get(key), (int, float)):
            entry.update(
                usd_per_kg=round(to_usd_per_kg(live["metals"][key], live["unit"]), 4),
                source="live",
                provider="Metals.Dev",
                timestamp=live.get("timestamps", {}).get("metal"),
            )
            live_ok = True
            metal_ts = entry["timestamp"]
        materials[name] = entry

    if not settings.metals_dev_api_key:
        status = "DEMO ESTIMATE"
        hint = "Set SLS_METALS_DEV_API_KEY in the backend environment (see .env.example) to use live Metals.Dev prices."
    elif live_ok and source == DataSource.STALE:
        status = "DELAYED"
        hint = "Price provider unreachable: showing the last live prices with their original timestamp."
    elif live_ok:
        status = "LIVE"
        hint = None
    else:
        status = "ESTIMATED"
        hint = "Live price request failed; baseline estimates are shown."
    return {
        "currency": "USD",
        "status": status,
        "provider": "Metals.Dev + baseline config" if live_ok else "Baseline config",
        "metal_timestamp": metal_ts,
        "fetched_at": datetime.fromtimestamp(fetched_at, timezone.utc).isoformat() if fetched_at else None,
        "setup_hint": hint,
        "materials": materials,
    }


@router.get("/prices")
async def prices(request: Request):
    baseline = load_baseline()
    if not settings.metals_dev_api_key:
        return build_prices(baseline, None, None, None)

    async def fetch() -> bytes:
        data = await _get_json(
            request, settings.metals_dev_url, {"api_key": settings.metals_dev_api_key, "currency": "USD", "unit": "toz"}
        )
        if data.get("status") != "success" or data.get("unit") not in UNIT_TO_KG or data.get("currency") != "USD":
            raise UpstreamError(f"Metals.Dev error {data.get('error_code')}: {data.get('error_message')}")
        return json.dumps({"fetched_at": time.time(), "raw": data}).encode()

    gateway: DataGateway = request.app.state.gateway
    got = await gateway.get("metals:latest:usd", fetch, settings.game_prices_ttl_s)
    if got is None:
        return build_prices(baseline, None, None, None)
    envelope = json.loads(got.body)
    return build_prices(baseline, envelope["raw"], envelope["fetched_at"], got.source)
