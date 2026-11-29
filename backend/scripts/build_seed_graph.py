"""Curated offline seed graph generator and strict validator for Pocket Collider V4.

Generates `app/data/seed_graph.json` and validates every invariant against
`shared/element.schema.json` and `docs/CONTRACTS.md`.

Usage:
    uv run --with jsonschema python backend/scripts/build_seed_graph.py
    uv run --with jsonschema python backend/scripts/build_seed_graph.py --check
"""

from __future__ import annotations

import argparse
import colorsys
import json
import re
import sys
from collections import Counter, deque
from pathlib import Path
from typing import Any

import jsonschema

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMA_PATH = REPO_ROOT / "shared" / "element.schema.json"
OUTPUT_PATH = REPO_ROOT / "app" / "data" / "seed_graph.json"

CONDITIONS = ("gentle", "impact", "centrifuge")
SHAPES = ("orb", "hex", "crystal", "ring", "star", "core", "wave")
BEHAVIORS = (
    "neutral",
    "gravity_well",
    "repel",
    "orbit",
    "unstable",
    "chain_spark",
    "time_slow",
)
ACTIVE_BEHAVIORS = tuple(b for b in BEHAVIORS if b != "neutral")

STARTER_IDS = ["water", "fire", "earth", "air"]
UNLOCK_IDS = ["human", "electricity", "cat", "money", "coffee", "deadline"]


def normalize_lemma(raw: str) -> str:
    """Normalize an element name identically to TypeScript normalizeName()."""
    collapsed = " ".join(raw.strip().lower().replace("ё", "е").split())
    return collapsed


def resolve_synonym(raw: str, synonyms: dict[str, str]) -> str:
    """Normalize name and apply synonym table."""
    norm = normalize_lemma(raw)
    return synonyms.get(norm, norm)


def canonical_key(a_name: str, b_name: str, condition: str, synonyms: dict[str, str]) -> str:
    """Build canonical recipe key matching CONTRACTS.md Section 5."""
    if condition not in CONDITIONS:
        raise ValueError(f"Invalid condition: {condition!r}")
    norm_a = resolve_synonym(a_name, synonyms)
    norm_b = resolve_synonym(b_name, synonyms)
    first, second = (norm_a, norm_b) if norm_a <= norm_b else (norm_b, norm_a)
    return f"{first}+{second}:{condition}"


def hsl_lightness(hex_color: str) -> float:
    """Return HSL lightness in [0.0, 1.0] for #RRGGBB hex color."""
    cleaned = hex_color.lstrip("#")
    r = int(cleaned[0:2], 16) / 255.0
    g = int(cleaned[2:4], 16) / 255.0
    b = int(cleaned[4:6], 16) / 255.0
    _, lightness, _ = colorsys.rgb_to_hls(r, g, b)
    return lightness


# Braun / Teenage Engineering matte enamel pigment harmonization (L >= 0.45).
TE_COLOR_MAP: dict[str, str] = {
    "#60A5FA": "#5289C7",
    "#64748B": "#C4BEB0",
    "#718299": "#ABA598",
    "#94A3B8": "#BEB8AA",
    "#CBD5E1": "#DDD7C9",
    "#E2E8F0": "#EDE8DC",
    "#F97316": "#E85A2A",
    "#FB923C": "#E87A45",
    "#0EA5E9": "#54A682",
    "#38BDF8": "#599EC0",
    "#7DD3FC": "#7BB4CC",
    "#67E8F9": "#68B5AE",
    "#34D399": "#54A682",
    "#FACC15": "#D9A036",
    "#FBBF24": "#DBA742",
    "#F59E0B": "#D49232",
    "#FDE047": "#E2BE5B",
    "#FEF08A": "#EAD489",
    "#C084FC": "#8B78C4",
    "#A78BFA": "#8270BD",
    "#818CF8": "#6E80C4",
    "#E879F9": "#C7749B",
    "#FB7185": "#D66560",
    "#F87171": "#CF5D57",
    "#93C5FD": "#7CA6D1",
}


def el(
    id: str,
    name: str,
    code: str,
    shape: str,
    color_primary: str,
    color_secondary: str,
    behavior: str,
    mass: float,
    gravity_scale: float,
    radius: int,
    flavor: str,
) -> dict[str, Any]:
    """Construct an element dictionary conforming to shared/element.schema.json."""
    primary = TE_COLOR_MAP.get(color_primary.upper(), color_primary)
    secondary = TE_COLOR_MAP.get(color_secondary.upper(), color_secondary)
    return {
        "id": id,
        "name": name,
        "code": code,
        "shape": shape,
        "color_primary": primary,
        "color_secondary": secondary,
        "behavior": behavior,
        "mass": mass,
        "gravity_scale": gravity_scale,
        "radius": radius,
        "flavor": flavor,
    }


