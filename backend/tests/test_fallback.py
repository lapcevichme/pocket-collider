"""Unit tests for deterministic Russian comedy/morpheme fallback generators."""

from __future__ import annotations

from typing import Any

import jsonschema

from app.fallback import (
    _FLAVORS,
    _SAME_PAIR_BASE,
    compute_resonance_bonus,
    generate_fallback_element,
    generate_fallback_verdict,
    generate_scan_fallback,
    hex_to_hsl,
)
from app.models import Condition, ElementBehavior, ElementModel


def _sample_element(
    elem_id: str,
    name: str,
    behavior: ElementBehavior,
    color: str = "#1E293B",
) -> ElementModel:
    return ElementModel(
        id=elem_id,
        name=name,
        code="Ts",
        shape="orb",
        color_primary=color,
        color_secondary="#E2E8F0",
        behavior=behavior,
        mass=1.5,
        gravity_scale=0.5,
        radius=22,
        flavor="Тестовый элемент.",
    )


def test_fallback_is_deterministic_and_schema_valid(element_schema: dict[str, Any]) -> None:
    conditions: tuple[Condition, ...] = ("gentle", "impact", "centrifuge")
    for cond in conditions:
        el1 = generate_fallback_element("Уголь", "Вода", cond)
        el2 = generate_fallback_element("  уголь ", "ВОДА", cond)
        assert el1.model_dump() == el2.model_dump()
        jsonschema.validate(instance=el1.model_dump(), schema=element_schema)


def test_fallback_forbids_double_prefix_on_identical_inputs(
    element_schema: dict[str, Any],
) -> None:
    for cond in ("gentle", "impact", "centrifuge"):
        el = generate_fallback_element("Уголь", "Уголь", cond)  # type: ignore[arg-type]
        jsonschema.validate(instance=el.model_dump(), schema=element_schema)
        assert not el.name.lower().startswith("двойн")


def test_fallback_enforces_bright_color_even_from_dark_inputs() -> None:
    dark_a = _sample_element("dark_a", "Тьма", "neutral", color="#0F172A")
    dark_b = _sample_element("dark_b", "Пепел", "neutral", color="#1E293B")
    out = generate_fallback_element("Тьма", "Пепел", "impact", elem_a=dark_a, elem_b=dark_b)
    _, _, lightness = hex_to_hsl(out.color_primary)
    assert lightness >= 0.52


def test_fallback_preserves_active_behavior_for_two_active_inputs() -> None:
    act_a = _sample_element("act_a", "Магнит", "repel", color="#FB7185")
    act_b = _sample_element("act_b", "Молния", "chain_spark", color="#FACC15")
    for cond in ("gentle", "impact", "centrifuge"):
        out = generate_fallback_element(
            "Магнит", "Молния", cond, elem_a=act_a, elem_b=act_b  # type: ignore[arg-type]
        )
        assert out.behavior != "neutral"
        assert out.behavior in ("repel", "chain_spark")


def test_fallback_handles_non_cyrillic_inputs_cleanly(
    element_schema: dict[str, Any],
) -> None:
    out = generate_fallback_element("quantum_x", "42", "centrifuge")
    jsonschema.validate(instance=out.model_dump(), schema=element_schema)


def test_judge_fallback_verdict_and_resonance_bonus() -> None:
    assert compute_resonance_bonus(0) == 5
    assert compute_resonance_bonus(100) == 25

    s1, v1, t1, b1 = generate_fallback_verdict(
        "ord_monday",
        "Срочно! Пережить понедельник без кофе!",
        "Паника",
        "unstable",
        "Пульс 180, но таска закрыта.",
        "impact",
    )
    s2, v2, t2, b2 = generate_fallback_verdict(
        "ord_monday",
        "Срочно! Пережить понедельник без кофе!",
        "  паника ",
        "unstable",
        "Пульс 180, но таска закрыта.",
        "impact",
    )
    assert (s1, v1, t1, b1) == (s2, v2, t2, b2)
    assert 0 <= s1 <= 100
    assert 5 <= b1 <= 25
    assert t1 in ("genius", "chaotic", "disaster", "meh")
    assert 4 <= len(v1) <= 140


def test_scan_fallback_deterministic_and_schema_valid(element_schema: dict[str, Any]) -> None:
    for payload in (b"", b"\xff\xd8\xff\xe0desk-photo-1", b"\x89PNG\r\n\x1a\ndesk-photo-2"):
        obj1, el1 = generate_scan_fallback(payload)
        obj2, el2 = generate_scan_fallback(payload)
        assert obj1 == obj2
        assert el1.model_dump() == el2.model_dump()
        assert len(obj1) >= 2
        jsonschema.validate(instance=el1.model_dump(), schema=element_schema)


def test_generic_fallback_pools_have_no_office_or_cat_bias(
    element_schema: dict[str, Any],
) -> None:
    banned_tokens = ("кофе", "дедлайн", "кранч", "отпуск", "безопасник", "кот", "кошк")
    for cond, lines in _FLAVORS.items():
        for line in lines:
            assert len(line) <= 64, f"Flavor too long for {cond}: {line}"
            lowered = line.lower()
            for token in banned_tokens:
                assert token not in lowered, f"Bias token '{token}' leaked into _FLAVORS[{cond}]: {line}"

    for cond, bases in _SAME_PAIR_BASE.items():
        for base in bases:
            lowered = base.lower()
            for token in banned_tokens:
                assert token not in lowered, f"Bias token '{token}' leaked into _SAME_PAIR_BASE[{cond}]: {base}"

    for a, b in (("Огонь", "Воздух"), ("Земля", "Вода"), ("Человек", "Воздух")):
        for cond in ("gentle", "impact", "centrifuge"):
            el = generate_fallback_element(a, b, cond)  # type: ignore[arg-type]
            jsonschema.validate(instance=el.model_dump(), schema=element_schema)
            combined = f"{el.name} {el.flavor}".lower()
            for token in banned_tokens:
                assert token not in combined, f"Bias token '{token}' leaked for {a}+{b}:{cond}"
