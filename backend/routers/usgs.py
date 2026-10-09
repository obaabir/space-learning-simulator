"""USGS National Map orthoimagery proxy (public domain, ~1 m over the US).

Used for close-up views such as the Texas launch site, where NASA GIBS
(≥ 250 m/pixel) is far too coarse. Same cache/fallback chain as GIBS.
"""

from __future__ import annotations

import httpx
from fastapi import APIRouter, HTTPException, Request, Response

from cache import DataGateway, DataSource, UpstreamError
from routers.gibs import PLACEHOLDER_PNG
from settings import settings

router = APIRouter(prefix="/api/usgs", tags=["usgs"])

MAX_ZOOM = 19
ATTRIBUTION = "USDA, USGS The National Map: Orthoimagery"


@router.get("/imagery/{z}/{y}/{x}")
async def imagery_tile(z: int, y: int, x: int, request: Request) -> Response:
    if not (0 <= z <= MAX_ZOOM and 0 <= x < 2**z and 0 <= y < 2**z):
        raise HTTPException(422, f"tile {z}/{y}/{x} outside the Web Mercator grid (max zoom {MAX_ZOOM})")
    url = f"{settings.usgs_imagery_url}/tile/{z}/{y}/{x}"
    client: httpx.AsyncClient = request.app.state.http

    async def fetch() -> bytes:
        try:
            r = await client.get(url)
        except httpx.HTTPError as exc:
            raise UpstreamError(str(exc)) from exc
        if r.status_code == 404:
            # No imagery at this zoom (rural areas stop at z16). A 404 lets
            # CesiumJS upsample the parent tile instead of drawing a hole.
            raise HTTPException(404, "no USGS imagery at this zoom level")
        if r.status_code != 200 or not r.headers.get("content-type", "").startswith("image/"):
            raise UpstreamError(f"USGS {r.status_code} {r.headers.get('content-type')}")
        return r.content

    gateway: DataGateway = request.app.state.gateway
    got = await gateway.get(f"usgs:{z}/{y}/{x}", fetch, settings.tile_ttl_s)
    if got is None:
        return Response(PLACEHOLDER_PNG, media_type="image/png", headers={"X-Data-Source": DataSource.PLACEHOLDER})
    return Response(
        got.body,
        media_type="image/jpeg",
        headers={"X-Data-Source": got.source, "Cache-Control": "public, max-age=86400"},
    )
