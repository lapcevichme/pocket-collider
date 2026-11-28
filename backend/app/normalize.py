"""Canonical pair and lemma normalization matching app/src/domain/normalize.ts."""

from __future__ import annotations

from collections.abc import Mapping

from app.models import Condition


def normalize_text(value: str) -> str:
    """Trim, lowercase, map 'ё' -> 'е', and collapse repeated whitespace."""
    lowered = value.strip().lower().replace("ё", "е")
    return " ".join(lowered.split())


def normalize_lemma(
    value: str,
    synonyms: Mapping[str, str] | None = None,
    id_to_name: Mapping[str, str] | None = None,
) -> str:
    """Normalize an element name or id to its canonical lowercase lemma."""
    term = normalize_text(value)
    if id_to_name and term in id_to_name:
        term = normalize_text(id_to_name[term])
    if synonyms:
        # Follow up to two hops in case an alias maps to another alias.
        for _ in range(2):
            mapped = synonyms.get(term)
            if mapped is None:
                break
            next_term = normalize_text(mapped)
            if next_term == term:
                break
            term = next_term
    return term


def canonical_pair_key(
    a: str,
    b: str,
    condition: Condition,
    synonyms: Mapping[str, str] | None = None,
    id_to_name: Mapping[str, str] | None = None,
) -> str:
    """Build canonical key '<first>+<second>:<condition>' sorted by Unicode code point."""
    norm_a = normalize_lemma(a, synonyms=synonyms, id_to_name=id_to_name)
    norm_b = normalize_lemma(b, synonyms=synonyms, id_to_name=id_to_name)
    first, second = sorted((norm_a, norm_b))
    return f"{first}+{second}:{condition}"
