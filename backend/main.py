"""Space Learning Simulator data backend."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from cache import DataGateway, DiskStore, HotCache
from routers import floods, game, gibs, usgs, weather
from settings import settings

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(app: FastAPI):
    hot = HotCache(settings.redis_url)
    await hot.ping()
    app.state.http = httpx.AsyncClient(
        timeout=settings.upstream_timeout_s,
        headers={"User-Agent": "SpaceLearningSimulator/0.1"},
        follow_redirects=True,
    )
    app.state.gateway = DataGateway(hot, DiskStore(settings.disk_cache_dir))
    yield
    await app.state.http.aclose()
    await hot.close()


app = FastAPI(title="Space Learning Simulator API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET"],
    allow_headers=["*"],
    expose_headers=["X-Data-Source"],
)
app.include_router(gibs.router)
app.include_router(weather.router)
app.include_router(floods.router)
app.include_router(usgs.router)
app.include_router(game.router)


@app.get("/")
async def root() -> dict:
    """Landing response so opening the backend URL directly doesn't look like an error."""
    return {
        "service": "Space Learning Simulator API",
        "status": "running",
        "app": "http://localhost:3000",
        "docs": "/docs",
        "health": "/api/health",
    }


@app.get("/api/health")
async def health() -> dict:
    return {"status": "ok", "cache": app.state.gateway.hot.backend}