ELEMENTS_LIST: list[dict[str, Any]] = [
    # --- 4 Classical Starters (Exact V5 Contract) ---
    el("water", "Вода", "Aq", "orb", "#54A682", "#CCFBF1", "neutral", 1.2, 0.85, 22, "Течёт, кипит, спасает в жару и топит гаджеты."),
    el("fire", "Огонь", "Ig", "star", "#E85A2A", "#FED7AA", "neutral", 0.5, -0.25, 21, "Греет, жарит и решает любые споры радикально."),
    el("earth", "Земля", "Er", "hex", "#A68B6B", "#EFE7DC", "neutral", 2.6, 1.3, 24, "Опора для гор, кактусов, кладов и человечества."),
    el("air", "Воздух", "Ar", "wave", "#7BB4CC", "#E0F2FE", "neutral", 0.35, -0.45, 21, "Невидимый, бесплатный и дует из форточки прямо в шею."),

    # --- 6 Collapse-Unlock Elements (Exact V5 Contract) ---
    el("human", "Человек", "Hu", "core", "#E09F7D", "#FDE8DC", "neutral", 1.5, 0.95, 23, "Венец эволюции, забывший зачем зашёл на кухню."),
    el("electricity", "Электричество", "El", "star", "#D9A036", "#FEF3C7", "chain_spark", 0.5, 0.0, 21, "Оживляет тостеры, роботов и молнии в небе."),
    el("cat", "Кот", "Ct", "orb", "#D9A036", "#FEF3C7", "neutral", 0.85, 0.35, 22, "Пушистый агент хаоса. В три ночи особенно активен."),
    el("money", "Деньги", "Mn", "crystal", "#4D9E7A", "#D1FAE5", "neutral", 1.4, 0.6, 22, "Бумажки с суперсилой: исчезают быстрее зарплаты."),
    el("coffee", "Кофе", "Cf", "wave", "#B8845A", "#F3E2CF", "neutral", 1.1, 0.75, 22, "Топливо для людей, идей и сомнительных решений."),
    el("deadline", "Дедлайн", "Dl", "hex", "#CF5D57", "#FEE2E2", "gravity_well", 2.2, 1.2, 23, "Тяжёлый, неизбежный и всегда наступает вчера."),

    # --- Depth 1 (30 distinct results from all 10 starter pairs x 3 conditions) ---
    # 1. Вода + Вода
    el("puddle", "Лужа", "Lz", "wave", "#5289C7", "#DBEAFE", "neutral", 1.1, 0.8, 22, "Магнит для новых белых кроссовок в дождливый день."),
    el("wave", "Волна", "Wl", "wave", "#599EC0", "#E0F2FE", "repel", 1.5, 0.7, 24, "Накрывает с головой и уносит пляжные шлёпанцы."),
    el("whirlpool", "Водоворот", "Wh", "ring", "#68B5AE", "#CCFBF1", "gravity_well", 2.4, 0.55, 27, "Закручивает всё вокруг в воронку до самого дна."),
    # 2. Огонь + Огонь
    el("bonfire", "Костёр", "Bn", "star", "#E87A45", "#FFEDD5", "neutral", 0.9, 0.1, 23, "Собирает гитару, зефир и дым строго в глаза."),
    el("explosion", "Взрыв", "Ex", "core", "#CF5D57", "#FEE2E2", "unstable", 1.8, -0.1, 26, "Было громко, ярко и совершенно не по технике."),
    el("plasma", "Плазма", "Pl", "core", "#C7749B", "#FCE7F3", "chain_spark", 0.8, -0.15, 24, "Четвёртое состояние материи, стреляющее искрами."),
    # 3. Кофе + Кофе
    el("americano", "Американо", "Am", "wave", "#B8845A", "#F3E2CF", "neutral", 1.0, 0.7, 21, "Водичка со вкусом былых амбиций и бессонной ночи."),
    el("tachycardia", "Тахикардия", "Tc", "star", "#D66560", "#FFE4E6", "chain_spark", 0.9, -0.1, 22, "Сердце стучит азбукой Морзе: давай ещё чашку!"),
    el("cappuccino", "Капучино", "Cp", "orb", "#DBA742", "#FEF9C3", "orbit", 1.0, 0.2, 22, "Пенка кружится, пока ты фоткаешь её для сторис."),
    # 4. Кот + Кот
    el("purr_pile", "Клубок котов", "Kp", "orb", "#D9A036", "#FEF3C7", "gravity_well", 2.4, 0.6, 27, "Урчащая масса затягивает на диван всех в доме."),
    el("cat_fight", "Шерсть столбом", "Ss", "star", "#E2BE5B", "#FEF9C3", "unstable", 1.2, 0.0, 23, "Ночной тыгыдык перерос в территориальный спор."),
    el("cat_tornado", "Котонадо", "Kt", "ring", "#E87A45", "#FFEDD5", "orbit", 1.1, 0.05, 25, "Два кота кружатся за одним красным огоньком."),
    # 5. Вода + Огонь
    el("steam", "Пар", "Pr", "wave", "#C4BEB0", "#EDE8DC", "neutral", 0.4, -0.45, 21, "Облачко горячего пара, как над свежим чайником."),
    el("boiling_water", "Кипяток", "Kw", "core", "#E85A2A", "#FED7AA", "unstable", 1.3, 0.65, 23, "Булькает сердито и обжигает самых нетерпеливых."),
    el("geyser", "Гейзер", "Gs", "ring", "#599EC0", "#E0F2FE", "repel", 1.7, -0.2, 25, "Мощный фонтан, отталкивающий всё от себя."),
    # 6. Вода + Кофе
    el("latte", "Латте", "Lt", "orb", "#DBA742", "#FEF9C3", "neutral", 1.2, 0.7, 22, "Много нежной пенки и мягкий вкус доброго утра."),
    el("cold_brew", "Холодный брю", "Cb", "crystal", "#7BB4CC", "#F0F9FF", "time_slow", 1.3, 0.45, 23, "Заваривался двенадцать часов, никуда не спешит."),
    el("iced_raf", "Ледяной раф", "Ir", "ring", "#68B5AE", "#CCFBF1", "orbit", 1.1, 0.25, 23, "Сладкий прохладный вихрь по цене хорошего обеда."),
    # 7. Вода + Кот
    el("wet_cat", "Мокрый кот", "Wc", "wave", "#599EC0", "#E0F2FE", "repel", 1.1, 0.5, 21, "Выглядит как обиженная сова и планирует месть."),
    el("bath_day", "Банный день", "Bd", "orb", "#7BB4CC", "#F0F9FF", "time_slow", 1.4, 0.6, 23, "Шерсть налипла на плитку, все в замедленном шоке."),
    el("cat_shower", "Котодуш", "Ks", "ring", "#54A682", "#D1FAE5", "orbit", 1.0, 0.15, 22, "Кот кружится по ванной на реактивной тяге."),
    # 8. Кофе + Огонь
    el("espresso", "Крепкий эспрессо", "Es", "core", "#B8845A", "#F3E2CF", "chain_spark", 1.2, 0.4, 21, "Один глоток — и ты слышишь цвета и сигнал Wi-Fi."),
    el("turka_eruption", "Побег из турки", "Pt", "wave", "#E85A2A", "#FED7AA", "unstable", 0.9, -0.2, 24, "Отвернулся на секунду — вся плита уже в пене."),
    el("burnt_coffee", "Угольный латте", "Ul", "hex", "#ABA598", "#EDE8DC", "repel", 1.5, 0.9, 22, "Бариста отвлёкся, а вкус теперь как у костра."),
    # 9. Кот + Кофе
    el("cat_cafe", "Котокафе", "Kc", "orb", "#DBA742", "#FEF9C3", "neutral", 1.3, 0.65, 24, "Шерсть в капучино считается бесплатным топпингом."),
    el("night_zoomies", "Ночной тыгыдык", "Tz", "star", "#E87A45", "#FFEDD5", "unstable", 0.85, -0.15, 23, "Три часа ночи. Кот нашёл невидимого врага."),
    el("spilled_coffee", "Лужа на столе", "Ls", "wave", "#599EC0", "#E0F2FE", "chain_spark", 1.1, 0.55, 24, "Кот хотел как лучше, но толкнул кружку лапой."),
    # 10. Кот + Огонь
    el("warm_lap", "Тёплый бочок", "Tb", "orb", "#E2BE5B", "#FEF9C3", "time_slow", 1.3, 0.75, 23, "Греет лучше батареи и усыпляет за три минуты."),
    el("singed_whiskers", "Палёные усы", "Pu", "star", "#E87A45", "#FFEDD5", "repel", 0.8, -0.15, 21, "Любопытство победило инстинкт. Кот в шоке."),
    el("chaos_gremlin", "Бес в пушистом", "Bp", "core", "#CF5D57", "#FEE2E2", "unstable", 1.1, 0.1, 23, "Уронил ёлку, поджёг тапок, смотрит с укором."),

    # --- Природа, Погода и Стихии ---
    el("wind", "Ветер", "Wn", "wave", "#7BB4CC", "#E0F2FE", "repel", 0.4, -0.4, 21, "Перелистывает страницы и путает причёску."),
    el("hurricane", "Ураган", "Ur", "ring", "#5289C7", "#DBEAFE", "repel", 1.9, -0.25, 28, "Сдувает зонты, заборы и планы на пикник."),
    el("tornado", "Торнадо", "Tr", "ring", "#6E80C4", "#E0E7FF", "orbit", 2.1, -0.2, 28, "Воздушная карусель, в которую лучше не попадать."),
    el("smoke", "Дым", "Sm", "wave", "#ABA598", "#EDE8DC", "neutral", 0.4, -0.45, 22, "Ползёт вверх, но всегда находит твои глаза."),
    el("ash", "Пепел", "Pp", "orb", "#BEB8AA", "#F5F3EE", "neutral", 0.4, -0.25, 20, "То, что осталось от костра, идей и шашлыка."),
    el("wildfire", "Пожар", "Wf", "star", "#E85A2A", "#FED7AA", "unstable", 1.6, -0.1, 26, "Стихия вышла из-под контроля и требует воду."),
    el("firestorm", "Огненный смерч", "Fs", "ring", "#CF5D57", "#FEE2E2", "orbit", 2.2, -0.2, 29, "Огненная спираль, кружащая всё вокруг."),
    el("cloud", "Облако", "Cl", "wave", "#E2E8F0", "#EDE8DC", "neutral", 0.45, -0.4, 25, "Плывёт по небу, похожее на сонного барашка."),
    el("rain", "Дождь", "Rn", "wave", "#5289C7", "#DBEAFE", "neutral", 0.9, 0.7, 22, "Идёт ровно в тот день, когда ты помыл окна."),
    el("storm", "Шторм", "St", "ring", "#6E80C4", "#E0E7FF", "chain_spark", 1.8, 0.2, 27, "Море кипит, ветер воет, чайки в укрытии."),
    el("mud", "Грязь", "Md", "hex", "#B8845A", "#F3E2CF", "time_slow", 2.3, 1.25, 24, "Вязкая классика осенних тропинок и дачных дорог."),
    el("clay", "Глина", "Cy", "hex", "#E87A45", "#FFEDD5", "neutral", 2.4, 1.2, 24, "Мягкая порода, из которой лепили первые кружки."),
    el("swamp", "Болото", "Sw", "wave", "#54A682", "#D1FAE5", "time_slow", 2.5, 1.15, 27, "Булькает, затягивает сапоги и хранит лягушек."),
    el("lava", "Лава", "Lv", "core", "#E85A2A", "#FED7AA", "unstable", 2.9, 1.25, 27, "Раскалённый камень, по которому не стоит ходить."),
    el("volcano", "Вулкан", "Vc", "core", "#CF5D57", "#FEE2E2", "unstable", 3.6, 1.4, 31, "Спит веками, но просыпается максимально эффектно."),
    el("obsidian", "Обсидиан", "Ob", "crystal", "#8270BD", "#EDE9FE", "neutral", 3.0, 1.3, 25, "Острое вулканическое стекло мгновенной закалки."),
    el("dust", "Пыль", "Ds", "orb", "#C4BEB0", "#EDE8DC", "neutral", 0.35, -0.2, 18, "Появляется на полке через час после уборки."),
    el("sandstorm", "Песчаная буря", "Sb", "ring", "#DBA742", "#FEF9C3", "repel", 1.7, 0.3, 27, "Колючий вихрь пустыни, забивающий все карманы."),
    el("island", "Остров", "Is", "hex", "#76B88D", "#DCFCE7", "neutral", 3.2, 1.2, 29, "Кусок суши посреди океана с одной пальмой."),
    el("stone", "Камень", "Rk", "hex", "#BEB8AA", "#F5F3EE", "neutral", 2.8, 1.3, 24, "Молчаливый свидетель геологических эпох."),
    el("mountain", "Гора", "Mt", "crystal", "#ABA598", "#EDE8DC", "gravity_well", 3.8, 1.45, 32, "Не сдвинуть с места, зато вид с вершины шикарный."),
    el("planet", "Планета", "Pn", "orb", "#599EC0", "#E0F2FE", "gravity_well", 3.9, 0.8, 33, "Большой каменный шар с атмосферой и пробками."),
    el("rainbow", "Радуга", "Rb", "ring", "#C7749B", "#FCE7F3", "orbit", 0.4, -0.45, 25, "Разноцветный мост между дождём и хорошим днём."),
    el("fog", "Туман", "Fg", "wave", "#7BB4CC", "#F0F9FF", "time_slow", 0.6, -0.1, 26, "Скрывает дорогу дальше вытянутой руки."),
    el("brick", "Кирпич", "Bk", "hex", "#D66560", "#FFE4E6", "neutral", 2.5, 1.3, 23, "Обожжённый строительный блок для дома и печи."),
    el("sand", "Песок", "Sd", "orb", "#E2BE5B", "#FEF9C3", "neutral", 1.6, 1.05, 19, "Мелкий кремний, который потом везде в рюкзаке."),
    el("glass", "Стекло", "Gl", "crystal", "#7BB4CC", "#E0F2FE", "neutral", 1.9, 1.0, 22, "Расплавленный песок, ставший прозрачным щитом."),
    el("diamond", "Алмаз", "Dm", "crystal", "#68B5AE", "#CCFBF1", "neutral", 3.4, 1.35, 24, "Углерод, выдержавший колоссальное давление."),
    el("gold", "Золото", "Au", "hex", "#DBA742", "#FEF9C3", "neutral", 3.7, 1.45, 24, "Блестящий металл, сводящий с ума пиратов."),
    el("forest", "Лес", "Fr", "crystal", "#54A682", "#D1FAE5", "time_slow", 2.7, 1.0, 29, "Сосны, грибы, тишина и ни одной розетки."),
    el("cactus", "Кактус", "Ck", "crystal", "#76B88D", "#DCFCE7", "repel", 1.3, 0.85, 21, "Неприхотливый зелёный ёж на солнечном окне."),
    el("ocean", "Океан", "Oc", "wave", "#5289C7", "#DBEAFE", "gravity_well", 3.5, 1.25, 31, "Бездонная толща воды с китами и тайнами."),
    el("iceberg", "Айсберг", "Ib", "crystal", "#7BB4CC", "#F0F9FF", "time_slow", 3.3, 0.9, 28, "Девять десятых скрыто под водой, как в любом ТЗ."),
    el("oil", "Нефть", "Ol", "wave", "#ABA598", "#EDE8DC", "neutral", 1.4, 0.7, 23, "Чёрное золото древних папоротников."),

    # --- Электричество, Технологии и Космос ---
    el("static_spark", "Статика", "Ss2", "star", "#E2BE5B", "#FEF9C3", "chain_spark", 0.35, -0.3, 18, "Бьёт током от свитера, кота и дверной ручки."),
    el("lightning", "Молния", "Ln", "star", "#D9A036", "#FEF3C7", "chain_spark", 0.6, -0.15, 22, "Мгновенный небесный разряд в миллион вольт."),
    el("thunderstorm", "Гроза", "Th", "ring", "#6E80C4", "#E0E7FF", "chain_spark", 1.8, 0.1, 28, "Гром гремит, молнии сверкают, кот под кроватью."),
    el("metal", "Металл", "Fe", "hex", "#C4BEB0", "#EDE8DC", "neutral", 3.1, 1.35, 24, "Крепкий сплав, выплавленный из руды и искр."),
    el("magnet", "Магнит", "Mg", "ring", "#D66560", "#FFE4E6", "gravity_well", 2.4, 1.0, 24, "Притягивает скрепки, ключи и чужие взгляды."),
    el("robot", "Робот", "Rb2", "core", "#599EC0", "#E0F2FE", "orbit", 2.5, 1.0, 25, "Железный помощник, который не устаёт и не ноет."),
    el("electrolysis", "Электролиз", "Ez", "orb", "#68B5AE", "#CCFBF1", "neutral", 1.0, 0.1, 21, "Разлагает воду током на чистые газы."),
    el("electroshock", "Электрошок", "Ek", "star", "#CF5D57", "#FEE2E2", "repel", 1.1, 0.0, 23, "Бодрит эффективнее любого будильника и кофе."),
    el("tsunami", "Цунами", "Tn", "wave", "#5289C7", "#DBEAFE", "repel", 3.4, 0.9, 31, "Гигантская стена воды, меняющая берега."),
    el("welding", "Сварка", "Wd", "star", "#E87A45", "#FFEDD5", "chain_spark", 2.0, 0.8, 22, "Сноп ярких искр, склеивающий сталь намертво."),
    el("laser", "Лазер", "Lz2", "crystal", "#CF5D57", "#FEE2E2", "chain_spark", 0.8, 0.0, 21, "Тонкий красный луч, любимая игрушка кота."),
    el("supernova", "Сверхновая", "Sn", "star", "#E85A2A", "#FED7AA", "unstable", 3.6, 0.0, 34, "Ослепительный финал жизни массивной звезды."),
    el("space", "Космос", "Sp", "ring", "#8B78C4", "#EDE9FE", "orbit", 1.6, -0.15, 26, "Бескрайняя пустота со звёздами и тишиной."),
    el("star", "Звезда", "Sr", "star", "#E2BE5B", "#FEF9C3", "gravity_well", 3.5, 0.3, 28, "Термоядерный маяк в тёмной бездне космоса."),
    el("sun", "Солнце", "Su", "core", "#DBA742", "#FEF9C3", "gravity_well", 3.9, 0.4, 32, "Главный обогреватель Земли без кнопки выключения."),
    el("moon", "Луна", "Mn2", "orb", "#DDD7C9", "#EDE8DC", "orbit", 2.2, 0.2, 24, "Верный ночной спутник, управляющий приливами."),
    el("comet", "Комета", "Cm", "wave", "#68B5AE", "#CCFBF1", "orbit", 1.4, 0.05, 23, "Ледяная странница с ярким хвостом на полнеба."),
    el("meteorite", "Метеорит", "Mr", "hex", "#ABA598", "#EDE8DC", "unstable", 2.8, 1.35, 25, "Космический булыжник с огненным приземлением."),
    el("black_hole", "Чёрная дыра", "Bh", "core", "#8270BD", "#EDE9FE", "gravity_well", 4.0, 0.2, 33, "Глотает свет, планеты и потерянные носки."),
    el("airplane", "Самолёт", "Ap", "crystal", "#7BB4CC", "#F0F9FF", "orbit", 2.6, -0.25, 27, "Железная птица, несущая тебя в отпуск."),
    el("robot_vacuum", "Робот-пылесос", "Rv", "ring", "#C4BEB0", "#EDE8DC", "orbit", 2.0, 0.7, 24, "Боевая колесница для отважного домашнего кота."),

    # --- Еда, Мифы, Люди и Жизнь ---
    el("dragon", "Дракон", "Dr", "star", "#E85A2A", "#FED7AA", "unstable", 3.3, 0.3, 30, "Огнедышащий ящер, охраняющий гору золота."),
    el("phoenix", "Феникс", "Px", "star", "#DBA742", "#FEF9C3", "chain_spark", 1.5, -0.35, 26, "Сгорает дотла и каждый раз возвращается бодрым."),
    el("pizza", "Пицца", "Pz", "hex", "#E87A45", "#FFEDD5", "gravity_well", 2.1, 0.9, 26, "Круглый шедевр с сыром, объединяющий любую компанию."),
    el("borscht", "Борщ", "Br", "orb", "#D66560", "#FFE4E6", "neutral", 2.2, 1.0, 25, "Наваристая классика со сметаной и чесночком."),
    el("barbecue", "Шашлык", "Sh", "hex", "#B8845A", "#F3E2CF", "neutral", 1.8, 0.95, 24, "Дым от мангала слышен за три квартала."),
    el("treasure", "Клад", "Ts", "crystal", "#DBA742", "#FEF9C3", "gravity_well", 3.0, 1.25, 26, "Сундук с золотом под старым дубом на острове."),
    el("inflation", "Инфляция", "In", "wave", "#CF5D57", "#FEE2E2", "repel", 0.7, -0.35, 24, "Вчера на это можно было купить кофе, сегодня — крышку."),
    el("vozdukhan", "Воздухан", "Vz", "wave", "#7BB4CC", "#E0F2FE", "repel", 0.5, -0.35, 22, "Обещал сделать к вечеру и красиво растворился."),
    el("swimmer", "Пловец", "Sm2", "wave", "#599EC0", "#E0F2FE", "orbit", 1.5, 0.5, 23, "Проплывает километр до завтрака, а ты нет."),
    el("pirate", "Пират", "Pi", "hex", "#D66560", "#FFE4E6", "repel", 1.9, 0.85, 25, "Ищет сундук сокровищ и попугая покруче."),
    el("mermaid", "Русалка", "Rm", "wave", "#68B5AE", "#CCFBF1", "orbit", 1.4, 0.4, 24, "Поёт на скале и игнорирует законы биологии."),
    el("chef", "Повар", "Ch", "core", "#E87A45", "#FFEDD5", "neutral", 1.7, 0.85, 24, "Превращает три случайных продукта в ресторанный ужин."),
    el("firefighter", "Пожарный", "Ff", "core", "#CF5D57", "#FEE2E2", "repel", 2.3, 1.0, 25, "Приезжает туда, откуда все остальные убегают."),
    el("prometheus", "Прометей", "Pm", "star", "#E85A2A", "#FED7AA", "chain_spark", 2.0, 0.4, 26, "Принёс людям огонь и получил вечный выговор."),
    el("farmer", "Фермер", "Fm", "hex", "#76B88D", "#DCFCE7", "neutral", 2.0, 1.05, 24, "Просыпается с петухами и знает всё о погоде."),
    el("miner", "Шахтёр", "Mk", "hex", "#ABA598", "#EDE8DC", "gravity_well", 2.6, 1.25, 25, "Добывает уголь, руду и редкие алмазы из глубин."),
    el("dacha_owner", "Дачник", "Dc", "orb", "#95BA5B", "#ECFCCB", "time_slow", 1.9, 1.0, 24, "Едет в субботу в 6 утра сажать кабачки."),
    el("barista", "Бариста", "Ba", "orb", "#B8845A", "#F3E2CF", "orbit", 1.4, 0.7, 22, "Рисует котика на пенке и знает имя каждого гостя."),
    el("programmer", "Программист", "Pg", "crystal", "#6E80C4", "#E0E7FF", "chain_spark", 1.6, 0.8, 24, "Превращает кофе в код, а баги — в фичи."),
    el("all_nighter", "Сова-полуночник", "An", "wave", "#8B78C4", "#F3E8FF", "time_slow", 1.3, 0.3, 23, "Просыпается к полуночи, засыпает под будильник."),
    el("cat_lover", "Кошатник", "Kl", "orb", "#D9A036", "#FEF3C7", "gravity_well", 1.7, 0.8, 24, "Имеет в телефоне три тысячи фото спящего кота."),
    el("vet", "Ветеринар", "Vt", "orb", "#54A682", "#D1FAE5", "time_slow", 1.6, 0.75, 23, "Умеет измерить температуру тигру и успокоить кота."),
    el("scientist", "Учёный", "Sc", "crystal", "#599EC0", "#E0F2FE", "orbit", 1.5, 0.7, 23, "Ставит смелые опыты и всё записывает в журнал."),
    el("cyborg", "Киборг", "Cb2", "core", "#6E80C4", "#E0E7FF", "chain_spark", 2.7, 1.1, 26, "Наполовину человек, наполовину заряженный гаджет."),
    el("millionaire", "Миллионер", "Ml", "crystal", "#4D9E7A", "#D1FAE5", "gravity_well", 2.4, 0.9, 26, "Покупает раф не глядя на ценник в меню."),
    el("startup_founder", "Стартапер", "Sf", "ring", "#E2BE5B", "#FEF9C3", "orbit", 1.5, 0.25, 24, "Верит в пивот, кофеин и презентацию на три слайда."),
    el("student", "Студент", "St2", "orb", "#7BB4CC", "#F0F9FF", "unstable", 1.3, 0.55, 22, "Учит весь семестр за одну ночь перед экзаменом."),
    el("burnout", "Выгорание", "Bo", "core", "#CF5D57", "#FEE2E2", "unstable", 1.4, 0.1, 24, "Горит ярко, но ровно до ближайших выходных."),
    el("friendship", "Дружба", "Dr2", "orb", "#E87A45", "#FFEDD5", "gravity_well", 1.8, 0.7, 25, "Держится на мемах, взаимовыручке и тёплом чае."),
    el("crowd", "Толпа", "Tp", "hex", "#C4BEB0", "#EDE8DC", "repel", 3.1, 1.2, 29, "Шумный поток людей в час пик у входа в метро."),
    el("party", "Вечеринка", "Pt2", "star", "#C7749B", "#FCE7F3", "chain_spark", 1.7, 0.2, 26, "Музыка громкая, пицца тёплая, домой не хочется."),
    el("astronaut", "Космонавт", "As", "ring", "#8B78C4", "#EDE9FE", "orbit", 1.6, -0.3, 25, "Смотрит на Землю в иллюминатор и пьёт из тюбика."),
    el("knight", "Рыцарь", "Kn", "hex", "#BEB8AA", "#F5F3EE", "neutral", 3.0, 1.3, 26, "В сверкающих доспехах и с принципами чести."),
    el("hero", "Герой", "Hr", "star", "#DBA742", "#FEF9C3", "repel", 2.5, 0.6, 27, "Приходит в последний момент и спасает весь мир."),
    el("cosmic_cat", "Кот в космосе", "Kc2", "ring", "#8B78C4", "#F3E8FF", "orbit", 1.2, -0.35, 26, "Летит сквозь галактику под синтезаторный бит."),
    el("overtime", "Сверхурочные", "Ov", "hex", "#54A682", "#D1FAE5", "gravity_well", 2.4, 0.9, 25, "Хорошая прибавка в обмен на вечер пятницы."),
    el("salary", "Зарплата", "Zp", "crystal", "#4D9E7A", "#D1FAE5", "orbit", 1.3, -0.15, 23, "Приятный момент между уведомлением и оплатой счетов."),
    el("procrastination", "Прокрастинация", "Pc", "wave", "#8B78C4", "#F3E8FF", "time_slow", 1.6, 0.3, 25, "Сначала помою кружку, а потом уже спасу мир."),
    el("crunch", "Кранч", "Cr", "core", "#CF5D57", "#FEE2E2", "unstable", 2.8, 1.15, 26, "Срочный рывок перед финалом, когда сна больше нет."),

    # --- V6 Optical Cheat-Scanner Core Items (Clean Base Nouns) ---
    el("fabric", "Ткань", "Tk", "wave", "#8FA8C8", "#E0F2FE", "neutral", 0.7, 0.25, 22, "Мягкая материя: от паруса до уютного пледа."),
    el("laptop", "Ноутбук", "Nb", "core", "#8C9AB0", "#EDE8DC", "unstable", 2.3, 1.15, 26, "Шумит кулером как Боинг на взлёте, но тащит проект."),
    el("mug", "Кружка", "Kr", "ring", "#E09F7D", "#FDE8DC", "neutral", 1.5, 0.9, 22, "Хранит вчерашний чай, скрепки и смысл утра."),
    el("paper", "Бумага", "Bm", "hex", "#E8E3D5", "#FAF7F0", "neutral", 0.45, -0.15, 20, "Чистый лист для гениальных схем и самолётиков."),

    # --- V6 Depth 2-3 Easter Eggs ---
    el("tea", "Чай", "Te", "wave", "#76B88D", "#DCFCE7", "time_slow", 1.1, 0.7, 21, "Спасает душу, простуду и любой неловкий разговор."),
    el("ghost", "Привидение", "Gh", "wave", "#DDD7C9", "#F8FAFC", "repel", 0.35, -0.45, 23, "Сбежало из-под простыни и гремит кастрюлей в ночи."),
    el("confetti", "Конфетти", "Kf", "star", "#E87A45", "#FEF08A", "unstable", 0.35, -0.35, 19, "Будешь выметать из ковров и карманов до весны."),
    el("rust", "Ржавчина", "Rj", "hex", "#D66560", "#FFE4E6", "time_slow", 2.4, 1.2, 23, "Рыжий налёт возраста на велосипеде с балкона."),
    el("submarine", "Подлодка", "Pd", "core", "#5289C7", "#DBEAFE", "gravity_well", 3.2, 1.0, 27, "Ушла на глубину от звонков и плохой погоды."),
    el("frying_pan", "Сковорода", "Sk", "ring", "#ABA598", "#EDE8DC", "repel", 2.6, 1.3, 25, "Универсальный прибор: и для блинов, и для обороны."),
    el("shaurma", "Шаурма", "Sh2", "core", "#DBA742", "#FEF9C3", "gravity_well", 1.6, 0.85, 24, "Свиток древней мудрости, согревающий у метро."),
    el("pelmeni", "Пельмени", "Pe", "orb", "#DDD7C9", "#FFFBEB", "orbit", 1.4, 0.8, 22, "Слипаются в кастрюле в единый квантовый монолит."),
    el("banya", "Баня", "By", "orb", "#E87A45", "#FFEDD5", "unstable", 2.2, 0.9, 26, "Место, где веником выбивают всю усталость за год."),
    el("goose", "Боевой гусь", "Bg", "star", "#E2BE5B", "#FEF9C3", "repel", 1.5, 0.3, 24, "Шипит громче чайника и не признаёт чужих границ."),
    el("pigeon", "Голубь", "Gb", "wave", "#BEB8AA", "#F5F3EE", "orbit", 0.7, -0.25, 21, "Смотрит в глаза с видом: «Курлык, где моя булка?»"),
    el("capybara", "Капибара", "Ka", "orb", "#B8845A", "#F3E2CF", "time_slow", 2.1, 0.95, 26, "Дзен-хомяк с пуфика. Дружит даже с крокодилом."),
    el("couch_potato", "Диванный эксперт", "De", "hex", "#8B78C4", "#EDE9FE", "gravity_well", 3.5, 1.4, 28, "Знает, как посадить ракету, не вставая с пледа."),
    el("tinfoil_hat", "Шапочка из фольги", "Fl", "crystal", "#C4BEB0", "#F8FAFC", "repel", 0.6, -0.1, 21, "Надёжный щит от инопланетян, 5G и лишних советов."),
    el("magic_carpet", "Ковёр-самолёт", "Km", "wave", "#C7749B", "#FCE7F3", "orbit", 1.1, -0.35, 25, "Застрял в пробке над базаром, зато без бензина."),
    el("blue_screen", "Синий экран", "Bs", "hex", "#5289C7", "#DBEAFE", "time_slow", 1.8, 0.5, 24, "Заморозил все задачи одним грустным смайликом."),
    el("meme", "Мем", "Mm", "star", "#E2BE5B", "#FEF9C3", "chain_spark", 0.4, -0.3, 20, "Передаётся между людьми быстрее электричества."),
    el("cucumber", "Малосольный огурец", "Og", "crystal", "#54A682", "#D1FAE5", "neutral", 1.2, 0.8, 21, "Хрустит на всю дачу и мирит любые поколения."),
    el("origami", "Оригами", "Or", "crystal", "#7BB4CC", "#E0F2FE", "orbit", 0.4, -0.35, 20, "Журавлик из старого чека, который реально полетел."),
    el("grandma_pie", "Бабушкин пирог", "Bp2", "orb", "#DBA742", "#FEF3C7", "gravity_well", 2.8, 1.1, 28, "Отказ не принимается. Второе блюдо уже на подходе."),
]

