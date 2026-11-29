"""Tests for OpenRouter V3 /react, /judge, Vision /scan, rate limits, and token budget."""

from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any, Callable

import httpx
import jsonschema
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.config import BACKEND_ROOT, Settings, load_settings
from app.llm import (
    _CONDITION_DESCRIPTIONS,
    _SCAN_SYSTEM_PROMPT,
    _SYSTEM_PROMPT,
    JUDGE_PERSONAS,
    build_judge_user_prompt,
    select_judge_persona,
    validate_llm_element,
)
from app.models import JudgeRequest


def _valid_llm_element(
    elem_id: str = "espresso_turbo",
    name: str = "Турбо Эспрессо",
    behavior: str = "chain_spark",
    color_primary: str = "#F59E0B",
) -> dict[str, Any]:
    return {
        "id": elem_id,
        "name": name,
        "code": "Et",
        "shape": "star",
        "color_primary": color_primary,
        "color_secondary": "#FEF3C7",
        "behavior": behavior,
        "mass": 2.1,
        "gravity_scale": 0.9,
        "radius": 24,
        "flavor": "Сердце бьётся быстрее твоего FPS.",
    }


def _openrouter_ok(payload_dict: dict[str, Any], total_tokens: int = 120) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "choices": [{"message": {"content": json.dumps(payload_dict, ensure_ascii=False)}}],
            "usage": {
                "prompt_tokens": 70,
                "completion_tokens": max(1, total_tokens - 70),
                "total_tokens": total_tokens,
            },
        },
    )


