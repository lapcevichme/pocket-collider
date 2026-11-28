"""Deterministic Russian morpheme fallback generator for offline/error resilience."""

from __future__ import annotations

import colorsys
import hashlib
import re

from app.models import Condition, ElementBehavior, ElementModel, ElementShape
from app.normalize import normalize_text

_SHAPES: tuple[ElementShape, ...] = (
    "orb",
    "hex",
    "crystal",
    "ring",
    "star",
    "core",
    "wave",
)

_ACTIVE_BEHAVIORS: tuple[ElementBehavior, ...] = (
    "gravity_well",
    "repel",
    "orbit",
    "unstable",
    "chain_spark",
    "time_slow",
)

_CYRILLIC_TO_LATIN: dict[str, str] = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ж": "zh",
    "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n",
    "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f",
    "х": "h", "ц": "c", "ч": "ch", "ш": "sh", "щ": "sc", "ъ": "", "ы": "y",
    "ь": "", "э": "e", "ю": "yu", "я": "ya",
}

_CONDITION_PREFIXES: dict[Condition, tuple[str, ...]] = {
    "gentle": ("Синтез", "Эфир", "Сплав", "Кристалл", "Конденсат"),
    "impact": ("Ударный", "Барический", "Импульсный", "Сверхплотный", "Пиковый"),
    "centrifuge": ("Вихревой", "Орбитальный", "Спиральный", "Роторный", "Резонансный"),
}

_SAME_PAIR_BASE: dict[Condition, tuple[str, ...]] = {
    "gentle": ("Монолит", "Конденсат", "Сгусток", "Изомер", "Кластер"),
    "impact": ("Сверхдавление", "Квант", "Алголит", "Сверхядро", "Ударник"),
    "centrifuge": ("Турбулент", "Вихреядро", "Ротолит", "Гирокристалл", "Аттрактор"),
}

_FALLBACK_ROOTS: tuple[str, ...] = (
    "эфир",
    "квант",
    "пласт",
    "флюид",
    "матрикс",
    "радиан",
    "нуклон",
    "барит",
)

_FLAVORS: dict[Condition, tuple[str, ...]] = {
    "gentle": (
        "Тихое слияние полей в камере реактора.",
        "Устойчивый продукт мягкого синтеза.",
        "Спокойная рекомбинация частиц без перегрева.",
    ),
    "impact": (
        "Рождено на пике кинетического удара.",
        "Сжато импульсом высокого давления.",
        "Сверхплотная фаза после жёсткого столкновения.",
    ),
    "centrifuge": (
        "Закручено в стабильное состояние полем Вихря.",
        "Отсеяно центробежным резонансом в ядре.",
        "Рождено в спиральном потоке коллайдера.",
    ),
}

_KNOWN_HEX_PALETTE: tuple[str, ...] = (
    "#60A5FA",
    "#F97316",
    "#38BDF8",
    "#A78BFA",
    "#2DD4BF",
    "#FACC15",
    "#FB7185",
    "#34D399",
)


def hex_to_hsl(hex_color: str) -> tuple[float, float, float]:
    """Convert #RRGGBB hex string to (h, s, l) in [0.0, 1.0]."""
    raw = hex_color.lstrip("#")
    r = int(raw[0:2], 16) / 255.0
    g = int(raw[2:4], 16) / 255.0
    b = int(raw[4:6], 16) / 255.0
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    return h, s, l


def hsl_to_hex(h: float, s: float, l: float) -> str:
    """Convert (h, s, l) in [0.0, 1.0] to uppercase #RRGGBB hex string."""
    h_mod = h % 1.0
    s_clamped = max(0.0, min(1.0, s))
    l_clamped = max(0.0, min(1.0, l))
    r, g, b = colorsys.hls_to_rgb(h_mod, l_clamped, s_clamped)
    return f"#{round(r * 255):02X}{round(g * 255):02X}{round(b * 255):02X}"


