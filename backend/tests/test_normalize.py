"""Unit tests for canonical pair and lemma normalization."""

from __future__ import annotations

from app.normalize import canonical_pair_key, normalize_lemma, normalize_text


def test_normalize_text_trim_lower_yo_and_spaces() -> None:
    assert normalize_text("  Чёрная   Дыра \t ") == "черная дыра"
    assert normalize_text("ЁЖИК   в\nтумане") == "ежик в тумане"


def test_normalize_lemma_synonyms_and_ids() -> None:
    synonyms = {
        "водяной пар": "пар",
        "магма": "лава",
        "огонек": "огонь",
    }
    id_to_name = {
        "carbon": "уголь",
        "water": "вода",
    }

    assert normalize_lemma("  Водяной   пар ", synonyms=synonyms) == "пар"
    assert normalize_lemma("Огонёк", synonyms=synonyms) == "огонь"
    assert normalize_lemma("CARBON", synonyms=synonyms, id_to_name=id_to_name) == "уголь"


def test_canonical_pair_key_unicode_sort_order() -> None:
    synonyms = {"водяной пар": "пар", "магма": "лава"}
    # 'лава' (U+043B) < 'пар' (U+043F)
    assert (
        canonical_pair_key("Водяной   пар", "Магма", "gentle", synonyms=synonyms)
        == "лава+пар:gentle"
    )
    assert (
        canonical_pair_key("Магма", "Водяной пар", "gentle", synonyms=synonyms)
        == "лава+пар:gentle"
    )
    # Mixed Cyrillic/ASCII: ASCII 'a' < Cyrillic 'а'
    assert canonical_pair_key("я", "alpha", "impact") == "alpha+я:impact"
