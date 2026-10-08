"""Hourly cloud fraction and precipitation rate over the target.

Source: NASA POWER hourly point API (no key required).
  * CLOUD_AMT   – CERES SYN1deg cloud amount [%]
  * PRECTOTCORR – MERRA-2 bias-corrected precipitation [mm/h]

GPM IMERG half-hourly rates need an Earthdata Login token; until that is
wired in, POWER's MERRA-2 precipitation stands in and the response says so.
"""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from cache import DataGateway, UpstreamError
from settings import settings

router = APIRouter(prefix="/api/weather", tags=["weather"])

SYLHET = {"lat": 24.65, "lon": 91.8}
FILL = -999.0
MAX_DAYS = 62
BUNDLED = "power_hourly_sylhet_20220515_20220630.json"
SOURCE = "NASA POWER hourly v2 (cloud: CERES SYN1deg CLOUD_AMT; precipitation: MERRA-2 PRECTOTCORR)"


def parse_power(raw: bytes, start: date, end: date) -> list[dict]:
    """POWER JSON → samples within [start, end] (inclusive, UTC days)."""
    params = json.loads(raw)["properties"]["parameter"]
    cloud, rain = params["CLOUD_AMT"], params["PRECTOTCORR"]
    samples = []
    for stamp in sorted(cloud):
        t = datetime.strptime(stamp, "%Y%m%d%H").replace(tzinfo=timezone.utc)
        if not (start <= t.date() <= end):
            continue
        c, r = cloud[stamp], rain.get(stamp, FILL)
        if c == FILL or r == FILL:
            continue
        samples.append(
            {"time": t.isoformat().replace("+00:00", "Z"), "cloud_fraction": round(c / 100.0, 4), "rain_rate_mm_h": r}
        )
    return samples


@router.get("/sylhet")
async def sylhet_weather(
    request: Request,
    start: date = Query(..., description="first UTC day, YYYY-MM-DD"),
    end: date = Query(..., description="last UTC day (inclusive), YYYY-MM-DD"),
) -> dict:
    if end < start:
        raise HTTPException(422, "end must not be before start")
    if (end - start) > timedelta(days=MAX_DAYS):
        raise HTTPException(422, f"range limited to {MAX_DAYS} days")

    client: httpx.AsyncClient = request.app.state.http
    query = {
        "parameters": "CLOUD_AMT,PRECTOTCORR",
        "community": "RE",
        "latitude": SYLHET["lat"],
        "longitude": SYLHET["lon"],
        "start": start.strftime("%Y%m%d"),
        "end": end.strftime("%Y%m%d"),
        "format": "JSON",
        "time-standard": "UTC",
    }

    async def fetch() -> bytes:
        try:
            r = await client.get(settings.power_base_url, params=query)
        except httpx.HTTPError as exc:
            raise UpstreamError(str(exc)) from exc
        if r.status_code != 200:
            raise UpstreamError(f"POWER {r.status_code}")
        try:
            json.loads(r.content)["properties"]["parameter"]["CLOUD_AMT"]
        except (ValueError, KeyError) as exc:
            raise UpstreamError(f"unexpected POWER payload: {exc}") from exc
        return r.content

    def bundled() -> bytes | None:
        path = settings.data_dir / "fallback" / BUNDLED
        return path.read_bytes() if path.is_file() else None

    gateway: DataGateway = request.app.state.gateway
    got = await gateway.get(f"power:{start}/{end}", fetch, settings.weather_ttl_s, fallback=bundled)
    if got is None:
        raise HTTPException(503, "weather upstream unavailable and no cached copy exists")

    samples = parse_power(got.body, start, end)
    notes = []
    if got.source == "bundled-fallback":
        notes.append("Upstream unavailable: serving bundled May–June 2022 archive; dates outside it are omitted.")
    return {
        "location": {"name": "Sylhet Basin centre", **SYLHET},
        "source": SOURCE,
        "data_source": got.source,
        "samples": samples,
        "notes": notes,
    }
