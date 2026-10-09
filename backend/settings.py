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
    usgs_imagery_url: str = "https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer"

    tile_ttl_s: int = 7 * 24 * 3600
    weather_ttl_s: int = 3600

    # Rocket Builder game (Prototype 1).
    open_meteo_forecast_url: str = "https://api.open-meteo.com/v1/forecast"
    open_meteo_geocoding_url: str = "https://geocoding-api.open-meteo.com/v1/search"
    game_weather_ttl_s: int = 600  # Open-Meteo "current" updates every 15 min
    # Weather older than this (model valid time vs now) is reported as stale.
    game_weather_stale_after_s: int = 3600
    metals_dev_url: str = "https://api.metals.dev/v1/latest"
    # Server-side only; never sent to the browser. Unset → baseline DEMO ESTIMATE prices.
    metals_dev_api_key: str | None = None
    game_prices_ttl_s: int = 3600


settings = Settings()
