"""Rocket Builder game API: weather normalisation, freshness labels and price adapter."""

import time
from datetime import datetime, timedelta, timezone

import httpx
import pytest
import respx

from routers import game
from settings import settings


def meteo_payload(local_time: str, lightning=None) -> dict:
    hours = [f"{local_time[:11]}{h:02d}:00" for h in range(24)]
    hourly = {"time": hours}
    for m in game.NEAR_SURFACE_M:
        hourly[f"wind_speed_{m}m"] = [3.0] * 24
        hourly[f"wind_direction_{m}m"] = [90] * 24
    for p in game.PRESSURE_LEVELS:
        hourly[f"wind_speed_{p}hPa"] = [10.0] * 24
        hourly[f"wind_direction_{p}hPa"] = [270] * 24
        # Rough standard-atmosphere heights for each pressure level.
        hourly[f"geopotential_height_{p}hPa"] = [44330.8 * (1 - (p / 1013.25) ** 0.190263)] * 24
    hourly["lightning_potential"] = [lightning] * 24
    hourly["cape"] = [400.0] * 24
    return {
        "latitude": 23.8,
        "longitude": 90.4,
        "elevation": 19.0,
        "timezone": "Asia/Dhaka",
        "timezone_abbreviation": "GMT+6",
        "utc_offset_seconds": 21600,
        "current_units": {"temperature_2m": "°C", "wind_speed_10m": "m/s"},
        "current": {
            "time": local_time,
            "interval": 900,
            "temperature_2m": 30.0,
            "relative_humidity_2m": 60,
            "surface_pressure": 1008.0,
            "pressure_msl": 1010.0,
            "wind_speed_10m": 4.0,
            "wind_direction_10m": 200,
            "wind_gusts_10m": 9.0,
            "cloud_cover": 40,
            "precipitation": 0.0,
            "rain": 0.0,
            "visibility": None,  # provider gap: must stay missing
            "weather_code": 2,
            "is_day": 1,
        },
        "hourly": hourly,
    }


def now_local_dhaka() -> str:
    t = datetime.now(timezone.utc) + timedelta(hours=6)
    return t.strftime("%Y-%m-%dT%H:%M")


def test_normalize_weather_profile_and_missing():
    raw = meteo_payload(now_local_dhaka())
    out = game.normalize_weather(raw, time.time(), "upstream")
    assert out["status"] == "fresh"
    assert out["location"]["timezone"] == "Asia/Dhaka"
    assert out["current"]["temperature_2m"]["value"] == 30.0
    assert out["current"]["visibility"]["value"] is None
    assert "visibility" in out["missing"]
    assert out["current_kind"] == "model_current"
    alts = [w["altitude_m"] for w in out["winds_aloft"]]
    assert alts == sorted(alts)
    assert alts[0] == 80.0 and alts[-1] > 10_000  # profile reaches past the 10 km target
    # 1000 hPa (~111 m) sits below the 200 m above-ground cut-off and is dropped.
    assert not any(w["level"] == "1000 hPa" for w in out["winds_aloft"])
    assert out["lightning_potential"]["value"] is None


def test_old_weather_is_stale():
    old = (datetime.now(timezone.utc) + timedelta(hours=6) - timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M")
    out = game.normalize_weather(meteo_payload(old), time.time(), "upstream")
    assert out["status"] == "stale"


@respx.mock
def test_weather_endpoint_and_stale_fallback(client_factory):
    respx.get(settings.open_meteo_forecast_url).mock(return_value=httpx.Response(200, json=meteo_payload(now_local_dhaka())))
    with client_factory() as client:
        r = client.get("/api/game/weather", params={"lat": 23.8103, "lon": 90.4125})
    assert r.status_code == 200 and r.json()["data_source"] == "upstream" and r.json()["status"] == "fresh"

    respx.get(settings.open_meteo_forecast_url).mock(return_value=httpx.Response(503))
    with client_factory() as client:  # restart: hot cache empty, disk copy remains
        r = client.get("/api/game/weather", params={"lat": 23.8103, "lon": 90.4125})
    assert r.status_code == 200
    body = r.json()
    assert body["data_source"] == "stale-disk" and body["status"] == "stale"


@respx.mock
def test_weather_unavailable_without_cache_is_503(client_factory):
    respx.get(settings.open_meteo_forecast_url).mock(side_effect=httpx.ConnectTimeout("down"))
    with client_factory() as client:
        assert client.get("/api/game/weather", params={"lat": 10, "lon": 10}).status_code == 503


@respx.mock
def test_geocode(client_factory):
    respx.get(settings.open_meteo_geocoding_url).mock(
        return_value=httpx.Response(
            200,
            json={"results": [{"name": "Dhaka", "country": "Bangladesh", "latitude": 23.71, "longitude": 90.41, "timezone": "Asia/Dhaka"}]},
        )
    )
    with client_factory() as client:
        out = client.get("/api/game/geocode", params={"name": "Dhaka"}).json()
    assert out["results"][0]["timezone"] == "Asia/Dhaka"


def test_unit_conversion():
    # 1 troy ounce = 0.0311034768 kg → 0.067 USD/toz ≈ 2.154 USD/kg.
    assert game.to_usd_per_kg(0.067, "toz") == pytest.approx(2.15410, rel=1e-4)
    assert game.to_usd_per_kg(2500.0, "mt") == pytest.approx(2.5)
    with pytest.raises(ValueError):
        game.to_usd_per_kg(1.0, "bushel")


def test_prices_without_key_are_demo(client_factory, monkeypatch):
    monkeypatch.setattr(settings, "metals_dev_api_key", None)
    with client_factory() as client:
        out = client.get("/api/game/prices").json()
    assert out["status"] == "DEMO ESTIMATE"
    assert out["setup_hint"]
    assert all(m["source"] == "baseline" for m in out["materials"].values())


@respx.mock
def test_prices_with_key_live_then_delayed(client_factory, monkeypatch):
    monkeypatch.setattr(settings, "metals_dev_api_key", "test-key")
    payload = {
        "status": "success",
        "currency": "USD",
        "unit": "toz",
        "metals": {"aluminum": 0.0778, "copper": 0.2986, "nickel": 0.5132},
        "timestamps": {"metal": "2026-10-09T05:00:00Z"},
    }
    respx.get(settings.metals_dev_url).mock(return_value=httpx.Response(200, json=payload))
    with client_factory() as client:
        out = client.get("/api/game/prices").json()
    assert out["status"] == "LIVE"
    al = out["materials"]["aluminum"]
    assert al["source"] == "live" and al["usd_per_kg"] == pytest.approx(0.0778 / 0.0311034768, rel=1e-3)
    assert out["materials"]["titanium"]["source"] == "baseline"  # no live source: never labelled live

    respx.get(settings.metals_dev_url).mock(return_value=httpx.Response(500))
    with client_factory() as client:
        out = client.get("/api/game/prices").json()
    assert out["status"] == "DELAYED"
    assert out["materials"]["aluminum"]["timestamp"] == "2026-10-09T05:00:00Z"


@respx.mock
def test_prices_bad_key_falls_back_to_estimate(client_factory, monkeypatch):
    monkeypatch.setattr(settings, "metals_dev_api_key", "bad")
    respx.get(settings.metals_dev_url).mock(
        return_value=httpx.Response(200, json={"status": "failure", "error_code": 1101, "error_message": "Unauthorized"})
    )
    with client_factory() as client:
        out = client.get("/api/game/prices").json()
    assert out["status"] == "ESTIMATED"
    assert all(m["source"] == "baseline" for m in out["materials"].values())
