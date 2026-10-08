import pytest
from fastapi.testclient import TestClient

from settings import settings


@pytest.fixture
def client_factory(tmp_path, monkeypatch):
    """Fresh app instances sharing one disk cache, with Redis disabled.

    Each new client starts with an empty hot cache, simulating a restart, so
    the disk "last-known-good" tier can be exercised.
    """
    monkeypatch.setattr(settings, "redis_url", None)
    monkeypatch.setattr(settings, "disk_cache_dir", tmp_path / "cache")
    from main import app

    def make():
        return TestClient(app)

    return make
