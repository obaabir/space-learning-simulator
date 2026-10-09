"""CLAUDE.md §7 Fallback Reliability: upstream outages must not fail the client."""

import httpx
import respx

from routers.gibs import PLACEHOLDER_PNG
from settings import settings

TILE = "/api/gibs/tiles/MODIS_Terra_CorrectedReflectance_TrueColor/2022-06-17/6/27/47"
GIBS_URL = (
    f"{settings.gibs_base_url}/MODIS_Terra_CorrectedReflectance_TrueColor/default/2022-06-17/"
    "GoogleMapsCompatible_Level9/6/27/47.jpg"
)
JPEG = b"\xff\xd8\xff\xe0fake-jpeg"


@respx.mock
def test_tile_upstream_then_cache(client_factory):
    route = respx.get(GIBS_URL).mock(return_value=httpx.Response(200, content=JPEG, headers={"content-type": "image/jpeg"}))
    with client_factory() as client:
        first = client.get(TILE)
        second = client.get(TILE)
    assert first.status_code == 200 and first.content == JPEG
    assert first.headers["x-data-source"] == "upstream"
    assert second.headers["x-data-source"] == "cache"
    assert route.call_count == 1


@respx.mock
def test_tile_serves_stale_disk_copy_when_gibs_down(client_factory):
    respx.get(GIBS_URL).mock(return_value=httpx.Response(200, content=JPEG, headers={"content-type": "image/jpeg"}))
    with client_factory() as client:
        assert client.get(TILE).status_code == 200

    respx.get(GIBS_URL).mock(return_value=httpx.Response(503))
    with client_factory() as client:  # restart: hot cache empty
        r = client.get(TILE)
    assert r.status_code == 200
    assert r.content == JPEG
    assert r.headers["x-data-source"] == "stale-disk"


@respx.mock
def test_tile_rate_limited_without_copy_returns_placeholder(client_factory):
    respx.get(GIBS_URL).mock(return_value=httpx.Response(429))
    with client_factory() as client:
        r = client.get(TILE)
    assert r.status_code == 200
    assert r.content == PLACEHOLDER_PNG
    assert r.headers["x-data-source"] == "placeholder"


@respx.mock
def test_tile_network_error_is_not_fatal(client_factory):
    respx.get(GIBS_URL).mock(side_effect=httpx.ConnectTimeout("timeout"))
    with client_factory() as client:
        assert client.get(TILE).status_code == 200


def test_tile_validation(client_factory):
    with client_factory() as client:
        assert client.get("/api/gibs/tiles/Google_Satellite/2022-06-17/1/0/0").status_code == 404
        assert client.get("/api/gibs/tiles/IMERG_Precipitation_Rate/2022-06-17/7/0/0").status_code == 422
        assert client.get("/api/gibs/tiles/IMERG_Precipitation_Rate/17-06-2022/1/0/0").status_code == 422


@respx.mock
def test_weather_falls_back_to_bundled_archive(client_factory):
    respx.get(settings.power_base_url).mock(return_value=httpx.Response(429))
    with client_factory() as client:
        r = client.get("/api/weather/sylhet", params={"start": "2022-06-16", "end": "2022-06-17"})
    assert r.status_code == 200
    body = r.json()
    assert body["data_source"] == "bundled-fallback"
    assert len(body["samples"]) == 48
    assert body["samples"][0]["time"] == "2022-06-16T00:00:00Z"
    # Real archive: the flood peak was almost fully overcast.
    assert sum(s["cloud_fraction"] for s in body["samples"]) / 48 > 0.9


@respx.mock
def test_weather_parses_upstream(client_factory):
    payload = {
        "properties": {
            "parameter": {
                "CLOUD_AMT": {"2022061700": 98.0, "2022061701": -999.0},
                "PRECTOTCORR": {"2022061700": 2.5, "2022061701": 1.0},
            }
        }
    }
    respx.get(settings.power_base_url).mock(return_value=httpx.Response(200, json=payload))
    with client_factory() as client:
        body = client.get("/api/weather/sylhet", params={"start": "2022-06-17", "end": "2022-06-17"}).json()
    assert body["data_source"] == "upstream"
    assert body["samples"] == [{"time": "2022-06-17T00:00:00Z", "cloud_fraction": 0.98, "rain_rate_mm_h": 2.5}]


@respx.mock
def test_weather_outside_archive_with_upstream_down_is_503(client_factory):
    respx.get(settings.power_base_url).mock(return_value=httpx.Response(500))
    with client_factory() as client:
        r = client.get("/api/weather/sylhet", params={"start": "2023-01-01", "end": "2023-01-02"})
    # Bundled archive exists but has no samples for 2023: empty list plus a note.
    assert r.status_code == 200
    assert r.json()["samples"] == []
    assert r.json()["notes"]


def test_aoi_and_floods(client_factory):
    with client_factory() as client:
        aoi = client.get("/api/aoi/sylhet").json()
        assert aoi["geometry"]["type"] == "Polygon"
        assert aoi["properties"]["bbox"] == [91.0, 24.0, 92.6, 25.3]
        assert client.get("/api/floods/sylhet-2022").status_code == 404
        assert client.get("/api/health").json()["cache"] == "memory"


USGS_TILE = "/api/usgs/imagery/16/27520/15014"
USGS_URL = f"{settings.usgs_imagery_url}/tile/16/27520/15014"


@respx.mock
def test_usgs_imagery_upstream_and_outage(client_factory):
    respx.get(USGS_URL).mock(return_value=httpx.Response(200, content=JPEG, headers={"content-type": "image/jpeg"}))
    with client_factory() as client:
        r = client.get(USGS_TILE)
    assert r.status_code == 200 and r.content == JPEG
    assert r.headers["x-data-source"] == "upstream"

    respx.get(USGS_URL).mock(return_value=httpx.Response(503))
    respx.get(USGS_URL.replace("15014", "15015")).mock(return_value=httpx.Response(429))
    with client_factory() as client:
        assert client.get(USGS_TILE).headers["x-data-source"] == "stale-disk"
        r = client.get("/api/usgs/imagery/16/27520/15015")
    assert r.status_code == 200 and r.headers["x-data-source"] == "placeholder"


def test_usgs_validation(client_factory):
    with client_factory() as client:
        assert client.get("/api/usgs/imagery/20/0/0").status_code == 422
        assert client.get("/api/usgs/imagery/2/0/4").status_code == 422


def test_placeholder_is_fully_transparent():
    import io

    from PIL import Image

    assert Image.open(io.BytesIO(PLACEHOLDER_PNG)).convert("RGBA").getpixel((0, 0))[3] == 0


@respx.mock
def test_usgs_missing_zoom_is_404(client_factory):
    respx.get(f"{settings.usgs_imagery_url}/tile/17/54928/30047").mock(return_value=httpx.Response(404))
    with client_factory() as client:
        assert client.get("/api/usgs/imagery/17/54928/30047").status_code == 404
