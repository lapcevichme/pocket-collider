"""Unit tests for deterministic Russian morpheme fallback generator."""

from __future__ import annotations

from typing import Any

import jsonschema

from app.fallback import generate_fallback_element, hex_to_hsl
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