ELEMENTS: dict[str, dict[str, Any]] = {}
for item in ELEMENTS_LIST:
    if item["id"] in ELEMENTS:
        raise ValueError(f"Duplicate element id: {item['id']}")
    ELEMENTS[item["id"]] = item


# Normalized Russian synonym lemmas -> canonical normalized element name (zero 'ё', no collisions)
SYNONYMS: dict[str, str] = {
    "водичка": "вода",
    "кофеек": "кофе",
    "пламя": "огонь",
    "жар": "огонь",
    "котик": "кот",
    "котейка": "кот",
    "киса": "кот",
    "ветерок": "воздух",
    "почва": "земля",
    "люди": "человек",
    "ток": "электричество",
    "бабки": "деньги",
    "кэш": "деньги",
    "срок": "дедлайн",
    "таймер": "дедлайн",
    "эспрессо": "крепкий эспрессо",
    "капуч": "капучино",
    "барбекю": "шашлык",
    "тыгыдык": "ночной тыгыдык",
    "громик": "гроза",
    "булыжник": "камень",
    "песчинка": "песок",
    "туча": "облако",
    "светило": "солнце",
    "вселенная": "космос",
    "дыра": "черная дыра",
    "золотко": "золото",
    "бриллиант": "алмаз",
    "сокровище": "клад",
    "лесок": "лес",
    "кибер": "киборг",
    "айтишник": "программист",
    "пилот": "самолет",
    "лед": "айсберг",
    "одеяло": "ткань",
    "плед": "ткань",
    "одежда": "ткань",
    "тряпка": "ткань",
    "штора": "ткань",
    "ноут": "ноутбук",
    "лэптоп": "ноутбук",
    "компьютер": "ноутбук",
    "комп": "ноутбук",
    "чашка": "кружка",
    "бокал": "кружка",
    "стакан": "кружка",
    "кружка джуна": "кружка",
    "лист": "бумага",
    "тетрадь": "бумага",
    "блокнот": "бумага",
    "стикер": "бумага",
    "салфетка": "бумага",
    "железо": "металл",
    "сталь": "металл",
    "ключ": "металл",
    "ложка": "металл",
    "фольга": "металл",
    "призрак": "привидение",
    "шаверма": "шаурма",
    "огурец": "малосольный огурец",
    "чаек": "чай",
    "бсод": "синий экран",
}


