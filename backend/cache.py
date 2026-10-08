"""Three-tier data access: hot cache → upstream → last-known-good on disk.

CLAUDE.md §7 "Fallback Reliability": when GIBS or the weather API rate-limits
or goes down, clients get the most recent good copy instead of an error. The
tier that served each response is reported in the ``X-Data-Source`` header.
"""

from __future__ import annotations

import hashlib
import logging
import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from enum import StrEnum
from pathlib import Path

import redis.asyncio as aioredis

log = logging.getLogger(__name__)


class DataSource(StrEnum):
    CACHE = "cache"
    UPSTREAM = "upstream"
    STALE = "stale-disk"
    FALLBACK = "bundled-fallback"
    PLACEHOLDER = "placeholder"


class UpstreamError(Exception):
    """Upstream unavailable, rate-limited, or returned unusable data."""


@dataclass
class Fetched:
    body: bytes
    source: DataSource


class MemoryCache:
    def __init__(self, max_items: int = 2048):
        self._items: OrderedDict[str, tuple[float, bytes]] = OrderedDict()
        self._max = max_items

    async def get(self, key: str) -> bytes | None:
        item = self._items.get(key)
        if item is None:
            return None
        expires, value = item
        if expires < time.monotonic():
            del self._items[key]
            return None
        self._items.move_to_end(key)
        return value

    async def set(self, key: str, value: bytes, ttl: int) -> None:
        self._items[key] = (time.monotonic() + ttl, value)
        self._items.move_to_end(key)
        while len(self._items) > self._max:
            self._items.popitem(last=False)


class HotCache:
    """Redis when reachable, in-process LRU otherwise. Never raises."""

    def __init__(self, redis_url: str | None):
        self._memory = MemoryCache()
        self._redis = aioredis.from_url(redis_url, socket_connect_timeout=0.5) if redis_url else None
        self._redis_ok = self._redis is not None

    @property
    def backend(self) -> str:
        return "redis" if self._redis_ok else "memory"

    async def ping(self) -> None:
        if self._redis is None:
            return
        try:
            await self._redis.ping()
            self._redis_ok = True
        except Exception as exc:  # noqa: BLE001 - any Redis failure degrades to memory
            log.warning("Redis unavailable (%s); using in-memory cache", exc)
            self._redis_ok = False

    async def get(self, key: str) -> bytes | None:
        if self._redis_ok:
            try:
                return await self._redis.get(key)
            except Exception as exc:  # noqa: BLE001
                log.warning("Redis get failed (%s); switching to memory cache", exc)
                self._redis_ok = False
        return await self._memory.get(key)

    async def set(self, key: str, value: bytes, ttl: int) -> None:
        if self._redis_ok:
            try:
                await self._redis.set(key, value, ex=ttl)
                return
            except Exception as exc:  # noqa: BLE001
                log.warning("Redis set failed (%s); switching to memory cache", exc)
                self._redis_ok = False
        await self._memory.set(key, value, ttl)

    async def close(self) -> None:
        if self._redis is not None:
            await self._redis.aclose()


class DiskStore:
    """Last-known-good copies of upstream responses."""

    def __init__(self, root: Path):
        self.root = root

    def _path(self, key: str) -> Path:
        namespace, _, rest = key.partition(":")
        digest = hashlib.sha256(rest.encode()).hexdigest()
        return self.root / namespace / digest[:2] / digest

    def read(self, key: str) -> bytes | None:
        path = self._path(key)
        return path.read_bytes() if path.is_file() else None

    def write(self, key: str, value: bytes) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(value)
        tmp.replace(path)


class DataGateway:
    def __init__(self, hot: HotCache, disk: DiskStore):
        self.hot = hot
        self.disk = disk

    async def get(
        self,
        key: str,
        fetch: Callable[[], Awaitable[bytes]],
        ttl: int,
        fallback: Callable[[], bytes | None] | None = None,
    ) -> Fetched | None:
        """Return data from the best available tier, or None if every tier failed."""
        cached = await self.hot.get(key)
        if cached is not None:
            return Fetched(cached, DataSource.CACHE)
        try:
            body = await fetch()
        except UpstreamError as exc:
            log.warning("upstream failed for %s: %s", key, exc)
        else:
            await self.hot.set(key, body, ttl)
            self.disk.write(key, body)
            return Fetched(body, DataSource.UPSTREAM)

        stale = self.disk.read(key)
        if stale is not None:
            return Fetched(stale, DataSource.STALE)
        if fallback is not None and (bundled := fallback()) is not None:
            return Fetched(bundled, DataSource.FALLBACK)
        return None
