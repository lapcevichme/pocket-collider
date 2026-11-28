"""Tests for OpenRouter LLM integration, quality validator, rate limits, and token budget."""

from __future__ import annotations

import json
from typing import Any, Callable

import httpx
import jsonschema
from fastapi.testclient import TestClient

from app.config import Settings


def _valid_llm_element(
    elem_id: str = "solar_obsidian",
    name: str = "Обсидиан Солнца",
    behavior: str = "chain_spark",
    color_primary: str = "#F59E0B",
) -> dict[str, Any]:
    return {
        "id": elem_id,
        "name": name,
        "code": "So",
        "shape": "crystal",
        "color_primary": color_primary,
        "color_secondary": "#FEF3C7",
        "behavior": behavior,
        "mass": 2.4,
        "gravity_scale": 0.9,
        "radius": 24,
        "flavor": "Застывший луч внутри вулканического стекла.",
    }


def _openrouter_ok(element_dict: dict[str, Any], total_tokens: int = 120) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "choices": [{"message": {"content": json.dumps(element_dict, ensure_ascii=False)}}],
            "usage": {
                "prompt_tokens": 70,
                "completion_tokens": max(1, total_tokens - 70),
                "total_tokens": total_tokens,
            },
        },
    )


def test_mocked_llm_success_persists_and_caches(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
    element_schema: dict[str, Any],
) -> None:
    calls: list[dict[str, Any]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        payload = json.loads(req.content.decode("utf-8"))
        calls.append(payload)
        return _openrouter_ok(_valid_llm_element())

    settings = make_settings()
    with make_test_client(settings, handler=handler) as client:
        r1 = client.post(
            "/api/v1/react",
            headers={"X-Client-Id": "client-abc"},
            json={"a": "Алмаз", "b": "Плазма", "condition": "impact", "lang": "ru"},
        )
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["source"] == "llm"
        assert d1["cached"] is False
        assert d1["is_first_discovery"] is True
        assert d1["element"]["id"] == "solar_obsidian"
        jsonschema.validate(instance=d1["element"], schema=element_schema)

        assert len(calls) == 1
        sent = calls[0]
        assert sent["model"] == "google/gemini-2.5-flash-lite"
        assert sent["max_tokens"] == 160
        assert sent["temperature"] == 0.7
        assert sent["provider"]["require_parameters"] is True
        assert sent["reasoning"] == {"enabled": False}
        assert sent["response_format"]["type"] == "json_schema"
        assert sent["response_format"]["json_schema"]["strict"] is True
        assert "models" in sent and len(sent["models"]) == 3

        # Second call with swapped args must hit SQLite cache and NOT call OpenRouter again.
        r2 = client.post(
            "/api/v1/react",
            headers={"X-Client-Id": "client-abc"},
            json={"a": "Плазма", "b": "Алмаз", "condition": "impact", "lang": "ru"},
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["source"] == "cache"
        assert d2["cached"] is True
        assert d2["is_first_discovery"] is False
        assert d2["element"]["id"] == "solar_obsidian"
        assert len(calls) == 1


def test_quality_rejections_trigger_silent_server_fallback(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
    element_schema: dict[str, Any],
) -> None:
    responses = iter(
        [
            # 1) Banned "Двойной ..." name
            _openrouter_ok(_valid_llm_element(elem_id="dbl_h", name="Двойной Водород")),
            # 2) Two active inputs (black_hole gravity_well + lightning chain_spark) collapsed to neutral
            _openrouter_ok(
                _valid_llm_element(elem_id="dull_dust", name="Космическая Пыль", behavior="neutral")
            ),
            # 3) Dark primary color
            _openrouter_ok(
                _valid_llm_element(elem_id="dark_shard", name="Тёмный Осколок", color_primary="#111111")
            ),
            # 4) Invalid schema (radius out of bounds)
            _openrouter_ok({**_valid_llm_element(elem_id="bad_rad"), "radius": 99}),
        ]
    )

    def handler(_req: httpx.Request) -> httpx.Response:
        return next(responses)

    settings = make_settings()
    with make_test_client(settings, handler=handler) as client:
        # 1) Banned prefix
        r1 = client.post(
            "/api/v1/react",
            json={"a": "Водород", "b": "Кристалл", "condition": "gentle", "lang": "ru"},
        )
        assert r1.status_code == 200
        assert r1.json()["source"] == "server_fallback"
        jsonschema.validate(instance=r1.json()["element"], schema=element_schema)

        # 2) Active + active collapsed to neutral
        r2 = client.post(
            "/api/v1/react",
            json={"a": "Чёрная дыра", "b": "Молния", "condition": "gentle", "lang": "ru"},
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["source"] == "server_fallback"
        assert d2["element"]["behavior"] != "neutral"

        # 3) Too dark color
        r3 = client.post(
            "/api/v1/react",
            json={"a": "Алмаз", "b": "Графит", "condition": "centrifuge", "lang": "ru"},
        )
        assert r3.status_code == 200
        assert r3.json()["source"] == "server_fallback"

        # 4) Schema violation
        r4 = client.post(
            "/api/v1/react",
            json={"a": "Лава", "b": "Алмаз", "condition": "centrifuge", "lang": "ru"},
        )
        assert r4.status_code == 200
        assert r4.json()["source"] == "server_fallback"


def test_llm_timeout_returns_200_server_fallback(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
    element_schema: dict[str, Any],
) -> None:
    def timeout_handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("simulated timeout", request=req)

    settings = make_settings()
    with make_test_client(settings, handler=timeout_handler) as client:
        resp = client.post(
            "/api/v1/react",
            json={"a": "Алмаз", "b": "Плазма", "condition": "gentle", "lang": "ru"},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["source"] == "server_fallback"
        assert data["cached"] is False
        jsonschema.validate(instance=data["element"], schema=element_schema)


def test_rate_limit_31st_request_returns_silent_200_fallback(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
) -> None:
    counter = {"n": 0}

    def handler(_req: httpx.Request) -> httpx.Response:
        counter["n"] += 1
        idx = counter["n"]
        return _openrouter_ok(
            _valid_llm_element(elem_id=f"synth_el_{idx}", name=f"Синтез-{idx}")
        )

    settings = make_settings(rate_limit_per_min=30)
    with make_test_client(settings, handler=handler) as client:
        headers = {"X-Client-Id": "burst-device-1"}
        for i in range(30):
            resp = client.post(
                "/api/v1/react",
                headers=headers,
                json={"a": f"Элемент{i}", "b": "Вода", "condition": "impact", "lang": "ru"},
            )
            assert resp.status_code == 200
            assert resp.json()["source"] == "llm"

        # 31st uncached LLM call for same (IP, X-Client-Id) MUST return 200 server_fallback, NEVER 429!
        r31 = client.post(
            "/api/v1/react",
            headers=headers,
            json={"a": "Элемент30", "b": "Вода", "condition": "impact", "lang": "ru"},
        )
        assert r31.status_code == 200
        assert r31.json()["source"] == "server_fallback"
        assert counter["n"] == 30

        # Cached requests remain unaffected even while rate-limited.
        r_cached = client.post(
            "/api/v1/react",
            headers=headers,
            json={"a": "Уголь", "b": "Уголь", "condition": "impact", "lang": "ru"},
        )
        assert r_cached.status_code == 200
        assert r_cached.json()["source"] == "cache"

        # Different X-Client-Id gets its own bucket.
        r_other = client.post(
            "/api/v1/react",
            headers={"X-Client-Id": "other-device-2"},
            json={"a": "Элемент99", "b": "Вода", "condition": "impact", "lang": "ru"},
        )
        assert r_other.status_code == 200
        assert r_other.json()["source"] == "llm"


def test_daily_token_budget_cap_returns_silent_200_fallback(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
) -> None:
    calls = {"n": 0}

    def handler(_req: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return _openrouter_ok(
            _valid_llm_element(elem_id=f"bud_el_{calls['n']}", name=f"Бюджет-{calls['n']}"),
            total_tokens=150,
        )

    settings = make_settings(daily_token_budget=150)
    with make_test_client(settings, handler=handler) as client:
        # First call consumes 150 tokens, reaching the 150-token cap.
        r1 = client.post(
            "/api/v1/react",
            json={"a": "Пар", "b": "Алмаз", "condition": "gentle", "lang": "ru"},
        )
        assert r1.status_code == 200
        assert r1.json()["source"] == "llm"

        # Second call sees daily_usage >= 150 and falls back silently with 200 OK.
        r2 = client.post(
            "/api/v1/react",
            json={"a": "Лава", "b": "Графит", "condition": "impact", "lang": "ru"},
        )
        assert r2.status_code == 200
        assert r2.json()["source"] == "server_fallback"
        assert calls["n"] == 1