# All 30 hand-polished V6 Depth 1 reactions (10 unordered classical starter pairs x 3 conditions)
DEPTH1_RECIPES: list[tuple[str, str, str, str]] = [
    # 1. Вода + Вода
    ("water", "water", "gentle", "puddle"),
    ("water", "water", "impact", "wave"),
    ("water", "water", "centrifuge", "whirlpool"),
    # 2. Огонь + Огонь
    ("fire", "fire", "gentle", "bonfire"),
    ("fire", "fire", "impact", "explosion"),
    ("fire", "fire", "centrifuge", "wildfire"),
    # 3. Земля + Земля
    ("earth", "earth", "gentle", "stone"),
    ("earth", "earth", "impact", "mountain"),
    ("earth", "earth", "centrifuge", "planet"),
    # 4. Воздух + Воздух
    ("air", "air", "gentle", "wind"),
    ("air", "air", "impact", "hurricane"),
    ("air", "air", "centrifuge", "tornado"),
    # 5. Вода + Огонь
    ("water", "fire", "gentle", "steam"),
    ("water", "fire", "impact", "boiling_water"),
    ("water", "fire", "centrifuge", "geyser"),
    # 6. Земля + Вода
    ("earth", "water", "gentle", "mud"),
    ("earth", "water", "impact", "clay"),
    ("earth", "water", "centrifuge", "swamp"),
    # 7. Земля + Огонь
    ("earth", "fire", "gentle", "lava"),
    ("earth", "fire", "impact", "volcano"),
    ("earth", "fire", "centrifuge", "obsidian"),
    # 8. Земля + Воздух
    ("earth", "air", "gentle", "dust"),
    ("earth", "air", "impact", "sandstorm"),
    ("earth", "air", "centrifuge", "island"),
    # 9. Воздух + Огонь
    ("air", "fire", "gentle", "smoke"),
    ("air", "fire", "impact", "plasma"),
    ("air", "fire", "centrifuge", "firestorm"),
    # 10. Воздух + Вода
    ("air", "water", "gentle", "cloud"),
    ("air", "water", "impact", "rain"),
    ("air", "water", "centrifuge", "storm"),
]


