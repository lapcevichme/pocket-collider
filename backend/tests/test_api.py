"""API tests for health, CORS, SQLite WAL mode, V3 cache isolation, and seeded hits."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any, Callable

import httpx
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
        assert data["vision_enabled"] is True
        assert data["api_version"] == "v3"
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
    tmp_path: Path,
) -> None:
    seed_path = tmp_path / "seed_test.json"
    seed_path.write_text(
        json.dumps(
            {
                "version": 3,
                "starters": ["water", "fire", "carbon", "coffee"],
                "elements": {
                    "water": {
                        "id": "water",
                        "name": "Вода",
                        "code": "Aq",
                        "shape": "wave",
                        "color_primary": "#54A682",
                        "color_secondary": "#D1F2E4",
                        "behavior": "neutral",
                        "mass": 1.2,
                        "gravity_scale": 0.85,
                        "radius": 22,
                        "flavor": "Мокрая классика.",
                    },
                    "fire": {
                        "id": "fire",
                        "name": "Огонь",
                        "code": "Ig",
                        "shape": "core",
                        "color_primary": "#E85A2A",
                        "color_secondary": "#FFD9C8",
                        "behavior": "neutral",
                        "mass": 0.5,
                        "gravity_scale": -0.2,
                        "radius": 21,
                        "flavor": "Горячий парень.",
                    },
                    "carbon": {
                        "id": "carbon",
                        "name": "Уголь",
                        "code": "C",
                        "shape": "hex",
                        "color_primary": "#C4BEB0",
                        "color_secondary": "#EDE8DC",
                        "behavior": "neutral",
                        "mass": 1.8,
                        "gravity_scale": 1.1,
                        "radius": 22,
                        "flavor": "Шашлык пока не в комплекте.",
                    },
                    "diamond": {
                        "id": "diamond",
                        "name": "Алмаз",
                        "code": "Dm",
                        "shape": "crystal",
                        "color_primary": "#38BDF8",
                        "color_secondary": "#E0F2FE",
                        "behavior": "neutral",
                        "mass": 3.2,
                        "gravity_scale": 1.3,
                        "radius": 24,
                        "flavor": "Когда дедлайн надавил на уголь.",
                    },
                    "graphite": {
                        "id": "graphite",
                        "name": "Графит",
                        "code": "Gr",
                        "shape": "hex",
                        "color_primary": "#94A3B8",
                        "color_secondary": "#E2E8F0",
                        "behavior": "neutral",
                        "mass": 2.0,
                        "gravity_scale": 1.0,
                        "radius": 22,
                        "flavor": "Мягкий карандаш для срочных правок.",
                    },
                    "steam": {
                        "id": "steam",
                        "name": "Пар",
                        "code": "St",
                        "shape": "wave",
                        "color_primary": "#BAE6FD",
                        "color_secondary": "#F0F9FF",
                        "behavior": "repel",
                        "mass": 0.4,
                        "gravity_scale": -0.4,
                        "radius": 20,
                        "flavor": "Ушёл в облака и не вернулся.",
                    },
                },
                "synonyms": {"огонек": "огонь", "водичка": "вода"},
                "recipes": {
                    "уголь+уголь:impact": "diamond",
                    "уголь+уголь:gentle": "graphite",
                    "вода+огонь:gentle": "steam",
                },
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    settings = make_settings(seed_graph_path=seed_path)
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
            json={"a": "  Водичка  ", "b": "Огонёк", "condition": "gentle", "lang": "ru"},
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["key"] == "вода+огонь:gentle"
        assert d2["element"]["id"] == "steam"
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


def test_v3_cache_isolation_from_legacy_v2_rows(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
    tmp_path: Path,
) -> None:
    seed_data = json.loads(
        (Path(__file__).resolve().parent.parent.parent / "app" / "data" / "seed_graph.json").read_text(
            encoding="utf-8"
        )
    )
    expected_v3_seed_recipes = len(seed_data.get("recipes", {}))
    sample_recipe_key, sample_result_id = next(iter(seed_data["recipes"].items()))
    pair_part, sample_cond = sample_recipe_key.rsplit(":", 1)
    sample_a, sample_b = pair_part.split("+", 1)
    sample_el = seed_data["elements"][sample_result_id]
    stale_flavor = "Сухой научный элемент V2."

    db_path = tmp_path / "legacy_volume.db"
    # Pre-populate a V2 database WITHOUT namespace column and with unnamespaced recipes.
    conn = sqlite3.connect(str(db_path))
    conn.executescript(
        """
        CREATE TABLE elements (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            name_norm TEXT NOT NULL,
            code TEXT NOT NULL,
            shape TEXT NOT NULL,
            color_primary TEXT NOT NULL,
            color_secondary TEXT NOT NULL,
            behavior TEXT NOT NULL,
            mass REAL NOT NULL,
            gravity_scale REAL NOT NULL,
            radius INTEGER NOT NULL,
            flavor TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT 'seed',
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE recipes (
            recipe_key TEXT PRIMARY KEY,
            input_a TEXT NOT NULL,
            input_b TEXT NOT NULL,
            condition TEXT NOT NULL,
            result_id TEXT NOT NULL REFERENCES elements(id),
            source TEXT NOT NULL,
            is_first_discovery INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        """
    )
    conn.execute(
        """
        INSERT INTO elements (id, name, name_norm, code, shape, color_primary, color_secondary, behavior, mass, gravity_scale, radius, flavor, source)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'seed')
        """,
        (
            sample_el["id"],
            sample_el["name"],
            sample_el["name"].lower().replace("ё", "е"),
            sample_el["code"],
            sample_el["shape"],
            sample_el["color_primary"],
            sample_el["color_secondary"],
            sample_el["behavior"],
            sample_el["mass"],
            sample_el["gravity_scale"],
            sample_el["radius"],
            stale_flavor,
        ),
    )
    conn.execute(
        """
        INSERT INTO elements (id, name, name_norm, code, shape, color_primary, color_secondary, behavior, mass, gravity_scale, radius, flavor, source)
        VALUES ('v2_hydrocarbon', 'Аквауглерод', 'аквауглерод', 'Ac', 'orb', '#60A5FA', '#DBEAFE', 'neutral', 1.4, 0.5, 22, 'Скучный элемент из V2.', 'llm')
        """
    )
    conn.execute(
        """
        INSERT INTO recipes (recipe_key, input_a, input_b, condition, result_id, source, is_first_discovery)
        VALUES (?, ?, ?, ?, ?, 'seed', 0),
               ('кофе+уголь:impact', 'кофе', 'уголь', 'impact', 'v2_hydrocarbon', 'llm', 1)
        """,
        (sample_recipe_key, sample_a, sample_b, sample_cond, sample_result_id),
    )
    conn.commit()
    conn.close()

    llm_calls = {"n": 0}

    def handler(_req: httpx.Request) -> httpx.Response:
        llm_calls["n"] += 1
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": json.dumps(
                                {
                                    "id": "cold_brew_briquette",
                                    "name": "Кофебрикет",
                                    "code": "Cb",
                                    "shape": "hex",
                                    "color_primary": "#D9A036",
                                    "color_secondary": "#FEF3C7",
                                    "behavior": "chain_spark",
                                    "mass": 2.1,
                                    "gravity_scale": 1.0,
                                    "radius": 24,
                                    "flavor": "Горит ярче твоих дедлайнов в пятницу.",
                                },
                                ensure_ascii=False,
                            )
                        }
                    }
                ],
                "usage": {"prompt_tokens": 50, "completion_tokens": 40, "total_tokens": 90},
            },
        )

    settings = make_settings(db_path=db_path)
    with make_test_client(settings, handler=handler) as client:
        # Health count must exclude legacy V2 recipes and only count v3: rows.
        health = client.get("/api/v1/health").json()
        assert health["cached_recipes"] == expected_v3_seed_recipes

        # Seed sync updated sample_el with the active seed_graph.json flavor.
        r_seed = client.post(
            "/api/v1/react",
            json={"a": sample_a, "b": sample_b, "condition": sample_cond, "lang": "ru"},
        )
        assert r_seed.status_code == 200
        assert r_seed.json()["element"]["flavor"] == sample_el["flavor"]
        assert r_seed.json()["element"]["flavor"] != stale_flavor

        # Old V2 unnamespaced LLM recipe 'кофе+уголь:impact' must NOT shadow V3!
        # Unless seed_graph.json itself defines кофе+уголь:impact, it must hit V3 LLM.
        if "кофе+уголь:impact" not in seed_data.get("recipes", {}):
            r_v3 = client.post(
                "/api/v1/react",
                json={"a": "Кофе", "b": "Уголь", "condition": "impact", "lang": "ru"},
            )
            assert r_v3.status_code == 200
            d_v3 = r_v3.json()
            assert d_v3["source"] == "llm"
            assert d_v3["element"]["id"] == "cold_brew_briquette"
            assert llm_calls["n"] == 1
