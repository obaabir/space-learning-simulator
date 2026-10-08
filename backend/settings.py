from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SLS_", env_file=".env", extra="ignore")

    # Redis is optional: without it the backend uses an in-process LRU cache.
    redis_url: str | None = "redis://localhost:6379/0"
    data_dir: Path = REPO_ROOT / "data"
    # Last-known-good upstream responses, served when NASA APIs are down.
    disk_cache_dir: Path = REPO_ROOT / "data" / "cache"
    upstream_timeout_s: float = 15.0
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    gibs_base_url: str = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best"
    power_base_url: str = "https://power.larc.nasa.gov/api/temporal/hourly/point"

    tile_ttl_s: int = 7 * 24 * 3600
    weather_ttl_s: int = 3600


settings = Settings()
