"""NASA GIBS WMTS tile proxy with caching and graceful fallback."""

from __future__ import annotations

import base64
import re
from dataclasses import dataclass

import httpx
from fastapi import APIRouter, HTTPException, Request, Response

from cache import DataGateway, DataSource, UpstreamError
from settings import settings

router = APIRouter(prefix="/api/gibs", tags=["gibs"])


@dataclass(frozen=True)
class Layer:
    tile_matrix_set: str
    ext: str
    max_zoom: int
    media_type: str
    fixed_date: str | None = None


# Allow-list: only open NASA layers, so the proxy cannot be used as an open relay.
LAYERS: dict[str, Layer] = {
    "MODIS_Terra_CorrectedReflectance_TrueColor": Layer("GoogleMapsCompatible_Level9", "jpg", 9, "image/jpeg"),
    "VIIRS_SNPP_CorrectedReflectance_TrueColor": Layer("GoogleMapsCompatible_Level9", "jpg", 9, "image/jpeg"),
    "IMERG_Precipitation_Rate": Layer("GoogleMapsCompatible_Level6", "png", 6, "image/png"),
    "VIIRS_Black_Marble": Layer("GoogleMapsCompatible_Level8", "png", 8, "image/png", fixed_date="2016-01-01"),
    "BlueMarble_ShadedRelief_Bathymetry": Layer(
        "GoogleMapsCompatible_Level8", "jpeg", 8, "image/jpeg", fixed_date="2004-08-01"
    ),
}

_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# 1×1 fully transparent PNG (RGBA 0,0,0,0): keeps the globe rendering when no
# tile is available. tests/test_fallback.py checks the pixel really is clear.
PLACEHOLDER_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABeqhXUAAAAABJRU5ErkJggg=="
)


@router.get("/layers")
async def list_layers() -> dict:
    return {
        name: {"max_zoom": layer.max_zoom, "format": layer.media_type, "fixed_date": layer.fixed_date}
        for name, layer in LAYERS.items()
    }


@router.get("/tiles/{layer_name}/{date}/{z}/{y}/{x}")
async def tile(layer_name: str, date: str, z: int, y: int, x: int, request: Request) -> Response:
    layer = LAYERS.get(layer_name)
    if layer is None:
        raise HTTPException(404, f"unknown layer {layer_name!r}; see /api/gibs/layers")
    if not _DATE.match(date):
        raise HTTPException(422, "date must be YYYY-MM-DD")
    if not (0 <= z <= layer.max_zoom and 0 <= x < 2**z and 0 <= y < 2**z):
        raise HTTPException(422, f"tile {z}/{y}/{x} outside {layer.tile_matrix_set}")

    date = layer.fixed_date or date
    url = f"{settings.gibs_base_url}/{layer_name}/default/{date}/{layer.tile_matrix_set}/{z}/{y}/{x}.{layer.ext}"
    client: httpx.AsyncClient = request.app.state.http

    async def fetch() -> bytes:
        try:
            r = await client.get(url)
        except httpx.HTTPError as exc:
            raise UpstreamError(str(exc)) from exc
        if r.status_code != 200 or not r.headers.get("content-type", "").startswith("image/"):
            raise UpstreamError(f"GIBS {r.status_code} {r.headers.get('content-type')}")
        return r.content

    gateway: DataGateway = request.app.state.gateway
    got = await gateway.get(f"gibs:{layer_name}/{date}/{z}/{y}/{x}", fetch, settings.tile_ttl_s)
    if got is None:
        return Response(PLACEHOLDER_PNG, media_type="image/png", headers={"X-Data-Source": DataSource.PLACEHOLDER})
    return Response(
        got.body,
        media_type=layer.media_type,
        headers={"X-Data-Source": got.source, "Cache-Control": "public, max-age=86400"},
    )