def _blend_colors(
    color_a: str | None,
    color_b: str | None,
    condition: Condition,
    digest: bytes,
) -> tuple[str, str]:
    """Blend two hex colors in HSL space with brightness >= 0.52 for dark backgrounds."""
    if not color_a:
        color_a = _KNOWN_HEX_PALETTE[digest[0] % len(_KNOWN_HEX_PALETTE)]
    if not color_b:
        color_b = _KNOWN_HEX_PALETTE[digest[1] % len(_KNOWN_HEX_PALETTE)]

    ha, sa, la = hex_to_hsl(color_a)
    hb, sb, lb = hex_to_hsl(color_b)

    # Shortest circular interpolation on hue wheel.
    diff = ((hb - ha + 0.5) % 1.0) - 0.5
    condition_shift = {"gentle": 0.03, "impact": -0.05, "centrifuge": 0.08}[condition]
    h_out = (ha + diff * 0.5 + condition_shift) % 1.0
    s_out = max(0.62, min(0.92, (sa + sb) * 0.5 + 0.08))
    l_out = max(0.55, min(0.72, max(la, lb, 0.56)))

    primary = hsl_to_hex(h_out, s_out, l_out)
    secondary = hsl_to_hex((h_out + 0.04) % 1.0, max(0.55, s_out * 0.8), min(0.92, l_out + 0.22))
    return primary, secondary


def _extract_russian_stem(term: str, digest_byte: int) -> str:
    """Extract a clean Russian morpheme stem from a normalized term."""
    cleaned = re.sub(r"[^а-я0-9 ]+", "", normalize_text(term)).strip()
    if not cleaned:
        return _FALLBACK_ROOTS[digest_byte % len(_FALLBACK_ROOTS)]
    word = cleaned.split()[0]
    if len(word) <= 4:
        return word
    # Trim common Russian inflectional endings for smoother compounding.
    trimmed = re.sub(r"(ия|ие|ый|ий|ой|ая|ое|ые|ов|ев|а|я|о|е|у|ю|ы|и|ь)$", "", word)
    return trimmed if len(trimmed) >= 3 else word[:4]


def _make_russian_name(
    norm_a: str,
    norm_b: str,
    condition: Condition,
    digest: bytes,
) -> str:
    """Build a 2..22 char Russian element name, never using 'Двойной ...'."""
    first, second = sorted((norm_a, norm_b))
    if first == second:
        base = _SAME_PAIR_BASE[condition][digest[2] % len(_SAME_PAIR_BASE[condition])]
        stem = _extract_russian_stem(first, digest[3])[:6]
        candidate = f"{base}-{stem}" if len(base) + 1 + len(stem) <= 22 else base
    else:
        stem_a = _extract_russian_stem(first, digest[3])
        stem_b = _extract_russian_stem(second, digest[4])
        if condition == "gentle":
            raw = f"{stem_a[:5]}о{stem_b[:6]}".capitalize()
            if len(raw) < 5 or raw.lower() in (first, second):
                prefix = _CONDITION_PREFIXES[condition][digest[5] % len(_CONDITION_PREFIXES[condition])]
                raw = f"{prefix} {stem_a[:6]}"
            candidate = raw
        else:
            prefix = _CONDITION_PREFIXES[condition][digest[5] % len(_CONDITION_PREFIXES[condition])]
            target_stem = stem_b[:7] if digest[6] % 2 == 0 else stem_a[:7]
            candidate = f"{prefix} {target_stem}"

    # Guarantee 2..22 chars and never equal to inputs or starting with 'Двойной'.
    candidate = " ".join(candidate.split())
    if len(candidate) > 22:
        candidate = candidate[:22].rstrip(" -")
    if len(candidate) < 2 or candidate.lower() in (first, second) or candidate.lower().startswith("двойн"):
        prefix = _CONDITION_PREFIXES[condition][digest[7] % len(_CONDITION_PREFIXES[condition])]
        root = _FALLBACK_ROOTS[digest[8] % len(_FALLBACK_ROOTS)]
        candidate = f"{prefix} {root}"[:22].rstrip(" -")
    return candidate[0].upper() + candidate[1:]


def _make_code(name: str, digest: bytes) -> str:
    """Generate a 2-character ASCII periodic-style code matching ^[A-Z][a-zA-Z0-9]{0,2}$."""
    letters: list[str] = []
    for ch in name.lower():
        mapped = _CYRILLIC_TO_LATIN.get(ch)
        if mapped:
            letters.extend(mapped)
        elif "a" <= ch <= "z":
            letters.append(ch)
        if len(letters) >= 4:
            break
    if not letters:
        first_char = chr(ord("A") + (digest[9] % 26))
        second_char = chr(ord("a") + (digest[10] % 26))
        return f"{first_char}{second_char}"
    first_char = letters[0].upper()
    second_char = letters[1].lower() if len(letters) > 1 else chr(ord("a") + (digest[10] % 26))
    return f"{first_char}{second_char}"


