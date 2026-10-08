"""Area of interest and historical flood extents."""

from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException
from shapely.geometry import box, mapping

from settings import settings

router = APIRouter(prefix="/api", tags=["floods"])

# Sylhet Basin, Bangladesh (CLAUDE.md §3): 24.0–25.3 °N, 91.0–92.6 °E.
SYLHET_BBOX = (91.0, 24.0, 92.6, 25.3)  # (min lon, min lat, max lon, max lat)
FLOOD_FILE = "floods/sylhet_2022_s1_watermask.geojson"


@router.get("/aoi/sylhet")
async def sylhet_aoi() -> dict:
    return {
        "type": "Feature",
        "properties": {"name": "Sylhet Basin", "bbox": SYLHET_BBOX},
        "geometry": mapping(box(*SYLHET_BBOX)),
    }


@router.get("/floods/sylhet-2022")
async def sylhet_2022_floods() -> dict:
    """Sentinel-1 derived water mask for the May–June 2022 floods.

    The GeoJSON is produced offline from Copernicus Sentinel-1 GRD scenes; it
    is never synthesised. Until it has been generated this returns 404.
    """
    path = settings.data_dir / FLOOD_FILE
    if not path.is_file():
        raise HTTPException(
            404,
            f"{FLOOD_FILE} has not been generated yet (Sentinel-1 water-mask pipeline pending).",
        )
    return json.loads(path.read_text(encoding="utf-8"))
