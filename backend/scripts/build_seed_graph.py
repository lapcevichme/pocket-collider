"""Curated offline seed graph generator and strict validator for Pocket Collider V3.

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

STARTER_IDS = ["coffee", "fire", "cat", "deadline"]
UNLOCK_IDS = ["air", "water", "earth", "electricity", "money", "space"]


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


# Braun / Teenage Engineering matte enamel pigment harmonization (L >= 0.45, zero acid neon/Tailwind slop).
TE_COLOR_MAP: dict[str, str] = {
    "#60A5FA": "#5289C7",  # Enamel cobalt blue
    "#64748B": "#C4BEB0",  # Warm anodized stone-titanium
    "#718299": "#ABA598",  # Matte graphite pewter
    "#94A3B8": "#BEB8AA",  # Warm brushed aluminum
    "#CBD5E1": "#DDD7C9",  # Pale matte putty
    "#E2E8F0": "#EDE8DC",  # Silkscreen ivory
    "#F97316": "#E85A2A",  # Braun/TE vermilion orange
    "#FB923C": "#E87A45",  # Warm signal terracotta
    "#0EA5E9": "#54A682",  # Matte sage-emerald enamel
    "#38BDF8": "#599EC0",  # Cerulean lab enamel
    "#7DD3FC": "#7BB4CC",  # Muted dusty sky
    "#67E8F9": "#68B5AE",  # Patina sea-glass
    "#34D399": "#54A682",  # Matte sage-emerald
    "#FACC15": "#D9A036",  # Braun ochre enamel
    "#FBBF24": "#DBA742",  # Warm brass yellow
    "#F59E0B": "#D49232",  # Deep mustard ochre
    "#FDE047": "#E2BE5B",  # Soft lamp ochre
    "#FEF08A": "#EAD489",  # Warm parchment cream
    "#C084FC": "#8B78C4",  # Muted enamel plum-indigo
    "#A78BFA": "#8270BD",  # Matte slate-indigo
    "#818CF8": "#6E80C4",  # Industrial ultramarine
    "#E879F9": "#C7749B",  # Dusty rose-enamel
    "#FB7185": "#D66560",  # Matte terracotta red
    "#F87171": "#CF5D57",  # Muted signal crimson
    "#93C5FD": "#7CA6D1",  # Dusty steel blue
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
    # --- 4 Starters (Exact V3 Contract) ---
    el("coffee", "Кофе", "Cf", "wave", "#B8845A", "#F3E2CF", "neutral", 1.1, 0.75, 22, "Жидкое топливо для тех, кто не спал с вторника."),
    el("fire", "Огонь", "Ig", "star", "#E85A2A", "#FED7AA", "neutral", 0.5, -0.25, 21, "Решает любую задачу, если не жалко кухню."),
    el("cat", "Кот", "Ct", "orb", "#D9A036", "#FEF3C7", "neutral", 0.85, 0.35, 22, "Пушистый агент хаоса. В 3 ночи особенно активен."),
    el("deadline", "Дедлайн", "Dl", "hex", "#CF5D57", "#FEE2E2", "neutral", 2.2, 1.2, 23, "Тяжёлый, неизбежный и всегда наступает вчера."),

    # --- Depth 1 (30 distinct results from all 10 starter pairs x 3 conditions) ---
    # 1. Кофе + Кофе
    el("americano", "Американо", "Am", "wave", "#B8845A", "#F3E2CF", "neutral", 1.0, 0.7, 21, "Водичка со вкусом былых карьерных амбиций."),
    el("tachycardia", "Тахикардия", "Tc", "star", "#D66560", "#FFE4E6", "chain_spark", 0.9, -0.1, 22, "Сердце стучит азбукой Морзе: давай ещё чашку!"),
    el("cappuccino", "Капучино", "Cp", "orb", "#DBA742", "#FEF9C3", "orbit", 1.0, 0.2, 22, "Пенка кружится, пока ты фоткаешь её в сторис."),
    # 2. Огонь + Огонь
    el("barbecue", "Шашлык", "Sh", "hex", "#E87A45", "#FFEDD5", "neutral", 1.7, 0.95, 24, "Дым в глаза, зато майские официально удались."),
    el("burnout", "Выгорание", "Bo", "core", "#CF5D57", "#FEE2E2", "unstable", 1.4, 0.1, 24, "Горит ярко, но ровно до первого созвона в зуме."),
    el("heatwave", "Жара в офисе", "Hw", "ring", "#E85A2A", "#FED7AA", "repel", 0.7, -0.35, 25, "Кондиционер сломан, все отсели друг от друга."),
    # 3. Кот + Кот
    el("purr_pile", "Клубок котов", "Kp", "orb", "#D9A036", "#FEF3C7", "gravity_well", 2.4, 0.6, 27, "Урчащая масса затягивает на диван всех в доме."),
    el("cat_fight", "Шерсть столбом", "Ss", "star", "#E2BE5B", "#FEF9C3", "unstable", 1.2, 0.0, 23, "Ночной тыгыдык перерос в территориальный спор."),
    el("cat_tornado", "Котонадо", "Kt", "ring", "#E87A45", "#FFEDD5", "orbit", 1.1, 0.05, 25, "Два кота кружатся за одним красным огоньком."),
    # 4. Дедлайн + Дедлайн
    el("procrastination", "Прокрастинация", "Pr", "wave", "#8B78C4", "#F3E8FF", "time_slow", 1.6, 0.3, 25, "Сначала помою кружку, а потом уже спасу проект."),
    el("crunch", "Кранч", "Cr", "core", "#CF5D57", "#FEE2E2", "unstable", 2.8, 1.15, 26, "Пятница отменяется. Выходные тоже отменяются."),
    el("deadline_black_hole", "Чёрная дыра сроков", "Bd", "core", "#8270BD", "#EDE9FE", "gravity_well", 3.8, 0.4, 30, "Засасывает сон, нервы и все планы на отпуск."),
    # 5. Кофе + Огонь
    el("espresso", "Крепкий эспрессо", "Es", "core", "#B8845A", "#F3E2CF", "chain_spark", 1.2, 0.4, 21, "Один глоток — и ты слышишь цвета и сигнал Wi-Fi."),
    el("burnt_coffee", "Угольный латте", "Ul", "hex", "#ABA598", "#EDE8DC", "repel", 1.5, 0.9, 22, "Бариста отвлёкся, а вкус теперь как у тормозов."),
    el("turka_eruption", "Побег из турки", "Pt", "wave", "#E85A2A", "#FED7AA", "unstable", 0.9, -0.2, 24, "Отвернулся на секунду — вся плита уже в пене."),
    # 6. Кофе + Кот
    el("cat_cafe", "Котокафе", "Kc", "orb", "#DBA742", "#FEF9C3", "neutral", 1.3, 0.65, 24, "Шерсть в капучино считается бесплатным топпингом."),
    el("night_zoomies", "Ночной тыгыдык", "Tz", "star", "#E87A45", "#FFEDD5", "unstable", 0.85, -0.15, 23, "Три часа ночи. Кот нашёл невидимого врага."),
    el("spilled_latte", "Лужа на ноутбуке", "Ln", "wave", "#599EC0", "#E0F2FE", "chain_spark", 1.1, 0.55, 24, "Кот хотел как лучше, клавиатура так не думает."),
    # 7. Кофе + Дедлайн
    el("all_nighter", "Бессонная ночь", "Bn", "wave", "#6E80C4", "#E0E7FF", "time_slow", 1.4, 0.2, 24, "На часах 4:20, до презентации ещё два слайда."),
    el("panic_attack", "Нервный тик", "Nt", "star", "#D66560", "#FFE4E6", "chain_spark", 1.1, 0.1, 21, "Глаз дёргается в такт курсору. Вкусно и грустно."),
    el("startup_founder", "Режим стартапера", "Rs", "ring", "#54A682", "#D1FAE5", "orbit", 1.5, 0.25, 24, "Питается кофеином, пивотами и чистой надеждой."),
    # 8. Огонь + Кот
    el("warm_lap", "Тёплый бочок", "Tb", "orb", "#E2BE5B", "#FEF9C3", "neutral", 1.3, 0.75, 23, "Греет лучше батареи, но не даёт встать со стула."),
    el("singed_whiskers", "Палёные усы", "Pu", "star", "#E87A45", "#FFEDD5", "repel", 0.8, -0.15, 21, "Любопытство победило инстинкт. Кот в шоке."),
    el("chaos_gremlin", "Бес в пушистом", "Bp", "core", "#CF5D57", "#FEE2E2", "unstable", 1.1, 0.1, 23, "Уронил ёлку, поджёг тапок, смотрит с укором."),
    # 9. Огонь + Дедлайн
    el("hot_fix", "Хотфикс на проде", "Hf", "crystal", "#E85A2A", "#FED7AA", "chain_spark", 1.6, 0.35, 23, "Чиним горящий сервер прямо на глазах у юзеров."),
    el("dumpster_fire", "Горящий прод", "Gp", "star", "#CF5D57", "#FEE2E2", "unstable", 2.1, 0.4, 27, "Всё полыхает, но статус в Джире: «В работе»."),
    el("friday_deploy", "Пятничный релиз", "Fr", "ring", "#D66560", "#FFE4E6", "repel", 1.8, 0.6, 24, "Залил код в 18:59 и выключил рабочий телефон."),
    # 10. Кот + Дедлайн
    el("keyboard_nap", "Сон на клавиатуре", "Sk", "wave", "#8B78C4", "#F3E8FF", "time_slow", 1.5, 0.45, 24, "Кот нажал Enter и отправил сырой билд боссу."),
    el("shredded_report", "Драный отчёт", "Do", "crystal", "#C4BEB0", "#EDE8DC", "repel", 1.1, 0.5, 22, "Кот съел ТЗ. Честное слово, я всё доделал!"),
    el("schrodinger_task", "Задача Шрёдингера", "Zs", "ring", "#68B5AE", "#CCFBF1", "orbit", 1.3, 0.15, 23, "Одновременно готова на 100% и даже не начата."),

    # --- Depth 2 & 3: IT, Офис и Созвоны ---
    el("zoom_call", "Созвон без звука", "Zm", "ring", "#5289C7", "#DBEAFE", "time_slow", 1.2, 0.2, 23, "«Ты на мьюте» — главная фраза десятилетия."),
    el("bug_in_prod", "Баг в проде", "Bg", "core", "#CF5D57", "#FEE2E2", "unstable", 2.0, 0.6, 24, "На моём ноутбуке всё работало, честно!"),
    el("legacy_code", "Легаси-код", "Lg", "hex", "#ABA598", "#EDE8DC", "gravity_well", 3.5, 1.35, 28, "Не трогай: на этом костыле держится вся фирма."),
    el("spaghetti_code", "Спагетти-код", "Sg", "wave", "#DBA742", "#FEF9C3", "orbit", 1.8, 0.55, 25, "Никто не понимает, как он пашет, но он пашет."),
    el("git_force_push", "Форс-пуш в мейн", "Fp", "star", "#E85A2A", "#FED7AA", "unstable", 2.3, 0.2, 26, "Снёс историю команды за три уверенные секунды."),
    el("rubber_duck", "Резиновая уточка", "Rd", "orb", "#E2BE5B", "#FEF9C3", "time_slow", 0.7, 0.15, 20, "Молча слушает любой бред и находит все баги."),
    el("jira_ticket", "Тикет в Джире", "Jt", "hex", "#599EC0", "#E0F2FE", "gravity_well", 2.7, 1.1, 24, "Статус «В очереди» с позапрошлого года."),
    el("excel_macro", "Таблица Эксель", "Ex", "hex", "#54A682", "#D1FAE5", "neutral", 2.5, 1.15, 24, "Сломаешь формулу — бухгалтерия проклянёт."),
    el("ai_slop", "Нейрохрючево", "Ai", "crystal", "#C7749B", "#FCE7F3", "repel", 0.9, -0.1, 22, "Выглядит умно, уверенно и абсолютно мимо ТЗ."),
    el("stack_overflow", "Ответ с форума", "So", "crystal", "#E87A45", "#FFEDD5", "chain_spark", 1.3, 0.4, 22, "Скопировал кусок из 2012 года — и всё завелось!"),
    el("blue_screen", "Синий экран", "Bs", "hex", "#5289C7", "#DBEAFE", "time_slow", 2.4, 0.9, 25, "Грустный смайлик на всё лицо твоего монитора."),
    el("senior_dev", "Сеньор-помидор", "Sd", "core", "#D66560", "#FFE4E6", "gravity_well", 3.3, 1.1, 28, "Хочет переписать весь проект за пятнадцать минут."),
    el("junior_dev", "Джун на старте", "Jd", "orb", "#76B88D", "#DCFCE7", "unstable", 0.9, 0.2, 20, "Удалил тестовую базу и спокойно пошёл пить чай."),
    el("pm_sprint", "Спринт на неделю", "Pm", "ring", "#6E80C4", "#E0E7FF", "orbit", 1.9, 0.45, 24, "Задач на три месяца, но мы же гибкая команда!"),
    el("hr_cookie", "Печенька от HR", "Hr", "orb", "#DBA742", "#FEF9C3", "neutral", 0.6, 0.25, 19, "Вместо премии — душевный стикерпак в общий чат."),
    el("corporate_pizza", "Офисная пицца", "Pz", "hex", "#E87A45", "#FFEDD5", "gravity_well", 2.6, 1.0, 27, "Уже остыла, зато официально вместо переработки."),
    el("open_space", "Опенспейс", "Os", "ring", "#7BB4CC", "#F0F9FF", "repel", 1.4, 0.3, 25, "Слышно, как коллега жуёт яблоко за десять столов."),
    el("vpn_lag", "Лагающий ВПН", "Vp", "wave", "#8270BD", "#EDE9FE", "time_slow", 1.2, 0.1, 22, "Робот-голос в ушах и слайдшоу вместо демо."),
    el("password_123", "Пароль «qwerty123»", "Pw", "crystal", "#95BA5B", "#ECFCCB", "repel", 0.5, -0.1, 18, "Безопасность уровня деревянной щеколды на даче."),
    el("dark_mode", "Тёмная тема", "Dm", "crystal", "#8B78C4", "#F3E8FF", "time_slow", 1.1, 0.25, 22, "Без неё глаза вытекают уже на второй минуте."),
    el("todo_list", "Список дел", "Td", "hex", "#BEB8AA", "#F5F3EE", "neutral", 1.4, 0.7, 21, "Пункт первый: красиво оформить список дел."),
    el("friday_meme", "Мем про пятницу", "Fm", "star", "#E2BE5B", "#FEF9C3", "chain_spark", 0.6, -0.2, 20, "Единственное, что ещё держит команду в тонусе."),
    el("hackathon_mvp", "Хакатон-МВП", "Mv", "core", "#E85A2A", "#FED7AA", "unstable", 1.7, 0.3, 25, "Снаружи конфетка, внутри на скотче и молитвах."),
    el("jury_demo", "Демо для жюри", "Ju", "star", "#D9A036", "#FEF3C7", "chain_spark", 1.4, 0.15, 24, "Три минуты славы и два падения сервера в прямом эфире."),
    el("salary_day", "День зарплаты", "Zp", "ring", "#54A682", "#D1FAE5", "orbit", 1.3, -0.15, 23, "Пять минут чистого счастья до оплаты аренды."),
    el("vacation_dream", "Мечта об отпуске", "Vd", "wave", "#68B5AE", "#CCFBF1", "time_slow", 0.7, -0.3, 24, "Бали в мыслях, созвон по бюджету в реальности."),

    # --- Depth 2 & 3: Кофе, Кухня и Студенческое Выживание ---
    el("doshirak", "Дошик с майонезом", "Ds", "wave", "#E2BE5B", "#FEF9C3", "neutral", 1.2, 0.65, 22, "Мишленовский ужин чемпиона за сорок рублей."),
    el("cold_tea", "Остывший чай", "Ch", "wave", "#7BB4CC", "#F0F9FF", "time_slow", 1.0, 0.55, 21, "Грел три раза в микроволновке, снова забыл выпить."),
    el("energy_drink", "Энергетик из ларька", "Ed", "crystal", "#95BA5B", "#ECFCCB", "chain_spark", 0.9, -0.1, 21, "Турбо-режим на три часа, потом овощная кома."),
    el("burnt_toast", "Угольный тост", "Bt", "hex", "#ABA598", "#EDE8DC", "repel", 1.1, 0.7, 20, "Очищает тостер, совесть и датчики дыма в доме."),
    el("pelmeni", "Слипшиеся пельмени", "Pl", "orb", "#DDD7C9", "#EDE8DC", "gravity_well", 2.9, 1.25, 26, "Один гигантский мега-пельмень на всю сковородку."),
    el("microwave_boom", "Взрыв в микроволновке", "Mw", "star", "#E85A2A", "#FED7AA", "unstable", 1.6, 0.0, 26, "Варить яйцо в скорлупе было дерзкой ошибкой."),
    el("empty_fridge", "Пустой холодильник", "Ef", "hex", "#7BB4CC", "#F0F9FF", "repel", 2.2, 0.9, 25, "Внутри только свет, кетчуп и засохший лимон."),
    el("garlic_sandwich", "Бутер с чесноком", "Gs", "hex", "#E2BE5B", "#FEF9C3", "repel", 1.3, 0.6, 22, "Расчищает вагон метро в радиусе трёх метров."),
    el("oat_milk", "Раф на миндальном", "Om", "orb", "#F3E2CF", "#EDE8DC", "neutral", 0.8, 0.35, 21, "Стоит как крыло самолёта, зато с пышной пенкой."),
    el("instant_coffee", "Растворимый «3 в 1»", "Ic", "orb", "#B8845A", "#F3E2CF", "neutral", 0.7, 0.4, 19, "Вкус сахара, пыли и первой лекции в 8:30 утра."),
    el("night_snack", "Ночной дожор", "Ns", "core", "#D9A036", "#FEF3C7", "gravity_well", 2.4, 0.95, 26, "В два часа ночи бутерброд вкуснее в четыре раза."),
    el("dirty_mug", "Кружка с налётом", "Mg", "hex", "#B8845A", "#F3E2CF", "neutral", 1.9, 1.0, 23, "Мыть запрещено: там накопилась вековая мудрость."),
    el("kefir_expired", "Просроченный кефир", "Kf", "wave", "#95BA5B", "#ECFCCB", "unstable", 1.4, 0.7, 22, "Сыграем в русскую рулетку со своим желудком?"),
    el("shawarma", "Шаурма у вокзала", "Sw", "core", "#E87A45", "#FFEDD5", "gravity_well", 2.7, 1.05, 27, "Сворачивает пространство, время и твой бюджет."),
    el("matcha_latte", "Зелёный матча", "Mt", "wave", "#76B88D", "#DCFCE7", "time_slow", 0.9, 0.3, 21, "На вкус как свежескошенный газон, но красиво."),
    el("sugar_rush", "Сахарный приход", "Sr", "star", "#C7749B", "#FCE7F3", "chain_spark", 0.5, -0.3, 19, "Пять конфет — и ты уже белка-летяга на стенах."),
    el("student_cheat", "Шпора в носке", "Sc", "crystal", "#BEB8AA", "#F5F3EE", "neutral", 0.4, -0.1, 18, "Спасает диплом, когда память ушла в академ."),
    el("session_week", "Сессия за ночь", "Sn", "core", "#CF5D57", "#FEE2E2", "unstable", 2.2, 0.5, 25, "Весь семестр за восемь часов и три литра кофе."),
    el("diploma_draft", "Диплом «Финал_v9»", "Dd", "ring", "#6E80C4", "#E0E7FF", "orbit", 1.8, 0.4, 24, "Ещё десять мелких правок — и точно всё готово!"),
    el("dorm_roach", "Общажный таракан", "Dt", "orb", "#B8845A", "#F3E2CF", "orbit", 0.5, 0.1, 18, "У него тут прописка дольше, чем у коменданта."),
    el("alarm_snooze", "Будильник «Ещё 5 мин»", "Al", "ring", "#8B78C4", "#F3E8FF", "time_slow", 1.5, 0.3, 23, "Телепортирует из 7:00 утра сразу в 9:40 дня."),
    el("boiling_kettle", "Свистящий чайник", "Bk", "star", "#599EC0", "#E0F2FE", "chain_spark", 1.7, 0.35, 23, "Орёт громче будильника на всю лестничную клетку."),
    el("popcorn", "Попкорн для срача", "Pc", "orb", "#E2BE5B", "#FEF9C3", "neutral", 0.6, -0.2, 20, "В рабочем чате жара — самое время похрустеть."),
    el("spicy_ramen", "Острый рамен", "Rm", "star", "#E85A2A", "#FED7AA", "unstable", 1.3, 0.25, 23, "После первой вилки дышишь как уставший дракон."),
    el("ice_cream", "Пломбир в стакане", "Pb", "orb", "#7BB4CC", "#F0F9FF", "time_slow", 1.1, 0.5, 21, "Мгновенное перемирие с любым понедельником."),

    # --- Depth 2 & 3: Коты, Быт и Городской Хаос ---
    el("cat_hair", "Кошачья шерсть", "Cs", "wave", "#DDD7C9", "#EDE8DC", "orbit", 0.35, -0.4, 19, "Бесплатная приправа ко всей одежде и воздуху."),
    el("robot_vacuum", "Робот-пылесос", "Rv", "ring", "#C4BEB0", "#EDE8DC", "orbit", 2.1, 0.7, 25, "Боевая колесница для отважного домашнего кота."),
    el("cardboard_box", "Коробка от Озона", "Cb", "hex", "#B8845A", "#F3E2CF", "gravity_well", 1.6, 0.85, 26, "Дороже любого кожаного дивана в глазах кота."),
    el("broken_vase", "Разбитая ваза", "Bv", "crystal", "#68B5AE", "#CCFBF1", "unstable", 1.5, 0.75, 22, "Она сама прыгнула со шкафа, я вообще спал!"),
    el("laser_dot", "Красная точка", "Ld", "star", "#CF5D57", "#FEE2E2", "orbit", 0.3, -0.45, 18, "Неуловимый бог всех домашних хищников."),
    el("cucumber_cat", "Кот и огурец", "Cc", "crystal", "#54A682", "#D1FAE5", "repel", 0.9, -0.3, 22, "Космический прыжок на два метра с места."),
    el("couch_potato", "Диванный плед", "Dp", "wave", "#8270BD", "#EDE9FE", "time_slow", 1.8, 0.8, 26, "Прилёг на пять минут — проснулся в следующем году."),
    el("neighbor_drill", "Перфоратор соседа", "Nd", "core", "#D66560", "#FFE4E6", "chain_spark", 3.1, 1.1, 26, "Ровно в восемь утра в субботу. Это святое."),
    el("lost_sock", "Одинокий носок", "Ls", "wave", "#93C5FD", "#DBEAFE", "orbit", 0.4, -0.2, 19, "Второй давно ушёл в параллельную вселенную."),
    el("lego_brick", "Кубик Лего", "Lb", "hex", "#E85A2A", "#FED7AA", "unstable", 0.8, 0.9, 18, "Противопехотная мина на тёмном полу спальни."),
    el("tangled_wires", "Клубок проводов", "Tw", "ring", "#ABA598", "#EDE8DC", "gravity_well", 1.4, 0.7, 23, "Запутывается в кармане сам за полторы секунды."),
    el("wet_cat", "Мокрый кот", "Wc", "wave", "#599EC0", "#E0F2FE", "repel", 1.1, 0.5, 21, "Выглядит как обиженная сова и готовит месть."),
    el("catnip", "Кошачья мята", "Cn", "crystal", "#76B88D", "#DCFCE7", "chain_spark", 0.5, -0.25, 20, "Легальный режим берсерка для усатого соседа."),
    el("sofa_scratch", "Драный диван", "Dv", "hex", "#C4BEB0", "#EDE8DC", "neutral", 3.4, 1.35, 28, "Авторский дизайн когтями в стиле индустриал."),
    el("chair_clothes", "Стул с одеждой", "St", "core", "#8270BD", "#EDE9FE", "gravity_well", 2.3, 1.0, 26, "Днём обычный стул, ночью — зловещий силуэт."),
    el("plastic_bag", "Пакет с пакетами", "Pp", "orb", "#7BB4CC", "#F0F9FF", "gravity_well", 1.2, 0.35, 24, "Семейная реликвия, бережно хранимая на кухне."),
    el("leaky_faucet", "Капающий кран", "Lf", "wave", "#599EC0", "#E0F2FE", "time_slow", 1.0, 0.5, 20, "Кап... кап... сводит с ума ровно в тишине ночи."),
    el("subway_rush", "Утреннее метро", "Mr", "core", "#6E80C4", "#E0E7FF", "gravity_well", 3.7, 1.4, 30, "Плотность людей выше, чем в нейтронной звезде."),
    el("rain_puddle", "Лужа у подъезда", "Rp", "wave", "#5289C7", "#DBEAFE", "neutral", 1.5, 0.85, 24, "Магнит для твоих новых белых кроссовок."),
    el("mosquito_night", "Комар в темноте", "Km", "star", "#C7749B", "#FCE7F3", "orbit", 0.3, -0.45, 18, "Зззз над ухом. Включил свет — он телепортировался."),
    el("wifi_dead", "Упавший вайфай", "Wf", "ring", "#ABA598", "#EDE8DC", "time_slow", 1.3, 0.2, 23, "Мир замер, семья впервые вышла поговорить в зал."),
    el("low_battery", "Батарея 1%", "Lw", "crystal", "#CF5D57", "#FEE2E2", "time_slow", 0.8, 0.3, 20, "Самые долгие три минуты в мировой истории."),
    el("spam_call", "Звонок из банка", "Zb", "ring", "#D66560", "#FFE4E6", "repel", 0.7, -0.1, 21, "Алло, вам одобрен льготный кредит на тостер!"),
    el("taxi_surge", "Повышенный спрос", "Tx", "crystal", "#DBA742", "#FEF9C3", "repel", 1.6, 0.4, 23, "Цена поездки удвоилась от трёх капель дождя."),
    el("meme_lord", "Кот в очках", "Ml", "crystal", "#8B78C4", "#F3E8FF", "repel", 1.4, 0.25, 24, "Появился, ничего не объяснил, уверенно победил."),
    el("couch_fort", "Форт из подушек", "Pf", "hex", "#68B5AE", "#CCFBF1", "time_slow", 2.5, 0.9, 27, "Вход строго без дедлайнов, отчётов и созвонов."),
    el("pigeon_boss", "Наглый голубь", "Pg", "orb", "#BEB8AA", "#F5F3EE", "repel", 0.9, 0.1, 21, "Курлычет так, будто ты ему задолжал семечек."),
    el("cosmic_cat", "Кот в космосе", "Ck", "ring", "#8B78C4", "#F3E8FF", "orbit", 1.2, -0.35, 26, "Летит сквозь галактику под синтезаторный бит."),
    el("chaos_singular", "Пятничный катаклизм", "Pk", "core", "#CF5D57", "#FEE2E2", "gravity_well", 3.9, 0.5, 32, "Когда слились баг, кот и пролитый на клаву кофе."),
    el("zen_master", "Дзен на выгорании", "Zn", "orb", "#54A682", "#D1FAE5", "time_slow", 1.5, 0.0, 25, "Всё вокруг горит, а ты спокойно пьёшь тёплый чай."),

    # --- 6 Collapse-Unlock Base Elements ---
    el("air", "Воздух", "Ar", "wave", "#7BB4CC", "#E0F2FE", "neutral", 0.35, -0.45, 21, "Невидимый, бесплатный и дует из форточки в шею."),
    el("water", "Вода", "Aq", "orb", "#54A682", "#CCFBF1", "neutral", 1.2, 0.85, 22, "Главная угроза ноутбуку, коту и сухим носкам."),
    el("earth", "Земля", "Er", "hex", "#A68B6B", "#EFE7DC", "neutral", 2.6, 1.3, 24, "То, во что упираются надежды, кактусы и ипотека."),
    el("electricity", "Электричество", "El", "star", "#D9A036", "#FEF3C7", "chain_spark", 0.5, 0.0, 21, "Бьёт сильнее понедельника, питает тостеры и Wi-Fi."),
    el("money", "Деньги", "Mn", "crystal", "#4D9E7A", "#D1FAE5", "neutral", 1.4, 0.6, 22, "Приходят раз в месяц, исчезают за один вечер."),
    el("space", "Космос", "Sp", "ring", "#8B78C4", "#EDE9FE", "orbit", 1.6, -0.15, 24, "Бесконечная пустота, как чат после «кто пофиксит?»."),

    # --- Collapse-Unlock & Wildcard Extensions ---
    el("orbital_chaos", "Круговорот дел", "Kd", "ring", "#6E80C4", "#E0E7FF", "orbit", 1.8, 0.2, 25, "Задачи крутятся по орбите и не падают в «Готово»."),
    el("escape_velocity", "Побег от созвона", "Ps", "ring", "#68B5AE", "#CCFBF1", "repel", 1.1, -0.25, 23, "Отлетаешь от рабочих задач со второй космической."),
    el("steam_cloud", "Горячий пар", "Pa", "wave", "#C4BEB0", "#EDE8DC", "neutral", 0.45, -0.4, 21, "Обжигает лицо раньше, чем остынет дошик."),
    el("smoke_alarm", "Дым на кухне", "Dk", "wave", "#ABA598", "#EDE8DC", "repel", 0.6, -0.3, 23, "Сработал датчик. Соседи уже гуглят пожарных."),
    el("rain_cloud", "Грозовая туча", "Gt", "wave", "#5289C7", "#DBEAFE", "chain_spark", 0.9, -0.25, 25, "Зависла ровно над теми, кто вышел без зонта."),
    el("autumn_mud", "Грязь у подъезда", "Gz", "hex", "#B8845A", "#F3E2CF", "time_slow", 2.5, 1.2, 24, "Засасывает кроссовки, настроение и весь октябрь."),
    el("office_lava", "Лава", "Lv", "core", "#E85A2A", "#FED7AA", "unstable", 2.7, 1.15, 26, "Пол — это лава, особенно по пути на утренний кофе."),
    el("cat_on_wardrobe", "Кот на шкафу", "Ks", "orb", "#D9A036", "#FEF3C7", "gravity_well", 1.6, 0.25, 24, "Смотрит сверху вниз, как твой тимлид на код-ревью."),
    el("short_circuit", "Короткое замыкание", "Kz", "star", "#E87A45", "#FFEDD5", "chain_spark", 1.3, 0.1, 23, "Искра, хлопок — и минус весь прогресс без сейва."),
    el("lightning_bolt", "Молния", "Lm", "star", "#E2BE5B", "#FEF9C3", "chain_spark", 0.7, -0.15, 22, "Бьёт точно туда, где только что ловил вайфай."),
    el("overtime_pay", "Сверхурочные", "Sv", "hex", "#54A682", "#D1FAE5", "gravity_well", 2.4, 0.9, 25, "Жирная доплата в обмен на твою нервную систему."),
    el("overpriced_raf", "Раф за 600 ₽", "Rf", "orb", "#B8845A", "#F3E2CF", "neutral", 1.0, 0.45, 22, "Вкус лаванды, понтов и пустого кошелька."),
    el("cosmic_radiation", "Космический ветер", "Kv", "wave", "#8B78C4", "#F3E8FF", "repel", 0.5, -0.35, 23, "Сдувает спутники и планы на спокойную пятницу."),
    el("meteor_shower", "Метеоритный дождь", "Md", "star", "#E85A2A", "#FED7AA", "unstable", 2.2, 0.8, 26, "Падает быстрее, чем акции после плохого демо."),
    el("zero_gravity", "Невесомость", "Nv", "ring", "#7BB4CC", "#F0F9FF", "orbit", 0.4, -0.45, 23, "Кружка кофе плавает в воздухе, а ты за ней."),
    el("cactus_plant", "Кактус у монитора", "Kk", "crystal", "#76B88D", "#DCFCE7", "repel", 1.4, 0.8, 21, "Защищает от радиации и котиков лучше файрвола."),
    el("cryptobubble", "Криптопузырь", "Kb", "orb", "#DBA742", "#FEF9C3", "unstable", 0.6, -0.3, 24, "Растёт до самой луны, лопается до завтрака."),
    el("ice_rink", "Гололёд у метро", "Gl", "crystal", "#7BB4CC", "#E0F2FE", "orbit", 1.9, 0.9, 23, "Все катаются по орбите вокруг урны, никто не хотел."),
]

ELEMENTS: dict[str, dict[str, Any]] = {}
for item in ELEMENTS_LIST:
    if item["id"] in ELEMENTS:
        raise ValueError(f"Duplicate element id: {item['id']}")
    ELEMENTS[item["id"]] = item


# Normalized Russian synonym lemmas -> canonical normalized element name (zero 'ё', no collisions)
SYNONYMS: dict[str, str] = {
    "кофеек": "кофе",
    "кофей": "кофе",
    "пламя": "огонь",
    "жар": "огонь",
    "костер": "огонь",
    "котик": "кот",
    "котейка": "кот",
    "киса": "кот",
    "срок": "дедлайн",
    "таймер": "дедлайн",
    "эспрессо": "крепкий эспрессо",
    "латте": "капучино",
    "капуч": "капучино",
    "барбекю": "шашлык",
    "тыгыдык": "ночной тыгыдык",
    "зум": "созвон без звука",
    "созвон": "созвон без звука",
    "баг": "баг в проде",
    "ошибка": "баг в проде",
    "утка": "резиновая уточка",
    "доширак": "дошик с майонезом",
    "лапша": "дошик с майонезом",
    "чай": "остывший чай",
    "энергетик": "энергетик из ларька",
    "пельмень": "слипшиеся пельмени",
    "шаверма": "шаурма у вокзала",
    "будильник": "будильник «еще 5 мин»",
    "пылесос": "робот-пылесос",
    "плед": "диванный плед",
    "перфоратор": "перфоратор соседа",
    "коробка": "коробка от озона",
    "шерсть": "кошачья шерсть",
    "пицца": "офисная пицца",
    "отчет": "драный отчет",
    "релиз": "пятничный релиз",
    "дзен": "дзен на выгорании",
    "вайфай": "упавший вайфай",
    "катаклизм": "пятничный катаклизм",
    "бабки": "деньги",
    "кэш": "деньги",
    "ток": "электричество",
    "водичка": "вода",
    "ветерок": "воздух",
    "почва": "земля",
    "вселенная": "космос",
    "замыкание": "короткое замыкание",
}


# All 30 hand-polished Depth 1 reactions (10 unordered starter pairs x 3 conditions)
DEPTH1_RECIPES: list[tuple[str, str, str, str]] = [
    # 1. Кофе + Кофе
    ("coffee", "coffee", "gentle", "americano"),
    ("coffee", "coffee", "impact", "tachycardia"),
    ("coffee", "coffee", "centrifuge", "cappuccino"),
    # 2. Огонь + Огонь
    ("fire", "fire", "gentle", "barbecue"),
    ("fire", "fire", "impact", "burnout"),
    ("fire", "fire", "centrifuge", "heatwave"),
    # 3. Кот + Кот
    ("cat", "cat", "gentle", "purr_pile"),
    ("cat", "cat", "impact", "cat_fight"),
    ("cat", "cat", "centrifuge", "cat_tornado"),
    # 4. Дедлайн + Дедлайн
    ("deadline", "deadline", "gentle", "procrastination"),
    ("deadline", "deadline", "impact", "crunch"),
    ("deadline", "deadline", "centrifuge", "deadline_black_hole"),
    # 5. Кофе + Огонь
    ("coffee", "fire", "gentle", "espresso"),
    ("coffee", "fire", "impact", "burnt_coffee"),
    ("coffee", "fire", "centrifuge", "turka_eruption"),
    # 6. Кофе + Кот
    ("coffee", "cat", "gentle", "cat_cafe"),
    ("coffee", "cat", "impact", "night_zoomies"),
    ("coffee", "cat", "centrifuge", "spilled_latte"),
    # 7. Кофе + Дедлайн
    ("coffee", "deadline", "gentle", "all_nighter"),
    ("coffee", "deadline", "impact", "panic_attack"),
    ("coffee", "deadline", "centrifuge", "startup_founder"),
    # 8. Огонь + Кот
    ("fire", "cat", "gentle", "warm_lap"),
    ("fire", "cat", "impact", "singed_whiskers"),
    ("fire", "cat", "centrifuge", "chaos_gremlin"),
    # 9. Огонь + Дедлайн
    ("fire", "deadline", "gentle", "hot_fix"),
    ("fire", "deadline", "impact", "dumpster_fire"),
    ("fire", "deadline", "centrifuge", "friday_deploy"),
    # 10. Кот + Дедлайн
    ("cat", "deadline", "gentle", "keyboard_nap"),
    ("cat", "deadline", "impact", "shredded_report"),
    ("cat", "deadline", "centrifuge", "schrodinger_task"),
]


# 240 curated Depth 2 & Depth 3 comedy recipes (total = 270 recipes)
EXPANSION_RECIPES: list[tuple[str, str, str, str]] = [
    # --- IT, Офис и Созвоны (80 recipes) ---
    ("all_nighter", "espresso", "gentle", "zoom_call"),
    ("procrastination", "startup_founder", "gentle", "zoom_call"),
    ("keyboard_nap", "deadline", "centrifuge", "zoom_call"),
    ("hot_fix", "dumpster_fire", "impact", "bug_in_prod"),
    ("friday_deploy", "deadline", "impact", "bug_in_prod"),
    ("spilled_latte", "deadline", "impact", "bug_in_prod"),
    ("deadline_black_hole", "shredded_report", "gentle", "legacy_code"),
    ("procrastination", "dirty_mug", "gentle", "legacy_code"),
    ("bug_in_prod", "crunch", "centrifuge", "legacy_code"),
    ("legacy_code", "cat_tornado", "centrifuge", "spaghetti_code"),
    ("schrodinger_task", "tangled_wires", "gentle", "spaghetti_code"),
    ("hot_fix", "crunch", "centrifuge", "spaghetti_code"),
    ("friday_deploy", "panic_attack", "impact", "git_force_push"),
    ("bug_in_prod", "fire", "impact", "git_force_push"),
    ("chaos_gremlin", "hot_fix", "impact", "git_force_push"),
    ("cat", "zoom_call", "gentle", "rubber_duck"),
    ("bug_in_prod", "warm_lap", "gentle", "rubber_duck"),
    ("spaghetti_code", "cold_tea", "gentle", "rubber_duck"),
    ("deadline", "todo_list", "gentle", "jira_ticket"),
    ("bug_in_prod", "procrastination", "gentle", "jira_ticket"),
    ("pm_sprint", "deadline_black_hole", "gentle", "jira_ticket"),
    ("all_nighter", "todo_list", "gentle", "excel_macro"),
    ("todo_list", "coffee", "gentle", "excel_macro"),
    ("jira_ticket", "coffee", "centrifuge", "excel_macro"),
    ("startup_founder", "procrastination", "centrifuge", "ai_slop"),
    ("shredded_report", "espresso", "centrifuge", "ai_slop"),
    ("deadline", "diploma_draft", "impact", "ai_slop"),
    ("espresso", "bug_in_prod", "gentle", "stack_overflow"),
    ("rubber_duck", "all_nighter", "impact", "stack_overflow"),
    ("hot_fix", "americano", "gentle", "stack_overflow"),
    ("spilled_latte", "dumpster_fire", "impact", "blue_screen"),
    ("keyboard_nap", "bug_in_prod", "impact", "blue_screen"),
    ("git_force_push", "cold_tea", "gentle", "blue_screen"),
    ("espresso", "legacy_code", "gentle", "senior_dev"),
    ("burnout", "coffee", "centrifuge", "senior_dev"),
    ("zen_master", "spaghetti_code", "gentle", "senior_dev"),
    ("coffee", "diploma_draft", "gentle", "junior_dev"),
    ("git_force_push", "instant_coffee", "gentle", "junior_dev"),
    ("panic_attack", "cat_cafe", "gentle", "junior_dev"),
    ("crunch", "jira_ticket", "centrifuge", "pm_sprint"),
    ("startup_founder", "zoom_call", "centrifuge", "pm_sprint"),
    ("tachycardia", "todo_list", "centrifuge", "pm_sprint"),
    ("burnout", "oat_milk", "gentle", "hr_cookie"),
    ("crunch", "sugar_rush", "gentle", "hr_cookie"),
    ("panic_attack", "popcorn", "gentle", "hr_cookie"),
    ("crunch", "barbecue", "gentle", "corporate_pizza"),
    ("all_nighter", "night_snack", "gentle", "corporate_pizza"),
    ("pm_sprint", "doshirak", "centrifuge", "corporate_pizza"),
    ("heatwave", "zoom_call", "gentle", "open_space"),
    ("neighbor_drill", "coffee", "centrifuge", "open_space"),
    ("cat_fight", "jira_ticket", "gentle", "open_space"),
    ("zoom_call", "procrastination", "centrifuge", "vpn_lag"),
    ("wifi_dead", "deadline", "gentle", "vpn_lag"),
    ("all_nighter", "blue_screen", "gentle", "vpn_lag"),
    ("procrastination", "shredded_report", "impact", "password_123"),
    ("junior_dev", "deadline", "gentle", "password_123"),
    ("burnt_coffee", "jira_ticket", "gentle", "password_123"),
    ("all_nighter", "burnout", "gentle", "dark_mode"),
    ("espresso", "wifi_dead", "gentle", "dark_mode"),
    ("couch_fort", "zoom_call", "gentle", "dark_mode"),
    ("procrastination", "coffee", "gentle", "todo_list"),
    ("schrodinger_task", "americano", "gentle", "todo_list"),
    ("deadline", "cold_tea", "gentle", "todo_list"),
    ("friday_deploy", "cat_cafe", "gentle", "friday_meme"),
    ("burnout", "meme_lord", "gentle", "friday_meme"),
    ("popcorn", "zoom_call", "gentle", "friday_meme"),
    ("crunch", "energy_drink", "centrifuge", "hackathon_mvp"),
    ("all_nighter", "spaghetti_code", "impact", "hackathon_mvp"),
    ("startup_founder", "hot_fix", "centrifuge", "hackathon_mvp"),
    ("hackathon_mvp", "deadline", "impact", "jury_demo"),
    ("startup_founder", "espresso", "impact", "jury_demo"),
    ("bug_in_prod", "popcorn", "centrifuge", "jury_demo"),
    ("crunch", "burnout", "centrifuge", "salary_day"),
    ("corporate_pizza", "coffee", "centrifuge", "salary_day"),
    ("taxi_surge", "friday_deploy", "gentle", "salary_day"),
    ("burnout", "couch_potato", "gentle", "vacation_dream"),
    ("zoom_call", "ice_cream", "gentle", "vacation_dream"),
    ("all_nighter", "warm_lap", "gentle", "vacation_dream"),
    ("todo_list", "ai_slop", "gentle", "diploma_draft"),
    ("excel_macro", "blue_screen", "impact", "bug_in_prod"),

    # --- Кофе, Кухня и Студенческое Выживание (78 recipes) ---
    ("americano", "all_nighter", "gentle", "doshirak"),
    ("turka_eruption", "burnt_coffee", "gentle", "doshirak"),
    ("procrastination", "boiling_kettle", "gentle", "doshirak"),
    ("americano", "procrastination", "gentle", "cold_tea"),
    ("keyboard_nap", "coffee", "gentle", "cold_tea"),
    ("boiling_kettle", "couch_potato", "gentle", "cold_tea"),
    ("espresso", "tachycardia", "impact", "energy_drink"),
    ("all_nighter", "sugar_rush", "impact", "energy_drink"),
    ("night_zoomies", "coffee", "impact", "energy_drink"),
    ("burnt_coffee", "fire", "gentle", "burnt_toast"),
    ("barbecue", "deadline", "impact", "burnt_toast"),
    ("turka_eruption", "shredded_report", "impact", "burnt_toast"),
    ("doshirak", "doshirak", "gentle", "pelmeni"),
    ("night_snack", "boiling_kettle", "centrifuge", "pelmeni"),
    ("purr_pile", "doshirak", "gentle", "pelmeni"),
    ("turka_eruption", "fire", "impact", "microwave_boom"),
    ("pelmeni", "fire", "impact", "microwave_boom"),
    ("burnt_toast", "heatwave", "impact", "microwave_boom"),
    ("procrastination", "burnout", "impact", "empty_fridge"),
    ("doshirak", "deadline_black_hole", "gentle", "empty_fridge"),
    ("night_snack", "cat_fight", "impact", "empty_fridge"),
    ("burnt_toast", "heatwave", "gentle", "garlic_sandwich"),
    ("barbecue", "empty_fridge", "gentle", "garlic_sandwich"),
    ("open_space", "night_snack", "impact", "garlic_sandwich"),
    ("cappuccino", "warm_lap", "gentle", "oat_milk"),
    ("cat_cafe", "americano", "gentle", "oat_milk"),
    ("hr_cookie", "coffee", "gentle", "oat_milk"),
    ("americano", "deadline", "gentle", "instant_coffee"),
    ("cold_tea", "espresso", "gentle", "instant_coffee"),
    ("student_cheat", "coffee", "gentle", "instant_coffee"),
    ("all_nighter", "barbecue", "gentle", "night_snack"),
    ("cat_cafe", "pelmeni", "gentle", "night_snack"),
    ("procrastination", "shawarma", "gentle", "night_snack"),
    ("espresso", "procrastination", "gentle", "dirty_mug"),
    ("americano", "legacy_code", "gentle", "dirty_mug"),
    ("instant_coffee", "cold_tea", "centrifuge", "dirty_mug"),
    ("empty_fridge", "cat", "centrifuge", "kefir_expired"),
    ("cold_tea", "burnout", "centrifuge", "kefir_expired"),
    ("oat_milk", "procrastination", "impact", "kefir_expired"),
    ("barbecue", "garlic_sandwich", "centrifuge", "shawarma"),
    ("doshirak", "fire", "centrifuge", "shawarma"),
    ("night_snack", "subway_rush", "gentle", "shawarma"),
    ("oat_milk", "procrastination", "gentle", "matcha_latte"),
    ("cold_tea", "zen_master", "gentle", "matcha_latte"),
    ("catnip", "cappuccino", "gentle", "matcha_latte"),
    ("hr_cookie", "espresso", "impact", "sugar_rush"),
    ("ice_cream", "energy_drink", "impact", "sugar_rush"),
    ("popcorn", "tachycardia", "impact", "sugar_rush"),
    ("all_nighter", "shredded_report", "gentle", "student_cheat"),
    ("procrastination", "lost_sock", "gentle", "student_cheat"),
    ("stack_overflow", "todo_list", "gentle", "student_cheat"),
    ("all_nighter", "crunch", "impact", "session_week"),
    ("energy_drink", "deadline_black_hole", "impact", "session_week"),
    ("instant_coffee", "panic_attack", "impact", "session_week"),
    ("session_week", "todo_list", "centrifuge", "diploma_draft"),
    ("schrodinger_task", "student_cheat", "centrifuge", "diploma_draft"),
    ("all_nighter", "excel_macro", "centrifuge", "diploma_draft"),
    ("doshirak", "night_zoomies", "centrifuge", "dorm_roach"),
    ("empty_fridge", "cat_hair", "centrifuge", "dorm_roach"),
    ("plastic_bag", "burnt_toast", "centrifuge", "dorm_roach"),
    ("keyboard_nap", "all_nighter", "gentle", "alarm_snooze"),
    ("couch_potato", "deadline", "gentle", "alarm_snooze"),
    ("procrastination", "warm_lap", "centrifuge", "alarm_snooze"),
    ("espresso", "heatwave", "impact", "boiling_kettle"),
    ("turka_eruption", "americano", "gentle", "boiling_kettle"),
    ("fire", "cold_tea", "impact", "boiling_kettle"),
    ("cat_fight", "barbecue", "gentle", "popcorn"),
    ("friday_deploy", "warm_lap", "gentle", "popcorn"),
    ("burnout", "microwave_boom", "gentle", "popcorn"),
    ("doshirak", "fire", "impact", "spicy_ramen"),
    ("turka_eruption", "shawarma", "impact", "spicy_ramen"),
    ("garlic_sandwich", "burnt_toast", "impact", "spicy_ramen"),
    ("cold_tea", "oat_milk", "gentle", "ice_cream"),
    ("heatwave", "cappuccino", "gentle", "ice_cream"),
    ("cat_cafe", "sugar_rush", "gentle", "ice_cream"),
    ("session_week", "student_cheat", "gentle", "zen_master"),
    ("microwave_boom", "dirty_mug", "gentle", "burnt_toast"),
    ("shawarma", "energy_drink", "impact", "tachycardia"),

    # --- Коты, Быт и Городской Хаос (82 recipes) ---
    ("cat_cafe", "cat_fight", "gentle", "cat_hair"),
    ("warm_lap", "cat_tornado", "gentle", "cat_hair"),
    ("keyboard_nap", "sofa_scratch", "gentle", "cat_hair"),
    ("cat", "cat_tornado", "centrifuge", "robot_vacuum"),
    ("chaos_gremlin", "shredded_report", "centrifuge", "robot_vacuum"),
    ("purr_pile", "startup_founder", "centrifuge", "robot_vacuum"),
    ("cat", "shredded_report", "gentle", "cardboard_box"),
    ("purr_pile", "plastic_bag", "gentle", "cardboard_box"),
    ("warm_lap", "todo_list", "gentle", "cardboard_box"),
    ("night_zoomies", "cappuccino", "impact", "broken_vase"),
    ("cat_fight", "singed_whiskers", "impact", "broken_vase"),
    ("chaos_gremlin", "dirty_mug", "impact", "broken_vase"),
    ("cat_tornado", "fire", "centrifuge", "laser_dot"),
    ("night_zoomies", "espresso", "centrifuge", "laser_dot"),
    ("singed_whiskers", "hot_fix", "centrifuge", "laser_dot"),
    ("cat", "cold_tea", "impact", "cucumber_cat"),
    ("night_zoomies", "garlic_sandwich", "impact", "cucumber_cat"),
    ("cat_fight", "ice_cream", "impact", "cucumber_cat"),
    ("warm_lap", "procrastination", "gentle", "couch_potato"),
    ("purr_pile", "keyboard_nap", "gentle", "couch_potato"),
    ("all_nighter", "cat_cafe", "gentle", "couch_potato"),
    ("crunch", "tachycardia", "impact", "neighbor_drill"),
    ("panic_attack", "heatwave", "impact", "neighbor_drill"),
    ("boiling_kettle", "burnout", "impact", "neighbor_drill"),
    ("cat_tornado", "procrastination", "gentle", "lost_sock"),
    ("shredded_report", "couch_potato", "centrifuge", "lost_sock"),
    ("schrodinger_task", "cat_hair", "gentle", "lost_sock"),
    ("chaos_gremlin", "cardboard_box", "impact", "lego_brick"),
    ("singed_whiskers", "crunch", "impact", "lego_brick"),
    ("night_zoomies", "burnt_toast", "impact", "lego_brick"),
    ("spaghetti_code", "cat", "gentle", "tangled_wires"),
    ("cat_tornado", "spilled_latte", "gentle", "tangled_wires"),
    ("robot_vacuum", "cat_hair", "centrifuge", "tangled_wires"),
    ("spilled_latte", "cat", "impact", "wet_cat"),
    ("rain_puddle", "cat", "impact", "wet_cat"),
    ("leaky_faucet", "cat_fight", "impact", "wet_cat"),
    ("cat_cafe", "espresso", "impact", "catnip"),
    ("warm_lap", "energy_drink", "impact", "catnip"),
    ("chaos_gremlin", "matcha_latte", "gentle", "catnip"),
    ("cat", "couch_potato", "impact", "sofa_scratch"),
    ("cat_fight", "cardboard_box", "gentle", "sofa_scratch"),
    ("chaos_gremlin", "warm_lap", "gentle", "sofa_scratch"),
    ("couch_potato", "lost_sock", "gentle", "chair_clothes"),
    ("procrastination", "sofa_scratch", "gentle", "chair_clothes"),
    ("keyboard_nap", "shredded_report", "gentle", "chair_clothes"),
    ("cardboard_box", "lost_sock", "gentle", "plastic_bag"),
    ("empty_fridge", "todo_list", "gentle", "plastic_bag"),
    ("hr_cookie", "doshirak", "gentle", "plastic_bag"),
    ("cold_tea", "procrastination", "gentle", "leaky_faucet"),
    ("spilled_latte", "all_nighter", "gentle", "leaky_faucet"),
    ("rain_puddle", "alarm_snooze", "gentle", "leaky_faucet"),
    ("deadline_black_hole", "crunch", "gentle", "subway_rush"),
    ("garlic_sandwich", "open_space", "gentle", "subway_rush"),
    ("alarm_snooze", "tachycardia", "impact", "subway_rush"),
    ("spilled_latte", "americano", "gentle", "rain_puddle"),
    ("wet_cat", "cold_tea", "gentle", "rain_puddle"),
    ("heatwave", "leaky_faucet", "gentle", "rain_puddle"),
    ("night_zoomies", "all_nighter", "centrifuge", "mosquito_night"),
    ("warm_lap", "laser_dot", "centrifuge", "mosquito_night"),
    ("dorm_roach", "heatwave", "centrifuge", "mosquito_night"),
    ("spilled_latte", "procrastination", "gentle", "wifi_dead"),
    ("cat_tornado", "tangled_wires", "impact", "wifi_dead"),
    ("blue_screen", "vpn_lag", "gentle", "wifi_dead"),
    ("all_nighter", "vpn_lag", "gentle", "low_battery"),
    ("alarm_snooze", "wifi_dead", "gentle", "low_battery"),
    ("deadline", "spilled_latte", "gentle", "low_battery"),
    ("panic_attack", "password_123", "impact", "spam_call"),
    ("zoom_call", "burnt_coffee", "impact", "spam_call"),
    ("neighbor_drill", "friday_deploy", "impact", "spam_call"),
    ("rain_puddle", "deadline", "impact", "taxi_surge"),
    ("subway_rush", "heatwave", "impact", "taxi_surge"),
    ("alarm_snooze", "friday_deploy", "impact", "taxi_surge"),
    ("cat", "laser_dot", "gentle", "meme_lord"),
    ("cat_cafe", "startup_founder", "impact", "meme_lord"),
    ("cucumber_cat", "dark_mode", "gentle", "meme_lord"),
    ("couch_potato", "cardboard_box", "gentle", "couch_fort"),
    ("warm_lap", "wifi_dead", "gentle", "couch_fort"),
    ("vacation_dream", "sofa_scratch", "gentle", "couch_fort"),
    ("barbecue", "shawarma", "impact", "pigeon_boss"),
    ("popcorn", "rain_puddle", "impact", "pigeon_boss"),
    ("cat_fight", "plastic_bag", "impact", "pigeon_boss"),
    ("cat_tornado", "laser_dot", "centrifuge", "cosmic_cat"),
    ("meme_lord", "dark_mode", "centrifuge", "cosmic_cat"),
    ("catnip", "startup_founder", "centrifuge", "cosmic_cat"),
    ("dumpster_fire", "deadline_black_hole", "impact", "chaos_singular"),
    ("bug_in_prod", "chaos_gremlin", "impact", "chaos_singular"),
    ("friday_deploy", "crunch", "impact", "chaos_singular"),
    ("burnout", "cold_tea", "gentle", "zen_master"),
    ("couch_fort", "purr_pile", "gentle", "zen_master"),
    ("dumpster_fire", "rubber_duck", "gentle", "zen_master"),
]


# 52 crisp, logical, funny recipes for the 6 Collapse-Unlock Base Elements
UNLOCK_RECIPES: list[tuple[str, str, str, str]] = [
    ("water", "fire", "gentle", "steam_cloud"),
    ("water", "fire", "impact", "boiling_kettle"),
    ("water", "fire", "centrifuge", "smoke_alarm"),
    ("water", "cat", "gentle", "wet_cat"),
    ("water", "cat", "impact", "cat_fight"),
    ("water", "cat", "centrifuge", "cat_tornado"),
    ("water", "coffee", "gentle", "americano"),
    ("water", "coffee", "impact", "spilled_latte"),
    ("water", "deadline", "gentle", "cold_tea"),
    ("water", "water", "gentle", "rain_puddle"),
    ("water", "water", "impact", "ice_rink"),
    ("air", "fire", "gentle", "smoke_alarm"),
    ("air", "fire", "impact", "heatwave"),
    ("air", "water", "gentle", "rain_cloud"),
    ("air", "water", "impact", "rain_puddle"),
    ("air", "cat", "gentle", "cat_on_wardrobe"),
    ("air", "cat", "centrifuge", "cat_hair"),
    ("air", "coffee", "gentle", "cappuccino"),
    ("air", "deadline", "gentle", "vacation_dream"),
    ("air", "air", "centrifuge", "escape_velocity"),
    ("earth", "water", "gentle", "autumn_mud"),
    ("earth", "water", "centrifuge", "rain_puddle"),
    ("earth", "fire", "gentle", "office_lava"),
    ("earth", "fire", "impact", "barbecue"),
    ("earth", "cat", "gentle", "cardboard_box"),
    ("earth", "cat", "impact", "cactus_plant"),
    ("earth", "coffee", "gentle", "dirty_mug"),
    ("earth", "coffee", "impact", "burnt_coffee"),
    ("earth", "deadline", "gentle", "legacy_code"),
    ("earth", "air", "impact", "smoke_alarm"),
    ("electricity", "water", "gentle", "short_circuit"),
    ("electricity", "water", "impact", "spilled_latte"),
    ("electricity", "air", "impact", "lightning_bolt"),
    ("electricity", "air", "gentle", "wifi_dead"),
    ("electricity", "fire", "impact", "microwave_boom"),
    ("electricity", "coffee", "gentle", "boiling_kettle"),
    ("electricity", "coffee", "impact", "energy_drink"),
    ("electricity", "cat", "gentle", "laser_dot"),
    ("electricity", "cat", "centrifuge", "robot_vacuum"),
    ("electricity", "deadline", "gentle", "blue_screen"),
    ("electricity", "deadline", "impact", "hot_fix"),
    ("electricity", "earth", "gentle", "neighbor_drill"),
    ("money", "deadline", "gentle", "overtime_pay"),
    ("money", "deadline", "impact", "salary_day"),
    ("money", "coffee", "gentle", "overpriced_raf"),
    ("money", "coffee", "centrifuge", "oat_milk"),
    ("money", "fire", "impact", "cryptobubble"),
    ("money", "fire", "gentle", "taxi_surge"),
    ("money", "cat", "gentle", "cat_cafe"),
    ("money", "cat", "impact", "broken_vase"),
    ("money", "air", "gentle", "empty_fridge"),
    ("money", "electricity", "centrifuge", "spam_call"),
    ("space", "cat", "gentle", "cosmic_cat"),
    ("space", "cat", "centrifuge", "cat_tornado"),
    ("space", "fire", "impact", "meteor_shower"),
    ("space", "air", "gentle", "zero_gravity"),
    ("space", "air", "impact", "cosmic_radiation"),
    ("space", "water", "gentle", "ice_rink"),
    ("space", "coffee", "centrifuge", "orbital_chaos"),
    ("space", "deadline", "gentle", "deadline_black_hole"),
    ("space", "deadline", "centrifuge", "escape_velocity"),
    ("space", "money", "impact", "cryptobubble"),
    ("space", "earth", "centrifuge", "orbital_chaos"),
]


WILDCARDS: list[dict[str, Any]] = [
    {
        "id": "wc_deadline_bh_impact",
        "match_a": {"id": "deadline_black_hole"},
        "match_b": {"any": True},
        "condition": "impact",
        "result_id": "chaos_singular",
    },
    {
        "id": "wc_deadline_bh_centrifuge",
        "match_a": {"id": "deadline_black_hole"},
        "match_b": {"any": True},
        "condition": "centrifuge",
        "result_id": "crunch",
    },
    {
        "id": "wc_bug_prod_impact",
        "match_a": {"id": "bug_in_prod"},
        "match_b": {"any": True},
        "condition": "impact",
        "result_id": "dumpster_fire",
    },
    {
        "id": "wc_time_slow_unstable_gentle",
        "match_a": {"behavior": "time_slow"},
        "match_b": {"behavior": "unstable"},
        "condition": "gentle",
        "result_id": "zen_master",
    },
    {
        "id": "wc_gravity_centrifuge",
        "match_a": {"behavior": "gravity_well"},
        "match_b": {"any": True},
        "condition": "centrifuge",
        "result_id": "chaos_singular",
    },
    {
        "id": "wc_gravity_orbit_gentle",
        "match_a": {"behavior": "gravity_well"},
        "match_b": {"behavior": "orbit"},
        "condition": "gentle",
        "result_id": "orbital_chaos",
    },
    {
        "id": "wc_chain_spark_wave_impact",
        "match_a": {"behavior": "chain_spark"},
        "match_b": {"shape": "wave"},
        "condition": "impact",
        "result_id": "spilled_latte",
    },
    {
        "id": "wc_chain_spark_crystal_gentle",
        "match_a": {"behavior": "chain_spark"},
        "match_b": {"shape": "crystal"},
        "condition": "gentle",
        "result_id": "hot_fix",
    },
    {
        "id": "wc_repel_orbit_centrifuge",
        "match_a": {"behavior": "repel"},
        "match_b": {"behavior": "orbit"},
        "condition": "centrifuge",
        "result_id": "escape_velocity",
    },
    {
        "id": "wc_unstable_unstable_impact",
        "match_a": {"behavior": "unstable"},
        "match_b": {"behavior": "unstable"},
        "condition": "impact",
        "result_id": "microwave_boom",
    },
    {
        "id": "wc_zen_gentle",
        "match_a": {"id": "zen_master"},
        "match_b": {"any": True},
        "condition": "gentle",
        "result_id": "rubber_duck",
    },
    {
        "id": "wc_time_slow_ring_centrifuge",
        "match_a": {"behavior": "time_slow"},
        "match_b": {"shape": "ring"},
        "condition": "centrifuge",
        "result_id": "alarm_snooze",
    },
    {
        "id": "wc_cat_star_impact",
        "match_a": {"id": "cat"},
        "match_b": {"shape": "star"},
        "condition": "impact",
        "result_id": "night_zoomies",
    },
    {
        "id": "wc_coffee_hex_centrifuge",
        "match_a": {"id": "coffee"},
        "match_b": {"shape": "hex"},
        "condition": "centrifuge",
        "result_id": "startup_founder",
    },
]


QUESTS: list[dict[str, str]] = [
    {
        "id": "q1",
        "title": "Котонадо на орбите",
        "hint": "Удержи орбитальный шар рядом с притяжением",
        "type": "state_orbit",
    },
    {
        "id": "q2",
        "title": "Остуди панику",
        "hint": "Затащи психующий шар в купол замедления",
        "type": "state_time_slow_unstable",
    },
    {
        "id": "q3",
        "title": "Удар кофеином",
        "hint": "Заряди шар от искры и врежь в соседа",
        "type": "state_chain_impact",
    },
    {
        "id": "q4",
        "title": "Миксер хаоса",
        "hint": "Включи Вихрь и слей пару в центре колбы",
        "type": "condition_centrifuge",
    },
]


SUPER_ARTIFACTS: list[dict[str, str]] = [
    {
        "id": "artifact_deadline_singularity",
        "name": "Магнит Прокрастинации",
        "code": "Mp",
        "title": "Повелитель Сроков",
        "dominant_behavior": "gravity_well",
        "color_primary": "#8B78C4",
        "color_secondary": "#EDE9FE",
        "flavor": "Притянул все дела на свете, кроме нужного.",
    },
    {
        "id": "artifact_cat_orrery",
        "name": "Вечный Котоход",
        "code": "Vk",
        "title": "Орбитальный Котовод",
        "dominant_behavior": "orbit",
        "color_primary": "#68B5AE",
        "color_secondary": "#CCFBF1",
        "flavor": "Кружится вокруг миски в ожидании чуда.",
    },
    {
        "id": "artifact_prod_detonator",
        "name": "Кнопка Хотфикса",
        "code": "Kh",
        "title": "Мастер Пятничных Релизов",
        "dominant_behavior": "unstable",
        "color_primary": "#E85A2A",
        "color_secondary": "#FEF08A",
        "flavor": "Нажал один раз — горит вся продакшн-ветка.",
    },
    {
        "id": "artifact_espresso_coil",
        "name": "Турбо-Кофеварка",
        "code": "Tk",
        "title": "Магистр Кофеина",
        "dominant_behavior": "chain_spark",
        "color_primary": "#C7749B",
        "color_secondary": "#FCE7F3",
        "flavor": "Выдаёт 220 вольт прямо в сонный мозг.",
    },
    {
        "id": "artifact_snooze_dome",
        "name": "Купол «Ещё 5 Минут»",
        "code": "Em",
        "title": "Хранитель Пледа",
        "dominant_behavior": "time_slow",
        "color_primary": "#6E80C4",
        "color_secondary": "#E0E7FF",
        "flavor": "Замедляет будильник и отменяет понедельники.",
    },
    {
        "id": "artifact_garlic_shield",
        "name": "Чесночный Барьер",
        "code": "Cb",
        "title": "Гений Личных Границ",
        "dominant_behavior": "repel",
        "color_primary": "#D66560",
        "color_secondary": "#FFE4E6",
        "flavor": "Отодвигает созвоны, спам и чужие советы.",
    },
    {
        "id": "artifact_golden_mug",
        "name": "Золотая Кружка",
        "code": "Zk",
        "title": "Легенда Офисной Кухни",
        "dominant_behavior": "neutral",
        "color_primary": "#DBA742",
        "color_secondary": "#FEF3C7",
        "flavor": "Её нельзя мыть: там вековая кофейная душа.",
    },
]


def build_seed_data() -> dict[str, Any]:
    """Assemble the full seed graph dictionary."""
    recipes: dict[str, str] = {}
    for a_id, b_id, cond, res_id in [*DEPTH1_RECIPES, *EXPANSION_RECIPES, *UNLOCK_RECIPES]:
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
    assert 260 <= len(recipes) <= 380, f"Recipe count must be 260..380, got {len(recipes)}"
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

    # 4. All 30 depth-1 starter combinations present
    for i, id_a in enumerate(STARTER_IDS):
        for id_b in STARTER_IDS[i:]:
            for cond in CONDITIONS:
                k = canonical_key(elements[id_a]["name"], elements[id_b]["name"], cond, synonyms)
                assert k in recipes, f"Missing starter depth-1 recipe: {k!r}"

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
    assert not unreachable, f"Unreachable orphan elements from starters: {unreachable}"

    # 6. All 6 active behaviors reachable in <= 2 steps
    for behavior in ACTIVE_BEHAVIORS:
        min_steps = min(
            (d for eid, d in depth.items() if elements[eid]["behavior"] == behavior),
            default=999,
        )
        assert min_steps <= 2, f"Active behavior {behavior!r} requires {min_steps} steps (> 2)"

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
