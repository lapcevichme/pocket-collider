"""Shared pytest fixtures for Pocket Collider V3 backend tests."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

BACKEND_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_ROOT.parent


@pytest.fixture()
def element_schema() -> dict[str, Any]:
    return json.loads((REPO_ROOT / "shared" / "element.schema.json").read_text(encoding="utf-8"))


@pytest.fixture()
def make_settings(tmp_path: Path) -> Callable[..., Settings]:
    def _factory(**overrides: Any) -> Settings:
        defaults: dict[str, Any] = {
            "openrouter_api_key": "test-openrouter-key",
            "openrouter_model": "deepseek/deepseek-v4.1-flash",
            "openrouter_fallback_models": (
                "deepseek/deepseek-v4.1-flash-1017",
                "google/gemini-3.1-flash-lite",
            ),
            "openrouter_vision_model": "google/gemini-3.1-flash-lite",
            "openrouter_vision_fallback_models": ("deepseek/deepseek-v4.1-flash",),
            "openrouter_http_referer": "https://pocket-collider.local",
            "openrouter_app_title": "Pocket Collider",
            "db_path": tmp_path / "collider.db",
            "seed_graph_path": REPO_ROOT / "app" / "data" / "seed_graph.json",
            "element_schema_path": REPO_ROOT / "shared" / "element.schema.json",
            "rate_limit_per_min": 30,
            "daily_token_budget": 200_000,
            "llm_timeout_sec": 3.5,
            "vision_timeout_sec": 7.5,
            "llm_max_tokens": 160,
            "llm_temperature": 0.7,
            "cache_namespace": "v3",
            "cors_allow_origins": ("*",),
        }
        defaults.update(overrides)
        return Settings(**defaults)

    return _factory


@pytest.fixture()
def make_test_client() -> Callable[..., TestClient]:
    def _factory(
        settings: Settings,
        handler: Callable[[httpx.Request], httpx.Response] | None = None,
    ) -> TestClient:
        transport = httpx.MockTransport(
            handler
            or (
                lambda req: httpx.Response(
                    500,
                    json={"error": {"message": "unexpected call in offline test"}},
                )
            )
        )
        http_client = httpx.AsyncClient(transport=transport)
        app = create_app(settings=settings, http_client=http_client)
        return TestClient(app)

    return _factory