def _write_minimal_active_seed(tmp_path: Path) -> Path:
    seed_path = tmp_path / "active_seed.json"
    seed_path.write_text(
        json.dumps(
            {
                "version": 3,
                "starters": ["water", "fire", "carbon", "coffee"],
                "elements": {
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
                        "flavor": "Топливо для шашлыка и алмазов.",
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
                        "flavor": "Сжат дедлайном.",
                    },
                    "black_hole": {
                        "id": "black_hole",
                        "name": "Чёрная дыра",
                        "code": "Bh",
                        "shape": "core",
                        "color_primary": "#A855F7",
                        "color_secondary": "#F3E8FF",
                        "behavior": "gravity_well",
                        "mass": 3.8,
                        "gravity_scale": 1.4,
                        "radius": 30,
                        "flavor": "Ест всё, кроме дедлайнов.",
                    },
                    "lightning": {
                        "id": "lightning",
                        "name": "Молния",
                        "code": "Ln",
                        "shape": "star",
                        "color_primary": "#FACC15",
                        "color_secondary": "#FEF9C3",
                        "behavior": "chain_spark",
                        "mass": 0.6,
                        "gravity_scale": 0.2,
                        "radius": 22,
                        "flavor": "Вжух — и свет выбило.",
                    },
                },
                "synonyms": {},
                "recipes": {"уголь+уголь:impact": "diamond"},
            },
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    return seed_path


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
        assert d1["element"]["id"] == "espresso_turbo"
        jsonschema.validate(instance=d1["element"], schema=element_schema)

        assert len(calls) == 1
        sent = calls[0]
        assert sent["model"] == "deepseek/deepseek-v4.1-flash"
        assert sent["max_tokens"] == 160
        assert sent["temperature"] == 0.7
        assert sent["provider"]["require_parameters"] is True
        assert sent["reasoning"] == {"enabled": False}
        assert sent["response_format"]["type"] == "json_schema"
        assert sent["response_format"]["json_schema"]["strict"] is True
        assert "models" in sent and len(sent["models"]) == 3

        # Second call with swapped args must hit v3 SQLite cache and NOT call OpenRouter again.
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
        assert d2["element"]["id"] == "espresso_turbo"
        assert len(calls) == 1


def test_quality_rejections_trigger_silent_server_fallback(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
    element_schema: dict[str, Any],
    tmp_path: Path,
) -> None:
    seed_path = _write_minimal_active_seed(tmp_path)
    responses = iter(
        [
            # 1) Banned "Двойной ..." name
            _openrouter_ok(_valid_llm_element(elem_id="dbl_h", name="Двойной Уголь")),
            # 2) Two active inputs (black_hole gravity_well + lightning chain_spark) collapsed to neutral
            _openrouter_ok(
                _valid_llm_element(elem_id="dull_dust", name="Скучная Пыль", behavior="neutral")
            ),
            # 3) Dark primary color
            _openrouter_ok(
                _valid_llm_element(elem_id="dark_shard", name="Тёмный Осколок", color_primary="#111111")
            ),
            # 4) Invalid schema (radius out of bounds)
            _openrouter_ok({**_valid_llm_element(elem_id="bad_rad"), "radius": 99}),
            # 5) Dry filler banned name
            _openrouter_ok(_valid_llm_element(elem_id="dry_fill", name="Аквауглерод")),
        ]
    )

    def handler(_req: httpx.Request) -> httpx.Response:
        return next(responses)

    settings = make_settings(seed_graph_path=seed_path)
    with make_test_client(settings, handler=handler) as client:
        r1 = client.post(
            "/api/v1/react",
            json={"a": "Уголь", "b": "Кристалл", "condition": "gentle", "lang": "ru"},
        )
        assert r1.status_code == 200
        assert r1.json()["source"] == "server_fallback"
        jsonschema.validate(instance=r1.json()["element"], schema=element_schema)

        r2 = client.post(
            "/api/v1/react",
            json={"a": "Чёрная дыра", "b": "Молния", "condition": "gentle", "lang": "ru"},
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["source"] == "server_fallback"
        assert d2["element"]["behavior"] != "neutral"

        r3 = client.post(
            "/api/v1/react",
            json={"a": "Алмаз", "b": "Графит", "condition": "centrifuge", "lang": "ru"},
        )
        assert r3.status_code == 200
        assert r3.json()["source"] == "server_fallback"

        r4 = client.post(
            "/api/v1/react",
            json={"a": "Лава", "b": "Алмаз", "condition": "centrifuge", "lang": "ru"},
        )
        assert r4.status_code == 200
        assert r4.json()["source"] == "server_fallback"

        r5 = client.post(
            "/api/v1/react",
            json={"a": "Вода", "b": "Уголь", "condition": "gentle", "lang": "ru"},
        )
        assert r5.status_code == 200
        assert r5.json()["source"] == "server_fallback"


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
    tmp_path: Path,
) -> None:
    seed_path = _write_minimal_active_seed(tmp_path)
    counter = {"n": 0}

    def handler(_req: httpx.Request) -> httpx.Response:
        counter["n"] += 1
        idx = counter["n"]
        return _openrouter_ok(
            _valid_llm_element(elem_id=f"synth_el_{idx}", name=f"Синтез-{idx}")
        )

    settings = make_settings(rate_limit_per_min=30, seed_graph_path=seed_path)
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

        r31 = client.post(
            "/api/v1/react",
            headers=headers,
            json={"a": "Элемент30", "b": "Вода", "condition": "impact", "lang": "ru"},
        )
        assert r31.status_code == 200
        assert r31.json()["source"] == "server_fallback"
        assert counter["n"] == 30

        r_cached = client.post(
            "/api/v1/react",
            headers=headers,
            json={"a": "Уголь", "b": "Уголь", "condition": "impact", "lang": "ru"},
        )
        assert r_cached.status_code == 200
        assert r_cached.json()["source"] == "cache"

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
        r1 = client.post(
            "/api/v1/react",
            json={"a": "Пар", "b": "Алмаз", "condition": "gentle", "lang": "ru"},
        )
        assert r1.status_code == 200
        assert r1.json()["source"] == "llm"

        r2 = client.post(
            "/api/v1/react",
            json={"a": "Лава", "b": "Графит", "condition": "impact", "lang": "ru"},
        )
        assert r2.status_code == 200
        assert r2.json()["source"] == "server_fallback"
        assert calls["n"] == 1


def test_judge_endpoint_llm_validation_and_rate_limit_fallback(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
) -> None:
    calls: list[dict[str, Any]] = []
    responses = iter(
        [
            _openrouter_ok(
                {
                    "score": 91,
                    "verdict": "Пульс зашкаливает, зато понедельник сам отступил в ужасе!",
                    "reaction_tag": "chaotic",
                },
                total_tokens=95,
            ),
            # Invalid score (> 100) triggers silent server_fallback
            _openrouter_ok(
                {
                    "score": 150,
                    "verdict": "Слишком круто для реальности.",
                    "reaction_tag": "genius",
                },
                total_tokens=80,
            ),
        ]
    )

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(json.loads(req.content.decode("utf-8")))
        return next(responses)

    settings = make_settings(rate_limit_per_min=2)
    with make_test_client(settings, handler=handler) as client:
        req_body = {
            "order_id": "ord_monday_coffee",
            "order_text": "Срочно! Пережить понедельник без кофе!",
            "element": {
                "id": "espresso_panic",
                "name": "Паника",
                "behavior": "unstable",
                "flavor": "Пульс 180, но таска закрыта.",
            },
            "condition": "impact",
            "lang": "ru",
        }
        headers = {"X-Client-Id": "judge-client-1"}

        r1 = client.post("/api/v1/judge", headers=headers, json=req_body)
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["source"] == "llm"
        assert d1["score"] == 91
        assert d1["reaction_tag"] == "chaotic"
        assert 5 <= d1["resonance_bonus"] <= 25
        assert len(d1["verdict"]) <= 140
        assert calls[0]["max_tokens"] == 180
        assert calls[0]["reasoning"] == {"enabled": False}
        assert calls[0]["response_format"]["json_schema"]["strict"] is True

        # 2nd call consumes 2nd rate-limit token and fails schema -> silent server_fallback
        r2 = client.post("/api/v1/judge", headers=headers, json=req_body)
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["source"] == "server_fallback"
        assert 0 <= d2["score"] <= 100
        assert 5 <= d2["resonance_bonus"] <= 25
        assert d2["reaction_tag"] in ("genius", "chaotic", "disaster", "meh")

        # 3rd call hits rate limit -> silent 200 OK server_fallback (NEVER 429)
        r3 = client.post("/api/v1/judge", headers=headers, json=req_body)
        assert r3.status_code == 200
        assert r3.json()["source"] == "server_fallback"
        assert len(calls) == 2


def test_scan_endpoint_multipart_json_and_invalid_fallbacks(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
    element_schema: dict[str, Any],
) -> None:
    vision_calls: list[dict[str, Any]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        payload = json.loads(req.content.decode("utf-8"))
        vision_calls.append(payload)
        return _openrouter_ok(
            {
                "detected_object": "механическая клавиатура",
                "element": {
                    "id": "clacky_keyboard",
                    "name": "Клавиатура",
                    "code": "Gk",
                    "shape": "hex",
                    "color_primary": "#38BDF8",
                    "color_secondary": "#E0F2FE",
                    "behavior": "chain_spark",
                    "mass": 2.0,
                    "gravity_scale": 1.0,
                    "radius": 24,
                    "flavor": "Синие свитчи будили соседей ещё в прошлом спринте.",
                },
            },
            total_tokens=180,
        )

    settings = make_settings(rate_limit_per_min=2)
    fake_jpeg = b"\xff\xd8\xff\xe0\x00\x10JFIF" + b"\x01\x02\x03" * 20
    fake_png = b"\x89PNG\r\n\x1a\n" + b"\x04\x05\x06" * 20
    png_b64 = base64.b64encode(fake_png).decode("ascii")

    with make_test_client(settings, handler=handler) as client:
        headers = {"X-Client-Id": "scan-client-1"}

        # 1) Multipart form-data JPEG upload
        r_mp = client.post(
            "/api/v1/scan",
            headers=headers,
            files={"file": ("desk.jpg", fake_jpeg, "image/jpeg")},
        )
        assert r_mp.status_code == 200
        d_mp = r_mp.json()
        assert d_mp["source"] == "vision_llm"
        assert d_mp["detected_object"] == "механическая клавиатура"
        jsonschema.validate(instance=d_mp["element"], schema=element_schema)

        sent_mp = vision_calls[0]
        assert sent_mp["model"] == "google/gemini-3.1-flash-lite"
        assert sent_mp["models"] == [
            "google/gemini-3.1-flash-lite",
            "deepseek/deepseek-v4.1-flash",
        ]
        user_content = sent_mp["messages"][1]["content"]
        assert any(
            part.get("type") == "image_url"
            and part["image_url"]["url"].startswith("data:image/jpeg;base64,")
            for part in user_content
        )

        # 2) JSON base64 upload (with data: URI prefix)
        r_json = client.post(
            "/api/v1/scan",
            headers=headers,
            json={"image_base64": f"data:image/png;base64,{png_b64}", "mime_type": "image/png"},
        )
        assert r_json.status_code == 200
        d_json = r_json.json()
        assert d_json["source"] == "vision_llm"
        jsonschema.validate(instance=d_json["element"], schema=element_schema)

        # 3) Empty / corrupt / invalid image MUST return 200 server_fallback, NEVER 422/500
        r_empty = client.post(
            "/api/v1/scan",
            headers={"X-Client-Id": "scan-client-2"},
            files={"file": ("empty.jpg", b"", "image/jpeg")},
        )
        assert r_empty.status_code == 200
        assert r_empty.json()["source"] == "server_fallback"
        jsonschema.validate(instance=r_empty.json()["element"], schema=element_schema)

        r_bad_bytes = client.post(
            "/api/v1/scan",
            headers={"X-Client-Id": "scan-client-2"},
            json={"image_base64": base64.b64encode(b"not-an-image").decode("ascii")},
        )
        assert r_bad_bytes.status_code == 200
        assert r_bad_bytes.json()["source"] == "server_fallback"
        jsonschema.validate(instance=r_bad_bytes.json()["element"], schema=element_schema)

        # 4) Rate-limit exhausted -> silent 200 server_fallback (NEVER 429)
        r_rl = client.post(
            "/api/v1/scan",
            headers=headers,
            files={"file": ("desk2.jpg", fake_jpeg, "image/jpeg")},
        )
        assert r_rl.status_code == 200
        assert r_rl.json()["source"] == "server_fallback"
        assert len(vision_calls) == 2


def test_v4_cache_namespace_default_and_world_alchemy_prompt(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("CACHE_NAMESPACE", raising=False)
    cfg = load_settings()
    assert cfg.cache_namespace == "v4"

    env_example = (BACKEND_ROOT / ".env.example").read_text(encoding="utf-8")
    assert "CACHE_NAMESPACE=v4" in env_example

    for example in ("Гроза", "Лава", "Дракон", "Пицца", "Воздухан", "Космонавт", "Эспрессо", "Робот"):
        assert example in _SYSTEM_PROMPT
    assert "АНТИ-ПЕРЕКОС" in _SYSTEM_PROMPT
    assert "АНТИ-СКЛЕЙКА" in _SYSTEM_PROMPT
    for anti in ("Борщкофе", "Кофедым", "Взрыв На Взрыве", "Вольт-Волна"):
        assert anti in _SYSTEM_PROMPT

    for cond in ("gentle", "impact", "centrifuge"):
        desc = _CONDITION_DESCRIPTIONS[cond].lower()
        assert "кранч" not in desc
        assert "паника" not in desc


def test_validate_llm_element_anti_gluing_and_crunch_bias(
    element_schema: dict[str, Any],
) -> None:
    # 1) Direct concatenation / space / hyphen join in either order is rejected
    for glued_name in ("Борщкофе", "Борщ Кофе", "Борщ-Кофе", "Кофеборщ"):
        model, reason = validate_llm_element(
            _valid_llm_element(elem_id="glued_item", name=glued_name),
            input_a_norm="борщ",
            input_b_norm="кофе",
            elem_a=None,
            elem_b=None,
            element_schema=element_schema,
        )
        assert model is None
        assert reason == "banned_input_gluing"

    # 2) Repeated 4+ char word/stem in name is rejected
    for repeated_name in ("Взрыв На Взрыве", "Кофе Кофе"):
        model, reason = validate_llm_element(
            _valid_llm_element(elem_id="rep_item", name=repeated_name),
            input_a_norm="взрыв",
            input_b_norm="огонь",
            elem_a=None,
            elem_b=None,
            element_schema=element_schema,
        )
        assert model is None
        assert reason == "banned_repeated_word"

    # 3) "кранч" is rejected when neither input is кранч or дедлайн
    model, reason = validate_llm_element(
        _valid_llm_element(elem_id="wet_crunch", name="Мокрый Кранч"),
        input_a_norm="вода",
        input_b_norm="огонь",
        elem_a=None,
        elem_b=None,
        element_schema=element_schema,
    )
    assert model is None
    assert reason == "banned_crunch_bias"

    # 4) "кранч" is allowed when дедлайн is one of the inputs
    model_ok, reason_ok = validate_llm_element(
        _valid_llm_element(elem_id="night_crunch", name="Ночной Кранч"),
        input_a_norm="дедлайн",
        input_b_norm="кофе",
        elem_a=None,
        elem_b=None,
        element_schema=element_schema,
    )
    assert model_ok is not None
    assert reason_ok is None


def test_judge_request_backwards_compatibility_and_validation() -> None:
    legacy_payload = {
        "order_id": "ord_legacy",
        "order_text": "Добыть свет без розетки",
        "element": {"name": "Фонарь"},
    }
    legacy_req = JudgeRequest.model_validate(legacy_payload)
    assert legacy_req.attempt_number is None
    assert legacy_req.recent_verdicts == []
    assert legacy_req.is_raw_starter is None
    assert legacy_req.is_duplicate is None
    assert legacy_req.mood_seed is None

    v6_req = JudgeRequest.model_validate(
        {
            **legacy_payload,
            "attempt_number": 3,
            "recent_verdicts": ["  Первый вердикт  ", "", "Второй вердикт"],
            "is_raw_starter": True,
            "is_duplicate": False,
            "mood_seed": 42,
        }
    )
    assert v6_req.attempt_number == 3
    assert v6_req.recent_verdicts == ["Первый вердикт", "Второй вердикт"]
    assert v6_req.is_raw_starter is True
    assert v6_req.is_duplicate is False
    assert v6_req.mood_seed == 42

    null_recent_req = JudgeRequest.model_validate({**legacy_payload, "recent_verdicts": None})
    assert null_recent_req.recent_verdicts == []

    with pytest.raises(ValidationError):
        JudgeRequest.model_validate({**legacy_payload, "attempt_number": 0})
    with pytest.raises(ValidationError):
        JudgeRequest.model_validate({**legacy_payload, "attempt_number": 21})
    with pytest.raises(ValidationError):
        JudgeRequest.model_validate(
            {**legacy_payload, "recent_verdicts": ["1", "2", "3", "4", "5", "6"]}
        )


def test_judge_persona_rotation_and_prompt_context() -> None:
    assert len(JUDGE_PERSONAS) == 6
    assert len({p.id for p in JUDGE_PERSONAS}) == 6

    p1 = select_judge_persona("ord_space", "Плазма", attempt_number=1, mood_seed=7)
    p2 = select_judge_persona("ord_space", "  плазма ", attempt_number=1, mood_seed=7)
    assert p1 == p2

    # Varying mood_seed 0..5 or attempt_number 1..6 visits all 6 personas deterministically.
    by_seed = {
        select_judge_persona("ord_space", "Плазма", attempt_number=1, mood_seed=s).id
        for s in range(6)
    }
    by_attempt = {
        select_judge_persona("ord_space", "Плазма", attempt_number=a, mood_seed=3).id
        for a in range(1, 7)
    }
    assert len(by_seed) == 6
    assert len(by_attempt) == 6

    prompt = build_judge_user_prompt(
        order_id="ord_space",
        order_text="Утеплить шлюз на орбите",
        element_name="Вода",
        behavior="neutral",
        flavor="Мокрая классика.",
        condition="gentle",
        attempt_number=3,
        recent_verdicts=["Прошлая шутка номер один"],
        is_raw_starter=True,
        is_duplicate=True,
        mood_seed=2,
    )
    expected_persona = select_judge_persona("ord_space", "Вода", attempt_number=3, mood_seed=2)
    assert expected_persona.title in prompt
    assert "Попытка по заказу: 3" in prompt
    assert "сырой стартовый элемент" in prompt.lower()
    assert "дубликат" in prompt.lower()
    assert "НЕ повторяй формулировки из прошлых вердиктов" in prompt
    assert "Прошлая шутка номер один" in prompt


def test_judge_endpoint_wires_context_to_llm_and_fallback(
    make_settings: Callable[..., Settings],
    make_test_client: Callable[..., TestClient],
) -> None:
    calls: list[dict[str, Any]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(json.loads(req.content.decode("utf-8")))
        return _openrouter_ok(
            {
                "score": 15,
                "verdict": "Оно же сырое с полки, свари хоть пар для приличия!",
                "reaction_tag": "disaster",
            },
            total_tokens=90,
        )

    settings = make_settings(rate_limit_per_min=1)
    with make_test_client(settings, handler=handler) as client:
        headers = {"X-Client-Id": "judge-v6-ctx"}
        body_1 = {
            "order_id": "ord_kitchen_01",
            "order_text": "Нужен идеальный завтрак космонавта",
            "element": {"id": "water", "name": "Вода", "behavior": "neutral", "flavor": "Обычная вода."},
            "condition": "gentle",
            "lang": "ru",
            "attempt_number": 2,
            "recent_verdicts": ["Вердикт из прошлого раунда"],
            "is_raw_starter": True,
            "is_duplicate": False,
            "mood_seed": 4,
        }
        r1 = client.post("/api/v1/judge", headers=headers, json=body_1)
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["source"] == "llm"
        assert d1["score"] == 15

        user_msg = calls[0]["messages"][1]["content"]
        expected_persona = select_judge_persona("ord_kitchen_01", "Вода", attempt_number=2, mood_seed=4)
        assert expected_persona.title in user_msg
        assert "Попытка по заказу: 2" in user_msg
        assert "сырой стартовый элемент" in user_msg.lower()
        assert "НЕ повторяй формулировки из прошлых вердиктов" in user_msg
        assert "Вердикт из прошлого раунда" in user_msg

        # 2nd request exhausts rate limit -> hits fallback with full V6 context
        body_2 = {
            **body_1,
            "attempt_number": 3,
            "is_duplicate": True,
            "recent_verdicts": [d1["verdict"], "Вердикт из прошлого раунда"],
        }
        r2 = client.post("/api/v1/judge", headers=headers, json=body_2)
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["source"] == "server_fallback"
        assert d2["score"] <= 25
        assert d2["reaction_tag"] == "disaster"
        assert d2["verdict"] not in body_2["recent_verdicts"]


def test_scan_prompt_enforces_base_nouns_and_flavor_humor() -> None:
    for expected in (
        "одеяло",
        "Ткань",
        "ноутбук",
        "Ноутбук",
        "кружка",
        "Кружка",
        "растение",
        "Растение",
        "Бумага",
        "Металл",
        "element.name",
        "element.flavor",
    ):
        assert expected in _SCAN_SYSTEM_PROMPT
    assert "<= 64" in _SCAN_SYSTEM_PROMPT
