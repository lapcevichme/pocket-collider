"""Deterministic Russian comedy/morpheme fallback generators for offline/error resilience."""

from __future__ import annotations

import colorsys
import hashlib
import re
from collections.abc import Sequence

from app.models import (
    Condition,
    ElementBehavior,
    ElementModel,
    ElementShape,
    JudgeReactionTag,
)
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
    "gentle": ("Синтез", "Эфир", "Сплав", "Сироп", "Конденсат"),
    "impact": ("Ударный", "Барический", "Турбо", "Взрывной", "Пиковый"),
    "centrifuge": ("Вихревой", "Орбитальный", "Спиральный", "Роторный", "Закрут"),
}

_SAME_PAIR_BASE: dict[Condition, tuple[str, ...]] = {
    "gentle": ("Монолит", "Конденсат", "Сгусток", "Компот", "Кластер"),
    "impact": ("Сверхдавление", "Квант", "Бабах", "Сверхядро", "Разряд"),
    "centrifuge": ("Турбулент", "Вихреядро", "Ротолит", "Миксер", "Аттрактор"),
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
        "Подозрительно мирная реакция — даже колба не дрогнула.",
        "Побочный эффект подозрительно мирного синтеза.",
        "Соединилось мягко и держится на чистом энтузиазме.",
    ),
    "impact": (
        "Получено методом научного тыка со всей дури.",
        "Соседи по колбе до сих пор приходят в себя.",
        "Сжато до хруста — физика сделала вид, что не видела.",
    ),
    "centrifuge": (
        "Закручено так, что компас перешёл в режим вентилятора.",
        "Центробежный блендер превратил это в нечто спорное.",
        "Выжило в Вихре и теперь требует к себе уважения.",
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

_SCAN_FALLBACK_POOL: tuple[tuple[str, dict[str, object]], ...] = (
    (
        "керамическая кружка",
        {
            "id": "scan_mug",
            "name": "Кружка",
            "code": "Mg",
            "shape": "core",
            "color_primary": "#D9A036",
            "color_secondary": "#FEF3C7",
            "behavior": "chain_spark",
            "mass": 1.5,
            "gravity_scale": 0.9,
            "radius": 23,
            "flavor": "Внутри зародилась цивилизация — зато тёплая.",
        },
    ),
    (
        "ноутбук",
        {
            "id": "scan_laptop",
            "name": "Ноутбук",
            "code": "Nb",
            "shape": "hex",
            "color_primary": "#60A5FA",
            "color_secondary": "#DBEAFE",
            "behavior": "unstable",
            "mass": 2.3,
            "gravity_scale": 1.1,
            "radius": 25,
            "flavor": "Кулер воет как Боинг на взлёте от одной вкладки.",
        },
    ),
    (
        "мягкий плед",
        {
            "id": "scan_fabric",
            "name": "Ткань",
            "code": "Tk",
            "shape": "wave",
            "color_primary": "#A78BFA",
            "color_secondary": "#EDE9FE",
            "behavior": "time_slow",
            "mass": 0.7,
            "gravity_scale": 0.35,
            "radius": 22,
            "flavor": "Обнимает крепче гравитации и не пускает наружу.",
        },
    ),
    (
        "бумажный лист",
        {
            "id": "scan_paper",
            "name": "Бумага",
            "code": "Bm",
            "shape": "crystal",
            "color_primary": "#FB7185",
            "color_secondary": "#FFE4E6",
            "behavior": "orbit",
            "mass": 0.45,
            "gravity_scale": -0.25,
            "radius": 20,
            "flavor": "Легче воздуха, пока не прольёшь на неё чай.",
        },
    ),
    (
        "связка ключей",
        {
            "id": "scan_metal",
            "name": "Металл",
            "code": "Fe",
            "shape": "ring",
            "color_primary": "#94A3B8",
            "color_secondary": "#E2E8F0",
            "behavior": "gravity_well",
            "mass": 2.8,
            "gravity_scale": 1.25,
            "radius": 24,
            "flavor": "Звенит в кармане, будто там филиал кузницы.",
        },
    ),
    (
        "комнатный кактус",
        {
            "id": "scan_plant",
            "name": "Растение",
            "code": "Pl",
            "shape": "star",
            "color_primary": "#34D399",
            "color_secondary": "#D1FAE5",
            "behavior": "repel",
            "mass": 1.1,
            "gravity_scale": 0.7,
            "radius": 22,
            "flavor": "Не поливали три недели — живёт на чистом упрямстве.",
        },
    ),
)

_JUDGE_TEMPLATES: dict[JudgeReactionTag, tuple[str, ...]] = {
    "genius": (
        "«{name}» — идеальная прожарка! Даже мишленовский реактор прослезился.",
        "ГОСТ-комиссия в шоке: «{name}» прошёл все пломбы и закрыл заказ!",
        "Вот это опыт! «{name}» сработал так точно, что учебники аплодируют.",
        "«{name}» — редкость: даже не хочется сбрасывать это лапой со стола.",
        "Овации и занавес! «{name}» сыграл главную роль без единой фальши.",
        "Никто не верил, а «{name}» взял и вытащил заказ. Зал в восторге!",
        "Заказчик просит добавки: «{name}» решает всё раньше звонка таймера!",
        "Чистый триумф физики: «{name}» попал в цель с первой искры.",
    ),
    "chaotic": (
        "На кухне пахнет озоном, зато «{name}» подан горячим — блеск!",
        "ГОСТ плачет, но «{name}» как-то решил задачу. Пломбу ставим на глаз.",
        "Трюк выполнен с «{name}»! Дома повторять строго в каске и перчатках.",
        "Шерсть дыбом от «{name}», зато не скучно. Ладно, зачту за смелость.",
        "Декорации рухнули, люстра качается, а «{name}» сорвал аплодисменты!",
        "«{name}» выглядит как план Б после взрыва плана А — но сработало!",
        "Громко, искристо, дерзко: «{name}» расшатал колбу и покорил зал.",
        "Никто не звал фейерверк, но «{name}» так бахнул, что все довольны.",
    ),
    "disaster": (
        "Это не синтез, а горелая кастрюля! «{name}» загнал всех в укрытие.",
        "Акт о ЧП: «{name}» нарушил три закона физики и сорвал пломбу.",
        "Эксперимент ушёл в кювет: «{name}» доказал, как делать точно не надо.",
        "Я понюхал «{name}», фыркнул и ушёл в коробку. Полный провал.",
        "Трагедия в одном акте: «{name}» уронил занавес прямо на суфлёра.",
        "«{name}» так провалил заказ, что даже прибор притворился тостером.",
        "Техника безопасности плачет от «{name}», но квитанцию мы выписали.",
        "Подача сгорела: от «{name}» взвыла сирена, а заказчик сбежал.",
    ),
    "meh": (
        "«{name}» — на вкус как пресный кисель. Съедобно, но без единой искры.",
        "Формально «{name}» прошёл по бумажке, но инспектор уже зевает.",
        "Физика пожала плечами: «{name}» работает, но где же спецэффекты?",
        "Смотрю на «{name}» и лениво моргаю. Ну, бывало и поинтереснее.",
        "Вялый этюд в полутонах: «{name}» дотянул до финала без оваций.",
        "«{name}» — как шутка без развязки: вроде понятно, а смеяться некому.",
        "С натяжкой пойдёт: заказчик хмыкнул на «{name}» и молча кивнул.",
        "Слишком спокойно и предсказуемо — «{name}» еле дотянул до зачёта.",
    ),
}

_RAW_STARTER_ROASTS: tuple[str, ...] = (
    "Эй, «{name}» же сырой с полки! Смешай хоть с чем-нибудь, шеф в ярости!",
    "Нарушение ГОСТ: «{name}» сдан без синтеза! Это коллайдер, а не склад.",
    "Кинуть голый «{name}» в окно сдачи? Даже с дивана видно эту халтуру.",
    "Наука против лени: «{name}» — сырой стартер, сперва свари реакцию!",
    "Позор на премьере: принести «{name}» без единого скрещивания!",
    "Стендап отменяется: сдать стартер «{name}» всухую — плохая шутка.",
    "Прибор обиделся: «{name}» даже не нагрелся! Столкни две сферы в колбе.",
    "Сырьё на входе не берём! Преврати «{name}» в настоящий синтез.",
)

_DUPLICATE_ROASTS: tuple[str, ...] = (
    "«{name}» уже был в прошлом дубле! Хватит греть вчерашний суп.",
    "Дубликат по акту! «{name}» уже отбракован в этом заказе — ищи новый.",
    "Опыт с «{name}» мы уже видели! Науке нужен новый синтез, а не повтор.",
    "Опять «{name}»? Кнопка заела или память как у золотой рыбки? Мяу.",
    "Сыграть «{name}» на бис после провала? Зал требует нового героя!",
    "Серьёзно, снова «{name}»? Дважды одну шутку рассказывать нечестно.",
    "Реактор фиксирует дежавю: «{name}» уже сдавался сюда. Меняй рецепт!",
    "Повтор в колбе! «{name}» во второй раз не проскочит — свари другое.",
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


def compute_resonance_bonus(score: int) -> int:
    """Map judge score (0..100) to resonance bonus in [5, 25]."""
    clamped = max(0, min(100, int(score)))
    return max(5, min(25, 5 + round(clamped * 0.2)))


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

    diff = ((hb - ha + 0.5) % 1.0) - 0.5
    condition_shift = {"gentle": 0.03, "impact": -0.05, "centrifuge": 0.08}[condition]
    h_out = (ha + diff * 0.5 + condition_shift) % 1.0
    s_out = max(0.62, min(0.92, (sa + sb) * 0.5 + 0.08))
    l_out = max(0.55, min(0.72, max(la, lb, 0.56)))

    primary = hsl_to_hex(h_out, s_out, l_out)
    secondary = hsl_to_hex(
        (h_out + 0.04) % 1.0, max(0.55, s_out * 0.8), min(0.92, l_out + 0.22)
    )
    return primary, secondary


def _extract_russian_stem(term: str, digest_byte: int) -> str:
    """Extract a clean Russian morpheme stem from a normalized term."""
    cleaned = re.sub(r"[^а-я0-9 ]+", "", normalize_text(term)).strip()
    if not cleaned:
        return _FALLBACK_ROOTS[digest_byte % len(_FALLBACK_ROOTS)]
    word = cleaned.split()[0]
    if len(word) <= 4:
        return word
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

    radius = 20 + (digest[13] % 11)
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


def _matches_recent(candidate: str, recent_norm: set[str]) -> bool:
    cand_norm = normalize_text(candidate)
    if cand_norm in recent_norm:
        return True
    for prev in recent_norm:
        if len(prev) >= 12 and (cand_norm in prev or prev in cand_norm):
            return True
    return False


def _pick_verdict_from_pool(
    pool: tuple[str, ...],
    short_name: str,
    digest: bytes,
    attempt_number: int | None,
    mood_seed: int | None,
    recent_verdicts: Sequence[str] | None,
) -> str:
    """Pick a deterministic non-repeating verdict line from pool."""
    recent_norm = {
        normalize_text(v)
        for v in (recent_verdicts or ())
        if isinstance(v, str) and v.strip()
    }
    attempt_offset = (attempt_number - 1) if attempt_number is not None else 0
    seed_offset = mood_seed if mood_seed is not None else 0
    base_idx = (digest[2] + attempt_offset + seed_offset) % len(pool)

    for offset in range(len(pool)):
        candidate = pool[(base_idx + offset) % len(pool)].format(name=short_name)[:140]
        if not _matches_recent(candidate, recent_norm):
            return candidate
    return pool[base_idx].format(name=short_name)[:140]


def generate_fallback_verdict(
    order_id: str,
    order_text: str,
    element_name: str,
    behavior: ElementBehavior,
    flavor: str = "",
    condition: Condition | None = None,
    attempt_number: int | None = None,
    recent_verdicts: Sequence[str] | None = None,
    is_raw_starter: bool | None = None,
    is_duplicate: bool | None = None,
    mood_seed: int | None = None,
) -> tuple[int, str, JudgeReactionTag, int]:
    """Deterministically score and roast a submitted element for a Quantum Order."""
    seed = (
        f"{normalize_text(order_id)}|{normalize_text(element_name)}|"
        f"{behavior}|{condition or 'none'}"
    )
    digest = hashlib.sha256(seed.encode("utf-8")).digest()

    clean_name = " ".join(element_name.strip().split())[:22]
    short_name = (clean_name[0].upper() + clean_name[1:]) if clean_name else "Нечто"

    if is_duplicate:
        score = 6 + (digest[0] % 16)
        tag: JudgeReactionTag = "disaster"
        verdict = _pick_verdict_from_pool(
            _DUPLICATE_ROASTS,
            short_name=short_name,
            digest=digest,
            attempt_number=attempt_number,
            mood_seed=mood_seed,
            recent_verdicts=recent_verdicts,
        )
        return score, verdict, tag, compute_resonance_bonus(score)

    if is_raw_starter:
        score = 8 + (digest[0] % 16)
        tag = "disaster"
        verdict = _pick_verdict_from_pool(
            _RAW_STARTER_ROASTS,
            short_name=short_name,
            digest=digest,
            attempt_number=attempt_number,
            mood_seed=mood_seed,
            recent_verdicts=recent_verdicts,
        )
        return score, verdict, tag, compute_resonance_bonus(score)

    order_words = {
        w[:4]
        for w in re.findall(r"[а-яa-z0-9]{4,}", normalize_text(order_text))
    }
    elem_words = {
        w[:4]
        for w in re.findall(r"[а-яa-z0-9]{4,}", normalize_text(f"{element_name} {flavor}"))
    }
    overlap = len(order_words & elem_words)

    score = 42 + (digest[0] % 44) + min(14, overlap * 10)
    if behavior in ("unstable", "chain_spark") and condition == "impact":
        score += 5
    elif behavior in ("gravity_well", "time_slow"):
        score += 4
    score = max(12, min(97, score))

    if score >= 82:
        tag = (
            "chaotic" if behavior in ("unstable", "chain_spark") and digest[1] % 2 == 0 else "genius"
        )
    elif behavior in ("unstable", "chain_spark", "repel") or score >= 62:
        tag = "chaotic"
    elif score <= 34:
        tag = "disaster"
    else:
        tag = "meh"

    verdict = _pick_verdict_from_pool(
        _JUDGE_TEMPLATES[tag],
        short_name=short_name,
        digest=digest,
        attempt_number=attempt_number,
        mood_seed=mood_seed,
        recent_verdicts=recent_verdicts,
    )
    return score, verdict, tag, compute_resonance_bonus(score)


def generate_scan_fallback(image_bytes: bytes) -> tuple[str, ElementModel]:
    """Deterministically turn any photo payload into a valid V3 desk-item ElementModel."""
    digest = hashlib.sha256(image_bytes).digest()
    detected_object, raw_elem = _SCAN_FALLBACK_POOL[digest[0] % len(_SCAN_FALLBACK_POOL)]
    return detected_object, ElementModel.model_validate(raw_elem)