# Diverse world, nature, geology, space, food, tech, coffee, cat, and human branch recipes
EXPANSION_RECIPES: list[tuple[str, str, str, str]] = [
    # --- Coffee & Cat with Classical Elements ---
    ("coffee", "coffee", "gentle", "americano"),
    ("coffee", "coffee", "impact", "tachycardia"),
    ("coffee", "coffee", "centrifuge", "cappuccino"),
    ("cat", "cat", "gentle", "purr_pile"),
    ("cat", "cat", "impact", "cat_fight"),
    ("cat", "cat", "centrifuge", "cat_tornado"),
    ("water", "coffee", "gentle", "latte"),
    ("water", "coffee", "impact", "cold_brew"),
    ("water", "coffee", "centrifuge", "iced_raf"),
    ("water", "cat", "gentle", "wet_cat"),
    ("water", "cat", "impact", "bath_day"),
    ("water", "cat", "centrifuge", "cat_shower"),
    ("coffee", "fire", "gentle", "espresso"),
    ("coffee", "fire", "impact", "turka_eruption"),
    ("coffee", "fire", "centrifuge", "burnt_coffee"),
    ("cat", "coffee", "gentle", "cat_cafe"),
    ("cat", "coffee", "impact", "night_zoomies"),
    ("cat", "coffee", "centrifuge", "spilled_coffee"),
    ("cat", "fire", "gentle", "warm_lap"),
    ("cat", "fire", "impact", "singed_whiskers"),
    ("cat", "fire", "centrifuge", "chaos_gremlin"),

    # --- Electricity (Craftable from Starters + Unlock Combos) ---
    ("cloud", "cloud", "impact", "lightning"),
    ("storm", "fire", "gentle", "lightning"),
    ("lightning", "metal", "gentle", "electricity"),
    ("lightning", "water", "impact", "electricity"),
    ("lightning", "wind", "centrifuge", "electricity"),
    ("electricity", "air", "gentle", "static_spark"),
    ("electricity", "air", "impact", "lightning"),
    ("electricity", "air", "centrifuge", "thunderstorm"),
    ("electricity", "earth", "gentle", "metal"),
    ("electricity", "earth", "impact", "magnet"),
    ("electricity", "earth", "centrifuge", "robot"),
    ("electricity", "water", "gentle", "electrolysis"),
    ("electricity", "water", "impact", "electroshock"),
    ("electricity", "water", "centrifuge", "tsunami"),
    ("electricity", "fire", "gentle", "welding"),
    ("electricity", "fire", "impact", "laser"),
    ("electricity", "fire", "centrifuge", "supernova"),

    # --- Nature, Geology, Food & Tech ---
    ("clay", "fire", "gentle", "brick"),
    ("stone", "fire", "gentle", "brick"),
    ("stone", "wind", "gentle", "sand"),
    ("stone", "water", "impact", "sand"),
    ("sand", "fire", "gentle", "glass"),
    ("sand", "lightning", "impact", "glass"),
    ("cloud", "earth", "gentle", "fog"),
    ("steam", "wind", "gentle", "fog"),
    ("rain", "sun", "gentle", "rainbow"),
    ("cloud", "sun", "gentle", "rainbow"),
    ("rain", "fire", "gentle", "rainbow"),
    ("water", "puddle", "gentle", "ocean"),
    ("wave", "wave", "centrifuge", "ocean"),
    ("ocean", "wind", "impact", "iceberg"),
    ("ocean", "fog", "gentle", "iceberg"),
    ("earth", "rain", "gentle", "forest"),
    ("swamp", "sun", "gentle", "forest"),
    ("earth", "sand", "gentle", "cactus"),
    ("sand", "water", "gentle", "cactus"),
    ("stone", "volcano", "impact", "diamond"),
    ("stone", "explosion", "impact", "diamond"),
    ("stone", "lava", "centrifuge", "gold"),
    ("earth", "sun", "centrifuge", "gold"),
    ("swamp", "earth", "centrifuge", "oil"),
    ("mud", "fire", "centrifuge", "oil"),
    ("air", "metal", "gentle", "airplane"),
    ("wind", "metal", "impact", "airplane"),
    ("metal", "lightning", "centrifuge", "robot"),
    ("robot", "cat", "centrifuge", "robot_vacuum"),
    ("cat", "laser", "gentle", "night_zoomies"),
    ("cat", "static_spark", "gentle", "singed_whiskers"),

    # --- Food & Everyday (No Bonfire+Water Borscht!) ---
    ("bonfire", "water", "gentle", "steam"),
    ("bonfire", "water", "impact", "smoke"),
    ("bonfire", "water", "centrifuge", "ash"),
    ("bonfire", "earth", "gentle", "barbecue"),
    ("bonfire", "metal", "gentle", "barbecue"),
    ("chef", "water", "gentle", "borscht"),
    ("boiling_water", "farmer", "gentle", "borscht"),
    ("fire", "clay", "centrifuge", "pizza"),
    ("chef", "fire", "gentle", "pizza"),
    ("pizza", "human", "gentle", "chef"),

    # --- Myth & Space ---
    ("fire", "mountain", "impact", "dragon"),
    ("lava", "wind", "centrifuge", "dragon"),
    ("fire", "smoke", "centrifuge", "phoenix"),
    ("bonfire", "lightning", "impact", "phoenix"),
    ("planet", "air", "centrifuge", "space"),
    ("star", "wind", "centrifuge", "space"),
    ("plasma", "whirlpool", "centrifuge", "star"),
    ("fire", "space", "gentle", "star"),
    ("star", "fire", "gentle", "sun"),
    ("plasma", "fire", "gentle", "sun"),
    ("planet", "stone", "centrifuge", "moon"),
    ("earth", "space", "gentle", "moon"),
    ("iceberg", "space", "centrifuge", "comet"),
    ("steam", "space", "impact", "comet"),
    ("stone", "space", "impact", "meteorite"),
    ("mountain", "space", "impact", "meteorite"),
    ("star", "explosion", "impact", "black_hole"),
    ("star", "star", "impact", "supernova"),
    ("star", "whirlpool", "centrifuge", "black_hole"),
    ("cat", "space", "gentle", "cosmic_cat"),
    ("cat", "moon", "centrifuge", "cosmic_cat"),

    # --- Crafting Path TO Human (Depth 2 from Classical Starters + Electricity) ---
    ("clay", "plasma", "gentle", "human"),
    ("clay", "plasma", "impact", "human"),
    ("mud", "storm", "impact", "human"),
    ("swamp", "plasma", "centrifuge", "human"),
    ("clay", "electricity", "impact", "human"),
    ("mud", "lightning", "impact", "human"),
    ("swamp", "electricity", "gentle", "human"),
    ("earth", "coffee", "centrifuge", "human"),

    # --- Human + Air = Воздухан (ALL 3 conditions!) ---
    ("human", "air", "gentle", "vozdukhan"),
    ("human", "air", "impact", "vozdukhan"),
    ("human", "air", "centrifuge", "vozdukhan"),

    # --- Human Branch (20+ diverse combos) ---
    ("human", "water", "gentle", "swimmer"),
    ("human", "water", "impact", "pirate"),
    ("human", "water", "centrifuge", "mermaid"),
    ("human", "fire", "gentle", "chef"),
    ("human", "fire", "impact", "firefighter"),
    ("human", "fire", "centrifuge", "prometheus"),
    ("human", "earth", "gentle", "farmer"),
    ("human", "earth", "impact", "miner"),
    ("human", "earth", "centrifuge", "dacha_owner"),
    ("human", "coffee", "gentle", "barista"),
    ("human", "coffee", "impact", "programmer"),
    ("human", "coffee", "centrifuge", "all_nighter"),
    ("human", "cat", "gentle", "cat_lover"),
    ("human", "cat", "impact", "vet"),
    ("human", "cat", "centrifuge", "purr_pile"),
    ("human", "electricity", "gentle", "scientist"),
    ("human", "electricity", "impact", "cyborg"),
    ("human", "electricity", "centrifuge", "programmer"),
    ("human", "money", "gentle", "millionaire"),
    ("human", "money", "impact", "startup_founder"),
    ("human", "money", "centrifuge", "overtime"),
    ("human", "deadline", "gentle", "student"),
    ("human", "deadline", "impact", "burnout"),
    ("human", "deadline", "centrifuge", "procrastination"),
    ("human", "human", "gentle", "friendship"),
    ("human", "human", "impact", "crowd"),
    ("human", "human", "centrifuge", "party"),
    ("human", "space", "gentle", "astronaut"),
    ("human", "space", "impact", "astronaut"),
    ("human", "metal", "gentle", "knight"),
    ("human", "metal", "impact", "cyborg"),
    ("human", "dragon", "impact", "hero"),
    ("human", "dragon", "gentle", "knight"),
    ("human", "ocean", "gentle", "pirate"),
    ("human", "ocean", "centrifuge", "mermaid"),
    ("human", "forest", "gentle", "farmer"),
    ("human", "mountain", "impact", "hero"),

    # --- Money & Deadline Combos ---
    ("money", "money", "gentle", "treasure"),
    ("money", "money", "impact", "inflation"),
    ("money", "money", "centrifuge", "millionaire"),
    ("money", "earth", "gentle", "gold"),
    ("money", "earth", "impact", "treasure"),
    ("money", "earth", "centrifuge", "oil"),
    ("money", "fire", "impact", "inflation"),
    ("money", "coffee", "gentle", "iced_raf"),
    ("money", "deadline", "gentle", "overtime"),
    ("money", "deadline", "impact", "salary"),
    ("money", "deadline", "centrifuge", "startup_founder"),
    ("money", "pirate", "gentle", "treasure"),
    ("deadline", "deadline", "gentle", "procrastination"),
    ("deadline", "deadline", "impact", "crunch"),
    ("deadline", "deadline", "centrifuge", "black_hole"),
    ("deadline", "coffee", "gentle", "all_nighter"),
    ("deadline", "coffee", "impact", "burnout"),
    ("deadline", "fire", "impact", "burnout"),
    ("deadline", "cat", "gentle", "procrastination"),
    ("deadline", "air", "gentle", "vozdukhan"),
    ("deadline", "water", "gentle", "cold_brew"),
    ("deadline", "electricity", "impact", "crunch"),
    ("deadline", "earth", "gentle", "stone"),
    ("deadline", "space", "centrifuge", "black_hole"),

    # --- Extra Fun Cross-Links ---
    ("dragon", "gold", "gentle", "treasure"),
    ("pirate", "island", "gentle", "treasure"),
    ("barista", "espresso", "centrifuge", "cappuccino"),
    ("scientist", "plasma", "gentle", "laser"),
    ("scientist", "metal", "centrifuge", "robot"),
    ("chef", "bonfire", "gentle", "barbecue"),
    ("farmer", "rain", "gentle", "forest"),
    ("miner", "mountain", "impact", "diamond"),
    ("miner", "stone", "gentle", "gold"),
    ("astronaut", "moon", "gentle", "space"),
    ("student", "coffee", "impact", "tachycardia"),
    ("student", "night_zoomies", "gentle", "all_nighter"),
    ("programmer", "coffee", "gentle", "espresso"),
    ("programmer", "deadline", "impact", "crunch"),
    ("startup_founder", "money", "impact", "inflation"),
    ("firefighter", "wildfire", "impact", "steam"),
    ("cat_lover", "cat_cafe", "gentle", "purr_pile"),
    ("party", "pizza", "gentle", "friendship"),
    ("thunderstorm", "ocean", "centrifuge", "tsunami"),
    ("volcano", "ocean", "gentle", "island"),
    ("volcano", "water", "impact", "obsidian"),
    ("volcano", "iceberg", "gentle", "steam"),
    ("sun", "iceberg", "gentle", "puddle"),
    ("wind", "cloud", "gentle", "rain"),
    ("wind", "sand", "impact", "sandstorm"),
    ("lightning", "forest", "impact", "wildfire"),
    ("lightning", "sand", "gentle", "glass"),
    ("magnet", "electricity", "centrifuge", "plasma"),
    ("robot", "human", "gentle", "cyborg"),
    ("robot", "space", "gentle", "astronaut"),
    ("phoenix", "human", "gentle", "hero"),
    ("airplane", "storm", "impact", "thunderstorm"),
    ("oil", "fire", "impact", "explosion"),
    ("brick", "brick", "gentle", "mountain"),

    # --- V6 Cheat-Scanner Core Items: Reachability + Starters & Unlocks ---
    # 1. Металл (metal)
    ("stone", "plasma", "gentle", "metal"),
    ("metal", "water", "gentle", "rust"),
    ("metal", "water", "centrifuge", "submarine"),
    ("metal", "fire", "gentle", "frying_pan"),
    ("metal", "fire", "impact", "welding"),
    ("metal", "earth", "gentle", "treasure"),
    ("metal", "electricity", "gentle", "magnet"),
    ("metal", "electricity", "impact", "laptop"),
    ("metal", "cat", "centrifuge", "robot_vacuum"),
    ("metal", "coffee", "gentle", "espresso"),
    ("metal", "human", "centrifuge", "tinfoil_hat"),

    # 2. Кружка (mug)
    ("clay", "human", "gentle", "mug"),
    ("clay", "water", "centrifuge", "mug"),
    ("mug", "water", "gentle", "tea"),
    ("mug", "fire", "gentle", "boiling_water"),
    ("mug", "earth", "gentle", "cactus"),
    ("mug", "air", "gentle", "dust"),
    ("mug", "coffee", "gentle", "americano"),
    ("mug", "coffee", "centrifuge", "cappuccino"),
    ("mug", "cat", "gentle", "spilled_coffee"),
    ("mug", "human", "gentle", "procrastination"),
    ("mug", "electricity", "impact", "electroshock"),

    # 3. Ноутбук (laptop)
    ("programmer", "metal", "gentle", "laptop"),
    ("laptop", "water", "impact", "brick"),
    ("laptop", "fire", "gentle", "burnout"),
    ("laptop", "earth", "gentle", "stone"),
    ("laptop", "air", "gentle", "airplane"),
    ("laptop", "human", "gentle", "programmer"),
    ("laptop", "electricity", "centrifuge", "robot"),
    ("laptop", "cat", "gentle", "warm_lap"),
    ("laptop", "cat", "impact", "blue_screen"),
    ("laptop", "cat", "centrifuge", "meme"),
    ("laptop", "coffee", "gentle", "all_nighter"),

    # 4. Бумага (paper)
    ("swamp", "human", "gentle", "paper"),
    ("forest", "water", "centrifuge", "paper"),
    ("paper", "water", "gentle", "mud"),
    ("paper", "fire", "gentle", "ash"),
    ("paper", "earth", "gentle", "forest"),
    ("paper", "air", "gentle", "airplane"),
    ("paper", "wind", "gentle", "origami"),
    ("paper", "human", "gentle", "student"),
    ("paper", "electricity", "gentle", "laptop"),
    ("paper", "cat", "impact", "confetti"),
    ("paper", "money", "gentle", "inflation"),
    ("paper", "barbecue", "gentle", "shaurma"),

    # 5. Ткань (fabric)
    ("cloud", "human", "gentle", "fabric"),
    ("wind", "cat", "centrifuge", "fabric"),
    ("fabric", "water", "gentle", "puddle"),
    ("fabric", "fire", "gentle", "smoke"),
    ("fabric", "earth", "gentle", "dacha_owner"),
    ("fabric", "air", "gentle", "ghost"),
    ("fabric", "air", "impact", "magic_carpet"),
    ("fabric", "human", "gentle", "hero"),
    ("fabric", "human", "impact", "couch_potato"),
    ("fabric", "electricity", "gentle", "static_spark"),
    ("fabric", "cat", "gentle", "purr_pile"),

    # --- V6 Depth 2-3 Easter Eggs ---
    ("chef", "bonfire", "impact", "shaurma"),
    ("boiling_water", "chef", "gentle", "pelmeni"),
    ("steam", "human", "gentle", "banya"),
    ("human", "swamp", "impact", "goose"),
    ("crowd", "air", "gentle", "pigeon"),
    ("swamp", "friendship", "gentle", "capybara"),
    ("dacha_owner", "water", "gentle", "cucumber"),
    ("dacha_owner", "bonfire", "gentle", "grandma_pie"),
]


