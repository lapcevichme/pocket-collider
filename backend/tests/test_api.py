"""API tests for health, CORS, SQLite WAL mode, and seeded cache hits."""

from __future__ import annotations

from typing import Any, Callable

import jsonschema
from fastapi.testclient import TestClient

from app.config import Settings


def test_health_and_wal_mode(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
) -> None:
    settings = make_settings()
    with make_test_client(settings) as client:
        resp = client.get("/api/v1/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert data["cached_recipes"] >= 25
        assert data["llm_enabled"] is True
        assert client.app.state.db.get_pragma_journal_mode() == "wal"  # type: ignore[union-attr]


def test_cors_headers_and_options_preflight(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
) -> None:
    settings = make_settings()
    with make_test_client(settings) as client:
        preflight = client.options(
            "/api/v1/react",
            headers={
                "Origin": "https://web.lecodes.local",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Content-Type, X-Client-Id",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == "*"
        allowed_headers = preflight.headers.get("access-control-allow-headers", "").lower()
        assert "x-client-id" in allowed_headers
        assert "content-type" in allowed_headers


def test_cache_hit_by_name_synonym_and_id(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
    element_schema: dict[str, Any],
) -> None:
    settings = make_settings()
    with make_test_client(settings) as client:
        # Direct Russian name match
        r1 = client.post(
            "/api/v1/react",
            json={"a": "Уголь", "b": "Уголь", "condition": "impact", "lang": "ru"},
        )
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["key"] == "уголь+уголь:impact"
        assert d1["element"]["id"] == "diamond"
        assert d1["cached"] is True
        assert d1["is_first_discovery"] is False
        assert d1["source"] == "cache"
        jsonschema.validate(instance=d1["element"], schema=element_schema)

        # Synonym + ё->е + extra whitespace normalization
        r2 = client.post(
            "/api/v1/react",
            json={"a": "  Водяной   пар ", "b": "Огонёк", "condition": "impact", "lang": "ru"},
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["key"] == "огонь+пар:impact"
        assert d2["element"]["id"] == "lightning"
        assert d2["cached"] is True
        assert d2["source"] == "cache"

        # Element ASCII ID input
        r3 = client.post(
            "/api/v1/react",
            json={"a": "carbon", "b": "carbon", "condition": "gentle", "lang": "ru"},
        )
        assert r3.status_code == 200
        d3 = r3.json()
        assert d3["key"] == "уголь+уголь:gentle"
        assert d3["element"]["id"] == "graphite"
        assert d3["cached"] is True
        assert d3["source"] == "cache"