def _pick_behavior(
    behavior_a: ElementBehavior | None,
    behavior_b: ElementBehavior | None,
    condition: Condition,
    digest: bytes,
) -> ElementBehavior:
    """Preserve active behaviors; never collapse two active inputs into 'neutral'."""
    active_inputs = [b for b in (behavior_a, behavior_b) if b is not None and b != "neutral"]
    if len(active_inputs) == 2:
        # Both active: preserve one (biasing by condition so centrifuge/impact stay lively).
        idx = (digest[11] + (1 if condition == "impact" else 0)) % 2
        return active_inputs[idx]
    if len(active_inputs) == 1:
        return active_inputs[0]

    condition_pool: dict[Condition, tuple[ElementBehavior, ...]] = {
        "gentle": ("neutral", "time_slow", "orbit", "neutral"),
        "impact": ("unstable", "chain_spark", "repel", "neutral"),
        "centrifuge": ("orbit", "gravity_well", "chain_spark", "time_slow"),
    }
    pool = condition_pool[condition]
    return pool[digest[11] % len(pool)]


def _pick_shape(behavior: ElementBehavior, condition: Condition, digest: bytes) -> ElementShape:
    """Select an appropriate visual shape for the element."""
    preferred: dict[ElementBehavior, tuple[ElementShape, ...]] = {
        "neutral": ("orb", "hex", "crystal", "wave"),
        "gravity_well": ("core", "ring"),
        "repel": ("ring", "star"),
        "orbit": ("orb", "ring"),
        "unstable": ("star", "core", "hex"),
        "chain_spark": ("star", "wave"),
        "time_slow": ("crystal", "wave"),
    }
    choices = preferred.get(behavior, _SHAPES)
    offset = 1 if condition == "centrifuge" else 0
    return choices[(digest[12] + offset) % len(choices)]


def generate_fallback_element(
    a_raw: str,
    b_raw: str,
    condition: Condition,
    elem_a: ElementModel | None = None,
    elem_b: ElementModel | None = None,
) -> ElementModel:
    """Deterministically synthesize a valid Russian element from inputs and condition."""
    norm_a = normalize_text(elem_a.name if elem_a else a_raw)
    norm_b = normalize_text(elem_b.name if elem_b else b_raw)
    first, second = sorted((norm_a, norm_b))
    canonical = f"{first}+{second}:{condition}"
    digest = hashlib.sha256(canonical.encode("utf-8")).digest()

    name = _make_russian_name(norm_a, norm_b, condition, digest)
    code = _make_code(name, digest)
    behavior = _pick_behavior(
        elem_a.behavior if elem_a else None,
        elem_b.behavior if elem_b else None,
        condition,
        digest,
    )
    shape = _pick_shape(behavior, condition, digest)
    color_primary, color_secondary = _blend_colors(
        elem_a.color_primary if elem_a else None,
        elem_b.color_primary if elem_b else None,
        condition,
        digest,
    )

    base_mass = ((elem_a.mass if elem_a else 1.4) + (elem_b.mass if elem_b else 1.4)) * 0.5
    if condition == "impact":
        base_mass += 0.35
    elif condition == "centrifuge":
        base_mass += 0.15
    mass = round(max(0.3, min(4.0, base_mass)), 2)

    base_gravity = (
        (elem_a.gravity_scale if elem_a else 0.4)
        + (elem_b.gravity_scale if elem_b else 0.4)
    ) * 0.5
    if behavior == "gravity_well":
        base_gravity = max(base_gravity, 0.3)
    gravity_scale = round(max(-0.5, min(1.5, base_gravity)), 2)

    radius = 20 + (digest[13] % 11)  # 20..30, strictly within [18, 34]
    flavor = _FLAVORS[condition][digest[14] % len(_FLAVORS[condition])]
    element_id = f"fb_{digest[:6].hex()}"

    return ElementModel(
        id=element_id,
        name=name,
        code=code,
        shape=shape,
        color_primary=color_primary,
        color_secondary=color_secondary,
        behavior=behavior,
        mass=mass,
        gravity_scale=gravity_scale,
        radius=radius,
        flavor=flavor[:64],
    )