WILDCARDS: list[dict[str, Any]] = [
    {
        "id": "wc_black_hole_impact",
        "match_a": {"id": "black_hole"},
        "match_b": {"any": True},
        "condition": "impact",
        "result_id": "supernova",
    },
    {
        "id": "wc_black_hole_centrifuge",
        "match_a": {"id": "black_hole"},
        "match_b": {"any": True},
        "condition": "centrifuge",
        "result_id": "comet",
    },
    {
        "id": "wc_volcano_water_gentle",
        "match_a": {"id": "volcano"},
        "match_b": {"id": "water"},
        "condition": "gentle",
        "result_id": "obsidian",
    },
    {
        "id": "wc_time_slow_unstable_gentle",
        "match_a": {"behavior": "time_slow"},
        "match_b": {"behavior": "unstable"},
        "condition": "gentle",
        "result_id": "fog",
    },
    {
        "id": "wc_gravity_centrifuge",
        "match_a": {"behavior": "gravity_well"},
        "match_b": {"any": True},
        "condition": "centrifuge",
        "result_id": "whirlpool",
    },
    {
        "id": "wc_gravity_orbit_gentle",
        "match_a": {"behavior": "gravity_well"},
        "match_b": {"behavior": "orbit"},
        "condition": "gentle",
        "result_id": "planet",
    },
    {
        "id": "wc_chain_spark_wave_impact",
        "match_a": {"behavior": "chain_spark"},
        "match_b": {"shape": "wave"},
        "condition": "impact",
        "result_id": "thunderstorm",
    },
    {
        "id": "wc_chain_spark_crystal_gentle",
        "match_a": {"behavior": "chain_spark"},
        "match_b": {"shape": "crystal"},
        "condition": "gentle",
        "result_id": "laser",
    },
    {
        "id": "wc_repel_orbit_centrifuge",
        "match_a": {"behavior": "repel"},
        "match_b": {"behavior": "orbit"},
        "condition": "centrifuge",
        "result_id": "hurricane",
    },
    {
        "id": "wc_unstable_unstable_impact",
        "match_a": {"behavior": "unstable"},
        "match_b": {"behavior": "unstable"},
        "condition": "impact",
        "result_id": "explosion",
    },
    {
        "id": "wc_time_slow_ring_centrifuge",
        "match_a": {"behavior": "time_slow"},
        "match_b": {"shape": "ring"},
        "condition": "centrifuge",
        "result_id": "iceberg",
    },
    {
        "id": "wc_cat_star_impact",
        "match_a": {"id": "cat"},
        "match_b": {"shape": "star"},
        "condition": "impact",
        "result_id": "night_zoomies",
    },
    {
        "id": "wc_cat_ring_centrifuge",
        "match_a": {"id": "cat"},
        "match_b": {"shape": "ring"},
        "condition": "centrifuge",
        "result_id": "cosmic_cat",
    },
    {
        "id": "wc_human_star_impact",
        "match_a": {"id": "human"},
        "match_b": {"shape": "star"},
        "condition": "impact",
        "result_id": "hero",
    },
]


QUESTS: list[dict[str, str]] = [
    {
        "id": "q1",
        "title": "Орбитальный вальс",
        "hint": "Удержи орбитальный шар рядом с притяжением",
        "type": "state_orbit",
    },
    {
        "id": "q2",
        "title": "Холодный рассудок",
        "hint": "Заведи нестабильный шар в купол замедления",
        "type": "state_time_slow_unstable",
    },
    {
        "id": "q3",
        "title": "Цепная искра",
        "hint": "Заряди шар от искры и столкни с соседом",
        "type": "state_chain_impact",
    },
    {
        "id": "q4",
        "title": "Повелитель Вихря",
        "hint": "Включи Вихрь и слей пару в центре колбы",
        "type": "condition_centrifuge",
    },
]


SUPER_ARTIFACTS: list[dict[str, str]] = [
    {
        "id": "artifact_gravity_heart",
        "name": "Сердце Гравитации",
        "code": "Sg",
        "title": "Повелитель Орбит",
        "dominant_behavior": "gravity_well",
        "color_primary": "#8B78C4",
        "color_secondary": "#EDE9FE",
        "flavor": "Притянуло всё: планеты, носки и лишние дела.",
    },
    {
        "id": "artifact_cosmic_top",
        "name": "Космический Волчок",
        "code": "Kv",
        "title": "Хранитель Спутников",
        "dominant_behavior": "orbit",
        "color_primary": "#68B5AE",
        "color_secondary": "#CCFBF1",
        "flavor": "Кружится вечно и не требует подзарядки.",
    },
    {
        "id": "artifact_volcano_core",
        "name": "Сердце Вулкана",
        "code": "Sv",
        "title": "Мастер Катаклизмов",
        "dominant_behavior": "unstable",
        "color_primary": "#E85A2A",
        "color_secondary": "#FEF08A",
        "flavor": "Тикает громко, греет мощно, скучать не даёт.",
    },
    {
        "id": "artifact_spark_jar",
        "name": "Молния в Банке",
        "code": "Mb",
        "title": "Повелитель Разряда",
        "dominant_behavior": "chain_spark",
        "color_primary": "#C7749B",
        "color_secondary": "#FCE7F3",
        "flavor": "Заряжает телефоны, идеи и грозовые тучи.",
    },
    {
        "id": "artifact_pocket_calm",
        "name": "Карманный Штиль",
        "code": "Ks2",
        "title": "Владыка Паузы",
        "dominant_behavior": "time_slow",
        "color_primary": "#6E80C4",
        "color_secondary": "#E0E7FF",
        "flavor": "Останавливает суету, дождь и бегущее время.",
    },
    {
        "id": "artifact_antigrav_shield",
        "name": "Антиграв-Щит",
        "code": "As2",
        "title": "Мастер Дистанции",
        "dominant_behavior": "repel",
        "color_primary": "#D66560",
        "color_secondary": "#FFE4E6",
        "flavor": "Отодвигает проблемы и скучных собеседников.",
    },
    {
        "id": "artifact_philosopher_kettle",
        "name": "Философский Чайник",
        "code": "Fc",
        "title": "Великий Алхимик",
        "dominant_behavior": "neutral",
        "color_primary": "#DBA742",
        "color_secondary": "#FEF3C7",
        "flavor": "Варит из четырёх стихий шедевры и вкусный чай.",
    },
]


def build_seed_data() -> dict[str, Any]:
    """Assemble the full seed graph dictionary."""
    recipes: dict[str, str] = {}
    for a_id, b_id, cond, res_id in [*DEPTH1_RECIPES, *EXPANSION_RECIPES]:
        if a_id not in ELEMENTS:
            raise ValueError(f"Unknown recipe operand a_id={a_id!r}")
        if b_id not in ELEMENTS:
            raise ValueError(f"Unknown recipe operand b_id={b_id!r}")
        if res_id not in ELEMENTS:
            raise ValueError(f"Unknown recipe result res_id={res_id!r}")
        key = canonical_key(ELEMENTS[a_id]["name"], ELEMENTS[b_id]["name"], cond, SYNONYMS)
        if key in recipes:
            raise ValueError(f"Duplicate canonical recipe key detected: {key!r} ({a_id}+{b_id}:{cond})")
        recipes[key] = res_id

    return {
        "version": 1,
        "starters": list(STARTER_IDS),
        "unlock_elements": list(UNLOCK_IDS),
        "elements": dict(ELEMENTS),
        "synonyms": dict(SYNONYMS),
        "recipes": recipes,
        "wildcards": list(WILDCARDS),
        "quests": list(QUESTS),
        "super_artifacts": list(SUPER_ARTIFACTS),
    }


def validate_seed_graph(data: dict[str, Any], schema: dict[str, Any]) -> dict[str, Any]:
    """Run all strict schema, normalization, reachability, and content assertions."""
    assert data.get("version") == 1, "version must be 1"
    assert data.get("starters") == STARTER_IDS, f"starters must be {STARTER_IDS}"
    assert data.get("unlock_elements") == UNLOCK_IDS, f"unlock_elements must be {UNLOCK_IDS}"

    elements: dict[str, dict[str, Any]] = data["elements"]
    synonyms: dict[str, str] = data["synonyms"]
    recipes: dict[str, str] = data["recipes"]
    wildcards: list[dict[str, Any]] = data["wildcards"]
    quests: list[dict[str, str]] = data["quests"]
    super_artifacts: list[dict[str, str]] = data["super_artifacts"]

    # 1. Schema validation + name/code/color/anti-junk checks
    validator = jsonschema.Draft202012Validator(schema)
    seen_names: set[str] = set()
    seen_norm_names: set[str] = set()
    seen_codes: set[str] = set()
    name_to_id: dict[str, str] = {}
    shape_counts: Counter[str] = Counter()
    behavior_counts: Counter[str] = Counter()

    for elem_id, elem in elements.items():
        assert elem_id == elem.get("id"), f"Key mismatch: {elem_id!r} != {elem.get('id')!r}"
        errors = list(validator.iter_errors(elem))
        assert not errors, f"Schema validation failed for {elem_id}: {[e.message for e in errors]}"

        name = elem["name"]
        norm_name = normalize_lemma(name)
        assert not name.startswith("Двойной "), f"Forbidden prefix in {elem_id}: {name!r}"
        assert re.search(r"[А-ЯЁа-яё]", name), f"Element name must be Russian: {name!r}"
        assert name not in seen_names, f"Duplicate Russian name: {name!r}"
        assert norm_name not in seen_norm_names, f"Duplicate normalized Russian name: {norm_name!r}"
        assert elem["code"] not in seen_codes, f"Duplicate code: {elem['code']!r}"
        seen_names.add(name)
        seen_norm_names.add(norm_name)
        seen_codes.add(elem["code"])
        name_to_id[norm_name] = elem_id

        light_primary = hsl_lightness(elem["color_primary"])
        light_secondary = hsl_lightness(elem["color_secondary"])
        assert light_primary >= 0.45, (
            f"color_primary lightness too low ({light_primary:.3f} < 0.45) for {elem_id}: {elem['color_primary']}"
        )
        assert light_secondary >= 0.65, (
            f"color_secondary lightness too low ({light_secondary:.3f} < 0.65) for {elem_id}: {elem['color_secondary']}"
        )

        shape_counts[elem["shape"]] += 1
        behavior_counts[elem["behavior"]] += 1

    for starter_id in STARTER_IDS:
        assert starter_id in elements, f"Missing starter {starter_id!r}"
    for unlock_id in UNLOCK_IDS:
        assert unlock_id in elements, f"Missing unlock element {unlock_id!r}"
        assert unlock_id not in STARTER_IDS, f"Unlock element {unlock_id!r} must not be in starters"

    for shape in SHAPES:
        assert shape_counts[shape] >= 8, f"Shape {shape!r} underrepresented: {shape_counts[shape]}"
    for behavior in BEHAVIORS:
        assert behavior_counts[behavior] >= 8, f"Behavior {behavior!r} underrepresented: {behavior_counts[behavior]}"

    # 2. Synonyms validation
    assert len(synonyms) >= 25, f"Need >= 25 synonyms, got {len(synonyms)}"
    for syn_key, syn_val in synonyms.items():
        assert syn_key == normalize_lemma(syn_key), f"Synonym key not normalized: {syn_key!r}"
        assert syn_val == normalize_lemma(syn_val), f"Synonym value not normalized: {syn_val!r}"
        assert syn_key not in seen_norm_names, f"Synonym key collides with element name: {syn_key!r}"
        assert syn_val in name_to_id, f"Synonym target {syn_val!r} does not match any element name"

    # 3. Recipe count & key normalization validation
    assert 250 <= len(recipes) <= 300, f"Recipe count must be 250..300, got {len(recipes)}"
    key_pattern = re.compile(r"^([^+:]+)\+([^+:]+):(gentle|impact|centrifuge)$")
    adjacency: dict[str, list[tuple[str, str]]] = {}

    for key, res_id in recipes.items():
        match = key_pattern.fullmatch(key)
        assert match, f"Malformed recipe key: {key!r}"
        part_a, part_b, cond = match.groups()
        assert "ё" not in part_a and "ё" not in part_b, f"Unnormalized 'ё' in key: {key!r}"
        assert part_a in name_to_id, f"Unknown left element {part_a!r} in recipe {key!r}"
        assert part_b in name_to_id, f"Unknown right element {part_b!r} in recipe {key!r}"
        recomputed = canonical_key(part_a, part_b, cond, synonyms)
        assert recomputed == key, f"Non-canonical key {key!r}; expected {recomputed!r}"
        assert res_id in elements, f"Recipe {key!r} points to missing element {res_id!r}"

        id_a = name_to_id[part_a]
        id_b = name_to_id[part_b]
        adjacency.setdefault(id_a, []).append((id_b, res_id))
        if id_b != id_a:
            adjacency.setdefault(id_b, []).append((id_a, res_id))

    # 4. All 30 depth-1 starter combinations present with distinct pure-alchemy results,
    # onboarding reactions aligned (earth+water:gentle -> mud, air+fire:impact -> plasma,
    # fire+fire:centrifuge -> wildfire), and Human + Air -> Vozdukhan
    depth1_results: list[str] = []
    for i, id_a in enumerate(STARTER_IDS):
        for id_b in STARTER_IDS[i:]:
            for cond in CONDITIONS:
                k = canonical_key(elements[id_a]["name"], elements[id_b]["name"], cond, synonyms)
                assert k in recipes, f"Missing starter depth-1 recipe: {k!r}"
                depth1_results.append(recipes[k])

    assert len(depth1_results) == 30 and len(set(depth1_results)) == 30, (
        "All 30 starter depth-1 recipes must produce distinct elements"
    )
    assert recipes.get(canonical_key("Земля", "Вода", "gentle", synonyms)) == "mud", (
        "earth + water : gentle must produce mud"
    )
    assert recipes.get(canonical_key("Воздух", "Огонь", "impact", synonyms)) == "plasma", (
        "air + fire : impact must produce plasma"
    )
    assert recipes.get(canonical_key("Огонь", "Огонь", "centrifuge", synonyms)) == "wildfire", (
        "fire + fire : centrifuge must produce wildfire"
    )

    for cond in CONDITIONS:
        vk = canonical_key("Человек", "Воздух", cond, synonyms)
        assert recipes.get(vk) == "vozdukhan", f"Человек + Воздух ({cond}) must produce vozdukhan"
        bw = canonical_key("Костёр", "Вода", cond, synonyms)
        assert recipes.get(bw) != "borscht", f"Костёр + Вода ({cond}) must NOT produce borscht"

    # 4b. Core Cheat-Scanner items exist and have recipes
    for scan_id in ("fabric", "laptop", "mug", "paper", "metal"):
        assert scan_id in elements, f"Missing core Cheat-Scanner element: {scan_id!r}"
        scan_name_norm = normalize_lemma(elements[scan_id]["name"])
        scan_recipe_count = sum(
            1 for rk in recipes if scan_name_norm in rk.split(":", 1)[0].split("+")
        )
        assert scan_recipe_count >= 4, (
            f"Cheat-Scanner element {scan_id!r} needs >= 4 recipes, got {scan_recipe_count}"
        )

    # 5. BFS reachability from starters + collapse-unlock roots (100% of elements reachable via recipes)
    roots = [*STARTER_IDS, *UNLOCK_IDS]
    depth: dict[str, int] = {s: 0 for s in roots}
    queue: deque[str] = deque(roots)
    while queue:
        current = queue.popleft()
        for partner_id, res_id in adjacency.get(current, []):
            if partner_id in depth and res_id not in depth:
                new_depth = max(depth[current], depth[partner_id]) + 1
                depth[res_id] = new_depth
                queue.append(res_id)

    unreachable = sorted(set(elements.keys()) - set(depth.keys()))
    assert not unreachable, f"Unreachable orphan elements from starters/unlocks: {unreachable}"

    # 6. All 6 active behaviors reachable in <= 1 step from starters
    starter_depth: dict[str, int] = {s: 0 for s in STARTER_IDS}
    s_queue: deque[str] = deque(STARTER_IDS)
    while s_queue:
        current = s_queue.popleft()
        for partner_id, res_id in adjacency.get(current, []):
            if partner_id in starter_depth and res_id not in starter_depth:
                starter_depth[res_id] = max(starter_depth[current], starter_depth[partner_id]) + 1
                s_queue.append(res_id)

    for behavior in ACTIVE_BEHAVIORS:
        min_steps = min(
            (d for eid, d in starter_depth.items() if elements[eid]["behavior"] == behavior),
            default=999,
        )
        assert min_steps <= 1, f"Active behavior {behavior!r} requires {min_steps} steps (> 1 from starters)"

    # 7. Wildcards validation
    assert 12 <= len(wildcards) <= 16, f"Wildcards count must be 12..16, got {len(wildcards)}"
    wc_ids: set[str] = set()
    for wc in wildcards:
        assert wc["id"] not in wc_ids, f"Duplicate wildcard id: {wc['id']!r}"
        wc_ids.add(wc["id"])
        assert wc["result_id"] in elements, f"Wildcard {wc['id']} references unknown result {wc['result_id']!r}"
        if "condition" in wc:
            assert wc["condition"] in CONDITIONS, f"Invalid wildcard condition: {wc['condition']!r}"
        for side in ("match_a", "match_b"):
            matcher = wc[side]
            assert any(k in matcher for k in ("id", "behavior", "shape", "any")), f"Empty matcher in {wc['id']}"
            if "id" in matcher:
                assert matcher["id"] in elements, f"Wildcard {wc['id']} unknown matcher id {matcher['id']!r}"
            if "behavior" in matcher:
                assert matcher["behavior"] in BEHAVIORS, f"Wildcard {wc['id']} invalid behavior"
            if "shape" in matcher:
                assert matcher["shape"] in SHAPES, f"Wildcard {wc['id']} invalid shape"

    # 8. Quests & Super-Artifacts validation
    assert [q["id"] for q in quests] == ["q1", "q2", "q3", "q4"], "Quests must be q1..q4"
    assert 6 <= len(super_artifacts) <= 7, f"Super-artifacts count must be 6..7, got {len(super_artifacts)}"
    covered_behaviors: set[str] = set()
    for art in super_artifacts:
        assert art["dominant_behavior"] in BEHAVIORS
        covered_behaviors.add(art["dominant_behavior"])
        assert len(art["flavor"]) <= 64
        assert hsl_lightness(art["color_primary"]) >= 0.45
        assert hsl_lightness(art["color_secondary"]) >= 0.65
    assert covered_behaviors == set(BEHAVIORS), f"Super-artifacts missing behaviors: {set(BEHAVIORS) - covered_behaviors}"

    return {
        "elements": len(elements),
        "recipes": len(recipes),
        "wildcards": len(wildcards),
        "synonyms": len(synonyms),
        "quests": len(quests),
        "super_artifacts": len(super_artifacts),
        "max_bfs_depth": max(depth.values()),
        "shapes": dict(sorted(shape_counts.items())),
        "behaviors": dict(sorted(behavior_counts.items())),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Build and validate Pocket Collider seed_graph.json")
    parser.add_argument(
        "--check",
        action="store_true",
        help="Validate existing app/data/seed_graph.json and verify it matches generator output without writing",
    )
    args = parser.parse_args()

    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    generated = build_seed_data()
    stats = validate_seed_graph(generated, schema)

    rendered = json.dumps(generated, indent=2, ensure_ascii=False) + "\n"

    if args.check:
        if not OUTPUT_PATH.exists():
            print(f"ERROR: {OUTPUT_PATH} does not exist", file=sys.stderr)
            return 1
        existing_text = OUTPUT_PATH.read_text(encoding="utf-8")
        existing_data = json.loads(existing_text)
        validate_seed_graph(existing_data, schema)
        if existing_text != rendered:
            print(f"ERROR: {OUTPUT_PATH} differs from build_seed_graph.py output", file=sys.stderr)
            return 1
        print(f"[CHECK OK] {OUTPUT_PATH.relative_to(REPO_ROOT)} matches generator and passed all validations.")
    else:
        OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT_PATH.write_text(rendered, encoding="utf-8")
        print(f"[GENERATED] {OUTPUT_PATH.relative_to(REPO_ROOT)}")

    print(
        f"Stats: elements={stats['elements']}, recipes={stats['recipes']}, "
        f"wildcards={stats['wildcards']}, synonyms={stats['synonyms']}, "
        f"quests={stats['quests']}, super_artifacts={stats['super_artifacts']}, "
        f"max_depth={stats['max_bfs_depth']}"
    )
    print(f"Shapes: {stats['shapes']}")
    print(f"Behaviors: {stats['behaviors']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
