"""Curated offline seed graph generator and strict validator for Pocket Collider.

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

STARTER_IDS = ["hydrogen", "carbon", "fire", "water"]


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
    "#60A5FA": "#5289C7",  # Enamel cobalt blue (Hydrogen, L=0.55)
    "#64748B": "#C4BEB0",  # Warm anodized stone-titanium (Carbon, L=0.73)
    "#718299": "#ABA598",  # Matte graphite pewter
    "#94A3B8": "#BEB8AA",  # Warm brushed aluminum
    "#CBD5E1": "#DDD7C9",  # Pale matte putty
    "#E2E8F0": "#EDE8DC",  # Silkscreen ivory
    "#F97316": "#E85A2A",  # Braun/TE vermilion orange (Fire, L=0.54)
    "#FB923C": "#E87A45",  # Warm signal terracotta
    "#0EA5E9": "#54A682",  # Matte sage-emerald enamel (Water, L=0.49)
    "#38BDF8": "#599EC0",  # Cerulean lab enamel (Diamond, L=0.55)
    "#7DD3FC": "#7BB4CC",  # Muted dusty sky
    "#67E8F9": "#68B5AE",  # Patina sea-glass
    "#34D399": "#54A682",  # Matte sage-emerald
    "#FACC15": "#D9A036",  # Braun ochre enamel (L=0.53)
    "#FBBF24": "#DBA742",  # Warm brass yellow
    "#F59E0B": "#D49232",  # Deep mustard ochre
    "#FDE047": "#E2BE5B",  # Soft lamp ochre
    "#FEF08A": "#EAD489",  # Warm parchment cream
    "#C084FC": "#8B78C4",  # Muted enamel plum-indigo (L=0.62)
    "#A78BFA": "#8270BD",  # Matte slate-indigo
    "#818CF8": "#6E80C4",  # Industrial ultramarine
    "#E879F9": "#C7749B",  # Dusty rose-enamel (no acid magenta)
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
    # --- 4 Starters ---
    el("hydrogen", "Водород", "H", "orb", "#60A5FA", "#DBEAFE", "neutral", 0.4, -0.35, 20, "Самый лёгкий газ во Вселенной."),
    el("carbon", "Уголь", "C", "hex", "#64748B", "#CBD5E1", "neutral", 1.8, 1.1, 22, "Твёрдая основа для графита и алмазов."),
    el("fire", "Огонь", "Ig", "star", "#F97316", "#FED7AA", "neutral", 0.5, -0.2, 21, "Сгусток жара, готовый к любой реакции."),
    el("water", "Вода", "Aq", "wave", "#0EA5E9", "#BAE6FD", "neutral", 1.2, 0.85, 22, "Текучая среда для смелых экспериментов."),

    # --- Depth 1 (30 distinct results from all 10 starter pairs x 3 conditions) ---
    el("nebula", "Туманность", "Nb", "wave", "#C084FC", "#F3E8FF", "neutral", 0.45, -0.3, 25, "Светящееся облако газа, колыбель будущих звёзд."),
    el("helium", "Гелий", "He", "orb", "#93C5FD", "#EFF6FF", "neutral", 0.4, -0.48, 19, "Благородный газ, поднимающийся выше всех."),
    el("protostar", "Протозвезда", "Ps", "core", "#FBBF24", "#FEF3C7", "gravity_well", 3.4, 0.35, 29, "Сжатый водород запускает собственную гравитацию."),
    el("graphite", "Графит", "Gr", "hex", "#718299", "#E2E8F0", "neutral", 2.1, 1.15, 23, "Слоистый углерод с металлическим блеском."),
    el("diamond", "Алмаз", "Dm", "crystal", "#38BDF8", "#E0F2FE", "neutral", 3.2, 1.3, 24, "Углерод, переживший экстремальное давление."),
    el("fullerene", "Фуллерен", "Fl", "ring", "#34D399", "#D1FAE5", "orbit", 1.0, 0.1, 22, "Углеродный мяч-каркас, обожающий орбиты."),
    el("light", "Свет", "Lt", "star", "#FEF08A", "#FFFFFF", "neutral", 0.3, -0.4, 19, "Чистый поток фотонов без дыма и пепла."),
    el("plasma", "Плазма", "Pl", "orb", "#E879F9", "#FAE8FF", "chain_spark", 0.8, 0.0, 23, "Ионизированный сгусток чистой энергии."),
    el("solar_flare", "Протуберанец", "Sf", "wave", "#FB923C", "#FFEDD5", "unstable", 1.4, -0.25, 25, "Огненная петля на грани солнечного выброса."),
    el("ocean", "Океан", "Oc", "wave", "#3B82F6", "#DBEAFE", "neutral", 2.6, 1.1, 28, "Глубокая толща воды с мощной инерцией."),
    el("ice", "Лёд", "Ic", "crystal", "#7DD3FC", "#F0F9FF", "neutral", 1.5, 0.9, 22, "Ударная кристаллизация мгновенно сковала воду."),
    el("cryo_ether", "Криоэфир", "Ce", "ring", "#22D3EE", "#CFFAFE", "time_slow", 0.9, 0.1, 24, "Холодное поле, гасящее лишнюю скорость."),
    el("electron", "Электрон", "El", "orb", "#2DD4BF", "#CCFBF1", "orbit", 0.45, 0.0, 19, "Неутомимый спутник тяжёлых ядер."),
    el("peroxide", "Перекись", "Px", "orb", "#FDA4AF", "#FFE4E6", "unstable", 1.1, 0.75, 20, "Шипит и распадается от лишней искры."),
    el("ion_mist", "Ионный туман", "Im", "wave", "#67E8F9", "#ECFEFF", "repel", 0.6, -0.2, 23, "Заряженная взвесь отталкивает соседние тела."),
    el("spark", "Искра", "Sk", "star", "#FDE047", "#FEF9C3", "chain_spark", 0.4, -0.1, 18, "Крошечный импульс, способный разжечь реакцию."),
    el("blast", "Взрыв", "Bl", "star", "#F87171", "#FEE2E2", "unstable", 1.2, 0.0, 24, "Гремучая смесь вспыхнула за долю секунды."),
    el("corona", "Корона", "Cr", "ring", "#FACC15", "#FEF9C3", "chain_spark", 0.9, -0.1, 23, "Раскалённый ореол стреляет разрядами."),
    el("methane", "Метан", "Mt", "orb", "#A7F3D0", "#ECFDF5", "neutral", 0.65, -0.3, 20, "Летучий углеводород из недр и туманностей."),
    el("carbide", "Карбид", "Kb", "hex", "#94A3B8", "#E2E8F0", "unstable", 2.2, 1.15, 22, "Резкий сплав, бурно кипящий от капли воды."),
    el("benzene", "Бензол", "Bz", "ring", "#C4B5FD", "#F5F3FF", "orbit", 1.1, 0.35, 21, "Идеальное кольцо из шести атомов углерода."),
    el("lava", "Лава", "Lv", "core", "#FB923C", "#FEF08A", "unstable", 2.5, 1.2, 26, "Кипящий расплав на грани детонации."),
    el("gunpowder", "Порох", "Gp", "hex", "#9CA3AF", "#F3F4F6", "unstable", 1.5, 1.0, 21, "Чёрная смесь, жаждущая ударной искры."),
    el("metal", "Металл", "Fe", "hex", "#CBD5E1", "#F8FAFC", "neutral", 3.0, 1.35, 24, "Плотный слиток, выплавленный в вихре."),
    el("oil", "Нефть", "Ol", "wave", "#818CF8", "#E0E7FF", "neutral", 1.0, 0.6, 22, "Вязкое чёрное золото, всплывающее в воде."),
    el("obsidian", "Обсидиан", "Ob", "crystal", "#A78BFA", "#EDE9FE", "neutral", 2.8, 1.25, 24, "Острое вулканическое стекло ударной закалки."),
    el("magnet", "Магнит", "Mg", "ring", "#FB7185", "#FFE4E6", "repel", 2.4, 1.0, 24, "Держит соседние частицы на дистанции."),
    el("steam", "Пар", "St", "wave", "#CBD5E1", "#F8FAFC", "neutral", 0.35, -0.45, 20, "Горячее облако, устремлённое вверх."),
    el("lightning", "Молния", "Ln", "star", "#FACC15", "#FEF9C3", "chain_spark", 0.6, -0.1, 21, "Разряд, перескакивающий по всей колбе."),
    el("geyser", "Гейзер", "Gs", "wave", "#38BDF8", "#E0F2FE", "repel", 1.4, 0.3, 24, "Пульсирующий выброс перегретого пара."),

    # --- Depth 2 & Depth 3: Astrophysics & Gravity ---
    el("gravity_core", "Грави-ядро", "Gv", "core", "#8B5CF6", "#DDD6FE", "gravity_well", 3.6, 0.5, 30, "Сверхплотный центр притяжения материи."),
    el("black_hole", "Чёрная дыра", "Bh", "core", "#A855F7", "#E9D5FF", "gravity_well", 4.0, 0.2, 32, "Горизонт событий прямо в твоей ладони."),
    el("supernova", "Сверхновая", "Sn", "star", "#F59E0B", "#FEF3C7", "unstable", 3.5, 0.0, 34, "Ослепительная вспышка в финале жизни звезды."),
    el("accretion_disk", "Аккреционный диск", "Ad", "ring", "#C084FC", "#F3E8FF", "gravity_well", 2.8, 0.1, 29, "Раскалённая воронка материи вокруг бездны."),
    el("neutron_star", "Нейтронная звезда", "Ns", "core", "#60A5FA", "#E0F2FE", "gravity_well", 3.9, 1.4, 24, "Чайная ложка весит миллионы тонн."),
    el("pulsar", "Пульсар", "Pu", "star", "#38BDF8", "#E0F2FE", "chain_spark", 3.1, 0.3, 25, "Космический маяк с бешеным ритмом."),
    el("white_dwarf", "Белый карлик", "Wd", "orb", "#E2E8F0", "#FFFFFF", "gravity_well", 3.3, 0.8, 22, "Остывающее сверхплотное сердце звезды."),
    el("quasar", "Квазар", "Qz", "star", "#E879F9", "#FAE8FF", "repel", 3.7, 0.0, 31, "Ослепительный джет пронзает всю колбу."),
    el("satellite", "Спутник", "Mn", "ring", "#A78BFA", "#EDE9FE", "orbit", 1.1, 0.2, 22, "Держит ровную орбиту вокруг центров массы."),
    el("asteroid", "Астероид", "As", "hex", "#94A3B8", "#E2E8F0", "orbit", 2.4, 0.9, 23, "Каменный странник в поисках гравитации."),
    el("comet", "Комета", "Cm", "wave", "#67E8F9", "#ECFEFF", "orbit", 1.2, 0.1, 22, "Ледяной хвост вспыхивает на виражах."),
    el("dark_matter", "Тёмная материя", "Dk", "core", "#7C3AED", "#C4B5FD", "gravity_well", 3.2, 0.0, 27, "Невидимый каркас, стягивающий галактики."),
    el("magnetar", "Магнетар", "Mr", "core", "#F472B6", "#FCE7F3", "repel", 3.5, 0.4, 26, "Экстремальное магнитное поле рвёт материю."),
    el("aurora", "Сияние", "Ar", "wave", "#34D399", "#D1FAE5", "orbit", 0.5, -0.35, 25, "Солнечный ветер танцует в магнитном поле."),

    # --- Depth 2 & Depth 3: Quantum, Time & Antimatter ---
    el("chrono_crystal", "Хронокристалл", "Xc", "crystal", "#818CF8", "#E0E7FF", "time_slow", 2.2, 0.6, 25, "Вязкий купол, замедляющий сам распад."),
    el("stasis_core", "Стазис-ядро", "Sc", "core", "#6366F1", "#E0E7FF", "time_slow", 2.9, 0.0, 28, "Замораживает хаос взрывов в янтаре времени."),
    el("time_loop", "Петля времени", "Tl", "ring", "#A5B4FC", "#EEF2FF", "time_slow", 1.4, -0.1, 24, "Любое движение здесь повторяет само себя."),
    el("absolute_zero", "Абсолютный ноль", "Az", "crystal", "#7DD3FC", "#F0F9FF", "time_slow", 1.8, 0.2, 24, "Предел холода, где замирают атомы."),
    el("antimatter", "Антиматерия", "Am", "star", "#F43F5E", "#FFE4E6", "repel", 0.7, -0.3, 22, "Отталкивает обычную материю силой поля."),
    el("positron", "Позитрон", "Po", "orb", "#FB7185", "#FFF1F2", "orbit", 0.45, -0.1, 19, "Зеркальный близнец электрона с плюсом."),
    el("gamma_burst", "Гамма-вспышка", "Gb", "star", "#FDE047", "#FEF9C3", "unstable", 1.5, 0.0, 27, "Жесточайший фотонный импульс во Вселенной."),
    el("photon", "Фотон", "Ph", "orb", "#FEF08A", "#FFFFFF", "orbit", 0.3, -0.4, 18, "Квант света без массы покоя."),
    el("quark", "Кварк", "Qk", "orb", "#EC4899", "#FCE7F3", "orbit", 0.5, 0.0, 18, "Фундаментальный кирпичик протонов и нейтронов."),
    el("neutron", "Нейтрон", "Nn", "orb", "#9CA3AF", "#F3F4F6", "neutral", 1.3, 0.5, 20, "Нейтральный ключ к цепному делению ядер."),
    el("proton", "Протон", "Pr", "core", "#EF4444", "#FEE2E2", "repel", 1.3, 0.4, 21, "Положительный заряд отталкивает собратьев."),
    el("tachyon", "Тахион", "Tc", "wave", "#C084FC", "#FAF5FF", "time_slow", 0.35, -0.45, 20, "Частица, бегущая быстрее самого света."),
    el("quantum_foam", "Квантовая пена", "Qf", "wave", "#93C5FD", "#EFF6FF", "time_slow", 0.7, 0.0, 23, "Кипящая ткань пространства на малом масштабе."),
    el("ether", "Эфир", "Et", "wave", "#5EEAD4", "#F0FDFA", "time_slow", 0.6, -0.25, 24, "Тонкая среда, гасящая суету столкновений."),

    # --- Depth 2 & Depth 3: Electricity, Energy & Radiation ---
    el("ball_lightning", "Шаровая молния", "Bm", "orb", "#38BDF8", "#E0F2FE", "chain_spark", 0.9, -0.1, 22, "Блуждающий сгусток плазмы со своим нравом."),
    el("laser", "Лазер", "Lz", "crystal", "#F43F5E", "#FFE4E6", "chain_spark", 0.8, 0.0, 21, "Когерентный луч бьёт точно в цель."),
    el("superconductor", "Сверхпроводник", "Sp", "ring", "#22D3EE", "#ECFEFF", "chain_spark", 2.0, 0.7, 23, "Ток без сопротивления в холодном кольце."),
    el("tesla_coil", "Катушка Теслы", "Ts", "core", "#818CF8", "#E0E7FF", "chain_spark", 2.3, 0.9, 25, "Мечет дуги молний по всей камере."),
    el("emp_pulse", "ЭМИ-импульс", "Em", "ring", "#A855F7", "#F3E8FF", "repel", 1.0, 0.0, 24, "Электромагнитная волна сносит всё вокруг."),
    el("uranium", "Уран", "Ur", "hex", "#9AE62E", "#ECFCCB", "unstable", 3.8, 1.45, 26, "Тяжёлый металл на пороге цепного деления."),
    el("plutonium", "Плутоний", "Pn", "core", "#4ADE80", "#DCFCE7", "unstable", 4.0, 1.5, 27, "Искусственный элемент с яростным распадом."),
    el("radium", "Радий", "Ra", "crystal", "#A3E635", "#F7FEE7", "chain_spark", 3.1, 1.25, 23, "Светится в темноте собственным распадом."),
    el("reactor", "Реактор", "Rx", "core", "#22C55E", "#DCFCE7", "gravity_well", 3.4, 1.1, 28, "Управляемый котёл атомной энергии."),
    el("tokamak", "Токамак", "Tk", "ring", "#F59E0B", "#FEF3C7", "orbit", 3.0, 0.7, 28, "Магнитный тор удерживает жар звезды."),
    el("ion_engine", "Ионный движок", "Ie", "ring", "#38BDF8", "#E0F2FE", "repel", 1.8, 0.3, 24, "Тихая реактивная тяга синей плазмы."),
    el("neon", "Неон", "Ne", "orb", "#FB7185", "#FFE4E6", "chain_spark", 0.7, -0.3, 20, "Инертный газ зажигается ярким разрядом."),

    # --- Depth 2 & Depth 3: Geology, Materials & Matter ---
    el("stone", "Камень", "Rk", "hex", "#94A3B8", "#E2E8F0", "neutral", 2.6, 1.2, 24, "Остывший осколок древней породы."),
    el("sand", "Песок", "Sd", "orb", "#FCD34D", "#FEF3C7", "neutral", 1.6, 1.0, 19, "Миллионы мелких зёрен кремния."),
    el("glass", "Стекло", "Gl", "crystal", "#BAE6FD", "#F8FAFC", "neutral", 1.9, 1.0, 22, "Расплавленный песок стал прозрачным щитом."),
    el("earth", "Земля", "Ea", "hex", "#C08457", "#FDE68A", "neutral", 2.2, 1.1, 24, "Плодородная почва из камня и воды."),
    el("crystal", "Кристалл", "Cs", "crystal", "#67E8F9", "#ECFEFF", "neutral", 2.3, 1.05, 24, "Идеальная решётка, выросшая в вихре."),
    el("quartz", "Кварц", "Qt", "crystal", "#E2E8F0", "#FFFFFF", "time_slow", 2.2, 1.05, 23, "Пьезокристалл отсчитывает точный ритм."),
    el("ruby", "Рубин", "Rb", "crystal", "#FB7185", "#FFE4E6", "repel", 2.7, 1.2, 23, "Алый корунд хранит вспышку лазера."),
    el("steel", "Сталь", "Sl", "hex", "#CBD5E1", "#F8FAFC", "neutral", 3.1, 1.3, 25, "Углерод закалил металл до прочности."),
    el("titanium", "Титан", "Ti", "hex", "#93C5FD", "#EFF6FF", "neutral", 2.9, 1.15, 25, "Лёгкий и невероятно стойкий сплав."),
    el("gold", "Золото", "Au", "hex", "#FACC15", "#FEF9C3", "neutral", 3.6, 1.4, 24, "Благородный металл, рождённый в сверхновой."),
    el("mercury", "Ртуть", "Hg", "orb", "#CBD5E1", "#F8FAFC", "orbit", 3.2, 1.3, 21, "Жидкий металл катится в идеальные капли."),
    el("graphene", "Графен", "Gn", "hex", "#60A5FA", "#DBEAFE", "chain_spark", 0.7, 0.0, 21, "Слой углерода толщиной в один атом."),
    el("nanotube", "Нанотрубка", "Tn", "ring", "#7DD3FC", "#E0F2FE", "repel", 0.8, 0.1, 21, "Свёрнутый графен крепче любой стали."),
    el("sulfur", "Сера", "Su", "hex", "#FDE047", "#FEF9C3", "unstable", 1.9, 1.0, 21, "Жёлтый порошок вулканов и огня."),
    el("phosphorus", "Фосфор", "Pf", "star", "#FCA5A5", "#FEE2E2", "unstable", 1.5, 0.9, 20, "Вспыхивает от малейшего трения."),

    # --- Depth 2 & Depth 3: Atmosphere, Cryo & Chemistry ---
    el("cloud", "Облако", "Cl", "wave", "#E2E8F0", "#FFFFFF", "neutral", 0.4, -0.35, 24, "Плывёт под потолком в ожидании грозы."),
    el("rain", "Дождь", "Rn", "wave", "#60A5FA", "#DBEAFE", "neutral", 0.9, 0.7, 21, "Капли проливаются вниз по стенкам колбы."),
    el("storm", "Шторм", "Sm", "wave", "#6366F1", "#E0E7FF", "chain_spark", 1.4, 0.1, 27, "Грозовой фронт рождает серию разрядов."),
    el("typhoon", "Тайфун", "Tp", "ring", "#38BDF8", "#E0F2FE", "orbit", 1.5, 0.0, 28, "Бешеный атмосферный вихрь в миниатюре."),
    el("snow", "Снег", "Sw", "star", "#E0F2FE", "#FFFFFF", "time_slow", 0.5, 0.25, 20, "Хрупкие звёздочки мягко замедляют падение."),
    el("dry_ice", "Сухой лёд", "Di", "crystal", "#BAE6FD", "#F8FAFC", "repel", 1.3, 0.6, 22, "Углекислый лёд отталкивает всё вокруг."),
    el("liquid_nitrogen", "Жидкий азот", "La", "wave", "#7DD3FC", "#E0F2FE", "time_slow", 1.1, 0.5, 23, "Мгновенная заморозка до минус двухсот."),
    el("oxygen", "Кислород", "Ox", "orb", "#38BDF8", "#E0F2FE", "neutral", 0.6, -0.15, 20, "Главный окислитель бурных реакций."),
    el("ozone", "Озон", "Oz", "ring", "#60A5FA", "#DBEAFE", "unstable", 0.8, -0.1, 21, "Тройной кислород пахнет недавней грозой."),
    el("acid", "Кислота", "Ac", "wave", "#A3E635", "#ECFCCB", "unstable", 1.3, 0.85, 22, "Едкий раствор разъедает любую оболочку."),
    el("nitro", "Нитроглицерин", "Ng", "hex", "#F87171", "#FEE2E2", "unstable", 1.6, 1.0, 22, "Взрывается от одного косого взгляда."),
    el("dynamite", "Динамит", "Dy", "hex", "#EF4444", "#FEE2E2", "unstable", 2.0, 1.1, 23, "Обузданный заряд для ударных прорывов."),

    # --- Depth 2 & Depth 3: Alchemy & Wonders ---
    el("prism", "Призма", "Pm", "crystal", "#F472B6", "#FDF2F8", "repel", 1.7, 0.8, 23, "Раскладывает белый луч на семь огней."),
    el("compass", "Компас", "Cp", "ring", "#FBBF24", "#FEF3C7", "orbit", 1.6, 0.8, 22, "Всегда находит направление магнитного поля."),
    el("catalyst", "Катализатор", "Ct", "crystal", "#2DD4BF", "#CCFBF1", "chain_spark", 1.5, 0.7, 22, "Ускоряет синтез, не сгорая сам."),
    el("mirror", "Зеркало", "Mi", "crystal", "#E2E8F0", "#FFFFFF", "repel", 1.8, 0.9, 23, "Отражает лучи и импульсы точно назад."),
    el("elixir", "Эликсир", "Ex", "orb", "#34D399", "#D1FAE5", "time_slow", 1.2, 0.5, 22, "Жидкое золото алхимиков продлевает жизнь."),
    el("philosopher_stone", "Философский камень", "Fk", "core", "#F59E0B", "#FEF3C7", "gravity_well", 3.5, 1.2, 29, "Венец алхимии притягивает чистую трансмутацию."),
    el("golem", "Голем", "Gm", "hex", "#A78BFA", "#EDE9FE", "neutral", 3.4, 1.35, 28, "Ожившая глина, заряженная искрой разума."),
]

ELEMENTS: dict[str, dict[str, Any]] = {}
for item in ELEMENTS_LIST:
    if item["id"] in ELEMENTS:
        raise ValueError(f"Duplicate element id: {item['id']}")
    ELEMENTS[item["id"]] = item


# 34 normalized Russian synonym lemmas -> canonical normalized element name
SYNONYMS: dict[str, str] = {
    "водяной пар": "пар",
    "магма": "лава",
    "огонек": "огонь",
    "пламя": "огонь",
    "жар": "огонь",
    "костер": "огонь",
    "углерод": "уголь",
    "сажа": "уголь",
    "ледышка": "лед",
    "айсберг": "лед",
    "бриллиант": "алмаз",
    "гроза": "молния",
    "разряд": "молния",
    "электричество": "молния",
    "гравитация": "грави-ядро",
    "гравиядро": "грави-ядро",
    "сингулярность": "черная дыра",
    "чёрная дыра": "черная дыра",  # Wait: key must be normalized without ё! Keep normalized below.
    "антивещество": "антиматерия",
    "нитро": "нитроглицерин",
    "жидкость": "вода",
    "железо": "металл",
    "слиток": "металл",
    "бензин": "нефть",
    "топливо": "нефть",
    "булыжник": "камень",
    "метеорит": "камень",
    "песчинка": "песок",
    "почва": "земля",
    "туча": "облако",
    "буря": "шторм",
    "ураган": "тайфун",
    "радиация": "уран",
    "замедление": "криоэфир",
    "хроно": "хронокристалл",
    "лампа": "свет",
}
# Fix normalization of synonym keys (replace ё->е cleanly)
SYNONYMS.pop("чёрная дыра", None)
SYNONYMS["дыра"] = "черная дыра"
SYNONYMS["фотончик"] = "фотон"


# All 30 hand-polished Depth 1 reactions (10 unordered starter pairs x 3 conditions)
DEPTH1_RECIPES: list[tuple[str, str, str, str]] = [
    # 1. Водород + Водород
    ("hydrogen", "hydrogen", "gentle", "nebula"),
    ("hydrogen", "hydrogen", "impact", "helium"),
    ("hydrogen", "hydrogen", "centrifuge", "protostar"),
    # 2. Уголь + Уголь
    ("carbon", "carbon", "gentle", "graphite"),
    ("carbon", "carbon", "impact", "diamond"),
    ("carbon", "carbon", "centrifuge", "fullerene"),
    # 3. Огонь + Огонь
    ("fire", "fire", "gentle", "light"),
    ("fire", "fire", "impact", "plasma"),
    ("fire", "fire", "centrifuge", "solar_flare"),
    # 4. Вода + Вода
    ("water", "water", "gentle", "ocean"),
    ("water", "water", "impact", "ice"),
    ("water", "water", "centrifuge", "cryo_ether"),
    # 5. Водород + Вода
    ("hydrogen", "water", "gentle", "electron"),
    ("hydrogen", "water", "impact", "peroxide"),
    ("hydrogen", "water", "centrifuge", "ion_mist"),
    # 6. Водород + Огонь
    ("hydrogen", "fire", "gentle", "spark"),
    ("hydrogen", "fire", "impact", "blast"),
    ("hydrogen", "fire", "centrifuge", "corona"),
    # 7. Водород + Уголь
    ("hydrogen", "carbon", "gentle", "methane"),
    ("hydrogen", "carbon", "impact", "carbide"),
    ("hydrogen", "carbon", "centrifuge", "benzene"),
    # 8. Огонь + Уголь
    ("fire", "carbon", "gentle", "lava"),
    ("fire", "carbon", "impact", "gunpowder"),
    ("fire", "carbon", "centrifuge", "metal"),
    # 9. Вода + Уголь
    ("water", "carbon", "gentle", "oil"),
    ("water", "carbon", "impact", "obsidian"),
    ("water", "carbon", "centrifuge", "magnet"),
    # 10. Вода + Огонь
    ("water", "fire", "gentle", "steam"),
    ("water", "fire", "impact", "lightning"),
    ("water", "fire", "centrifuge", "geyser"),
]


# 250 curated Depth 2 & Depth 3 recipes (total = 280 recipes)
EXPANSION_RECIPES: list[tuple[str, str, str, str]] = [
    # --- Astrophysics & Gravity (42 recipes) ---
    ("protostar", "carbon", "impact", "gravity_core"),
    ("protostar", "hydrogen", "centrifuge", "gravity_core"),
    ("protostar", "metal", "impact", "gravity_core"),
    ("diamond", "protostar", "gentle", "gravity_core"),
    ("nebula", "nebula", "centrifuge", "protostar"),
    ("nebula", "gravity_core", "gentle", "protostar"),
    ("gravity_core", "carbon", "impact", "black_hole"),
    ("gravity_core", "gravity_core", "impact", "black_hole"),
    ("protostar", "protostar", "impact", "black_hole"),
    ("black_hole", "fire", "impact", "supernova"),
    ("lava", "plasma", "centrifuge", "supernova"),
    ("protostar", "blast", "impact", "supernova"),
    ("solar_flare", "gravity_core", "impact", "supernova"),
    ("black_hole", "nebula", "centrifuge", "accretion_disk"),
    ("black_hole", "plasma", "gentle", "accretion_disk"),
    ("gravity_core", "lava", "centrifuge", "accretion_disk"),
    ("protostar", "metal", "centrifuge", "neutron_star"),
    ("supernova", "gravity_core", "gentle", "neutron_star"),
    ("diamond", "gravity_core", "impact", "neutron_star"),
    ("neutron_star", "lightning", "centrifuge", "pulsar"),
    ("neutron_star", "magnet", "gentle", "pulsar"),
    ("neutron_star", "plasma", "impact", "pulsar"),
    ("protostar", "ice", "gentle", "white_dwarf"),
    ("helium", "gravity_core", "impact", "white_dwarf"),
    ("supernova", "cryo_ether", "gentle", "white_dwarf"),
    ("black_hole", "corona", "impact", "quasar"),
    ("black_hole", "laser", "centrifuge", "quasar"),
    ("accretion_disk", "plasma", "impact", "quasar"),
    ("graphite", "electron", "gentle", "satellite"),
    ("diamond", "hydrogen", "centrifuge", "satellite"),
    ("metal", "electron", "centrifuge", "satellite"),
    ("metal", "gravity_core", "gentle", "satellite"),
    ("stone", "gravity_core", "gentle", "asteroid"),
    ("obsidian", "nebula", "centrifuge", "asteroid"),
    ("stone", "blast", "impact", "asteroid"),
    ("ice", "nebula", "centrifuge", "comet"),
    ("ice", "solar_flare", "gentle", "comet"),
    ("snow", "protostar", "gentle", "comet"),
    ("black_hole", "cryo_ether", "gentle", "dark_matter"),
    ("obsidian", "antimatter", "centrifuge", "dark_matter"),
    ("gravity_core", "ether", "gentle", "dark_matter"),
    ("neutron_star", "magnet", "impact", "magnetar"),
    ("magnet", "pulsar", "centrifuge", "magnetar"),
    ("ion_mist", "magnet", "gentle", "aurora"),
    ("corona", "ice", "gentle", "aurora"),
    ("solar_flare", "magnet", "gentle", "aurora"),

    # --- Quantum, Time & Antimatter (45 recipes) ---
    ("diamond", "water", "gentle", "chrono_crystal"),
    ("diamond", "cryo_ether", "gentle", "chrono_crystal"),
    ("quartz", "light", "centrifuge", "chrono_crystal"),
    ("chrono_crystal", "lava", "gentle", "stasis_core"),
    ("chrono_crystal", "gravity_core", "centrifuge", "stasis_core"),
    ("cryo_ether", "blast", "gentle", "stasis_core"),
    ("chrono_crystal", "electron", "centrifuge", "time_loop"),
    ("chrono_crystal", "chrono_crystal", "centrifuge", "time_loop"),
    ("benzene", "chrono_crystal", "gentle", "time_loop"),
    ("cryo_ether", "ice", "centrifuge", "absolute_zero"),
    ("liquid_nitrogen", "cryo_ether", "impact", "absolute_zero"),
    ("snow", "snow", "centrifuge", "absolute_zero"),
    ("water", "plasma", "impact", "antimatter"),
    ("magnet", "electron", "impact", "antimatter"),
    ("positron", "electron", "centrifuge", "antimatter"),
    ("electron", "antimatter", "gentle", "positron"),
    ("spark", "ice", "centrifuge", "positron"),
    ("light", "peroxide", "impact", "positron"),
    ("antimatter", "fire", "impact", "gamma_burst"),
    ("antimatter", "plasma", "impact", "gamma_burst"),
    ("supernova", "antimatter", "gentle", "gamma_burst"),
    ("light", "light", "gentle", "photon"),
    ("light", "electron", "impact", "photon"),
    ("spark", "light", "gentle", "photon"),
    ("hydrogen", "plasma", "impact", "quark"),
    ("proton", "electron", "impact", "quark"),
    ("photon", "gravity_core", "impact", "quark"),
    ("hydrogen", "obsidian", "impact", "neutron"),
    ("proton", "electron", "gentle", "neutron"),
    ("helium", "metal", "impact", "neutron"),
    ("hydrogen", "lightning", "impact", "proton"),
    ("plasma", "hydrogen", "gentle", "proton"),
    ("quark", "quark", "centrifuge", "proton"),
    ("light", "time_loop", "impact", "tachyon"),
    ("photon", "chrono_crystal", "impact", "tachyon"),
    ("antimatter", "photon", "centrifuge", "tachyon"),
    ("cryo_ether", "spark", "gentle", "quantum_foam"),
    ("quark", "water", "centrifuge", "quantum_foam"),
    ("ether", "electron", "impact", "quantum_foam"),
    ("nebula", "cryo_ether", "gentle", "ether"),
    ("steam", "light", "centrifuge", "ether"),
    ("helium", "cryo_ether", "gentle", "ether"),
    ("dark_matter", "photon", "gentle", "ether"),
    ("time_loop", "antimatter", "gentle", "stasis_core"),
    ("absolute_zero", "supernova", "gentle", "stasis_core"),

    # --- Electricity, Energy & Radiation (45 recipes) ---
    ("lightning", "plasma", "gentle", "ball_lightning"),
    ("lightning", "steam", "centrifuge", "ball_lightning"),
    ("spark", "plasma", "centrifuge", "ball_lightning"),
    ("light", "diamond", "impact", "laser"),
    ("photon", "ruby", "gentle", "laser"),
    ("light", "prism", "centrifuge", "laser"),
    ("metal", "cryo_ether", "gentle", "superconductor"),
    ("graphene", "ice", "centrifuge", "superconductor"),
    ("titanium", "liquid_nitrogen", "gentle", "superconductor"),
    ("metal", "lightning", "centrifuge", "tesla_coil"),
    ("magnet", "lightning", "gentle", "tesla_coil"),
    ("superconductor", "plasma", "gentle", "tesla_coil"),
    ("tesla_coil", "blast", "impact", "emp_pulse"),
    ("lightning", "magnet", "impact", "emp_pulse"),
    ("pulsar", "metal", "impact", "emp_pulse"),
    ("metal", "supernova", "impact", "uranium"),
    ("metal", "neutron", "impact", "uranium"),
    ("stone", "gamma_burst", "gentle", "uranium"),
    ("uranium", "neutron", "gentle", "plutonium"),
    ("uranium", "plasma", "impact", "plutonium"),
    ("uranium", "gravity_core", "centrifuge", "plutonium"),
    ("uranium", "light", "gentle", "radium"),
    ("stone", "uranium", "gentle", "radium"),
    ("quartz", "uranium", "impact", "radium"),
    ("uranium", "steel", "centrifuge", "reactor"),
    ("plutonium", "water", "gentle", "reactor"),
    ("uranium", "graphite", "gentle", "reactor"),
    ("plasma", "magnet", "centrifuge", "tokamak"),
    ("corona", "superconductor", "gentle", "tokamak"),
    ("plasma", "fullerene", "centrifuge", "tokamak"),
    ("ion_mist", "metal", "centrifuge", "ion_engine"),
    ("plasma", "titanium", "gentle", "ion_engine"),
    ("satellite", "ion_mist", "gentle", "ion_engine"),
    ("helium", "lightning", "gentle", "neon"),
    ("light", "helium", "centrifuge", "neon"),
    ("spark", "helium", "impact", "neon"),
    ("neon", "laser", "gentle", "plasma"),
    ("ball_lightning", "water", "impact", "lightning"),
    ("tesla_coil", "cloud", "gentle", "storm"),
    ("reactor", "cryo_ether", "gentle", "stasis_core"),
    ("plutonium", "plutonium", "impact", "supernova"),
    ("radium", "diamond", "gentle", "chrono_crystal"),
    ("tokamak", "hydrogen", "centrifuge", "helium"),
    ("ion_engine", "proton", "impact", "emp_pulse"),
    ("superconductor", "magnet", "centrifuge", "magnetar"),

    # --- Geology, Materials & Matter (58 recipes) ---
    ("lava", "water", "impact", "stone"),
    ("lava", "cryo_ether", "gentle", "stone"),
    ("lava", "ice", "gentle", "stone"),
    ("stone", "water", "impact", "sand"),
    ("stone", "geyser", "impact", "sand"),
    ("obsidian", "water", "impact", "sand"),
    ("sand", "fire", "gentle", "glass"),
    ("sand", "lightning", "impact", "glass"),
    ("sand", "lava", "gentle", "glass"),
    ("stone", "water", "gentle", "earth"),
    ("stone", "oil", "gentle", "earth"),
    ("sand", "ocean", "centrifuge", "earth"),
    ("earth", "water", "centrifuge", "crystal"),
    ("stone", "water", "centrifuge", "crystal"),
    ("glass", "ice", "centrifuge", "crystal"),
    ("sand", "crystal", "gentle", "quartz"),
    ("glass", "lightning", "gentle", "quartz"),
    ("stone", "crystal", "centrifuge", "quartz"),
    ("crystal", "fire", "impact", "ruby"),
    ("crystal", "lava", "gentle", "ruby"),
    ("diamond", "fire", "impact", "ruby"),
    ("metal", "carbon", "gentle", "steel"),
    ("metal", "graphite", "impact", "steel"),
    ("lava", "steel", "centrifuge", "titanium"),
    ("metal", "diamond", "centrifuge", "titanium"),
    ("metal", "asteroid", "impact", "titanium"),
    ("metal", "supernova", "gentle", "gold"),
    ("metal", "light", "centrifuge", "gold"),
    ("stone", "philosopher_stone", "gentle", "gold"),
    ("metal", "water", "gentle", "mercury"),
    ("metal", "cryo_ether", "impact", "mercury"),
    ("metal", "oil", "centrifuge", "mercury"),
    ("graphite", "lightning", "impact", "graphene"),
    ("graphite", "blast", "impact", "graphene"),
    ("graphite", "laser", "gentle", "graphene"),
    ("graphene", "graphene", "centrifuge", "nanotube"),
    ("fullerene", "graphene", "gentle", "nanotube"),
    ("carbon", "laser", "centrifuge", "nanotube"),
    ("lava", "steam", "gentle", "sulfur"),
    ("stone", "fire", "centrifuge", "sulfur"),
    ("geyser", "carbon", "gentle", "sulfur"),
    ("spark", "stone", "impact", "phosphorus"),
    ("gunpowder", "water", "gentle", "phosphorus"),
    ("lava", "peroxide", "gentle", "phosphorus"),
    ("water", "lava", "gentle", "steam"),
    ("lava", "ocean", "gentle", "stone"),
    ("water", "lava", "centrifuge", "obsidian"),
    ("obsidian", "fire", "centrifuge", "lava"),
    ("earth", "fire", "gentle", "lava"),
    ("sand", "carbon", "impact", "carbide"),
    ("steel", "magnet", "centrifuge", "compass"),
    ("titanium", "diamond", "gentle", "catalyst"),
    ("gold", "mercury", "gentle", "elixir"),
    ("quartz", "gold", "centrifuge", "chrono_crystal"),
    ("ruby", "gold", "impact", "philosopher_stone"),
    ("glass", "metal", "gentle", "mirror"),
    ("ice", "glass", "gentle", "mirror"),
    ("crystal", "light", "gentle", "prism"),
    ("glass", "light", "centrifuge", "prism"),

    # --- Atmosphere, Cryo & Chemistry (40 recipes) ---
    ("steam", "steam", "gentle", "cloud"),
    ("steam", "nebula", "gentle", "cloud"),
    ("steam", "ice", "gentle", "cloud"),
    ("cloud", "water", "gentle", "rain"),
    ("cloud", "ice", "gentle", "rain"),
    ("ocean", "steam", "gentle", "rain"),
    ("cloud", "lightning", "gentle", "storm"),
    ("cloud", "spark", "impact", "storm"),
    ("ocean", "lightning", "centrifuge", "storm"),
    ("storm", "storm", "centrifuge", "typhoon"),
    ("ocean", "geyser", "centrifuge", "typhoon"),
    ("steam", "fullerene", "centrifuge", "typhoon"),
    ("rain", "ice", "gentle", "snow"),
    ("cloud", "cryo_ether", "gentle", "snow"),
    ("steam", "cryo_ether", "gentle", "snow"),
    ("ice", "carbon", "centrifuge", "dry_ice"),
    ("ice", "methane", "impact", "dry_ice"),
    ("cryo_ether", "graphite", "gentle", "dry_ice"),
    ("ice", "electron", "centrifuge", "liquid_nitrogen"),
    ("cryo_ether", "water", "impact", "liquid_nitrogen"),
    ("dry_ice", "ocean", "centrifuge", "liquid_nitrogen"),
    ("water", "lightning", "gentle", "oxygen"),
    ("peroxide", "spark", "gentle", "oxygen"),
    ("ice", "light", "centrifuge", "oxygen"),
    ("oxygen", "lightning", "gentle", "ozone"),
    ("oxygen", "spark", "impact", "ozone"),
    ("oxygen", "corona", "gentle", "ozone"),
    ("sulfur", "water", "gentle", "acid"),
    ("rain", "sulfur", "gentle", "acid"),
    ("peroxide", "sulfur", "impact", "acid"),
    ("acid", "oil", "gentle", "nitro"),
    ("peroxide", "gunpowder", "gentle", "nitro"),
    ("methane", "acid", "impact", "nitro"),
    ("nitro", "earth", "gentle", "dynamite"),
    ("nitro", "sand", "gentle", "dynamite"),
    ("gunpowder", "oil", "centrifuge", "dynamite"),
    ("fire", "steam", "impact", "lightning"),
    ("oil", "fire", "impact", "blast"),
    ("methane", "oxygen", "impact", "blast"),
    ("benzene", "oxygen", "impact", "blast"),

    # --- Alchemy & Wonders (20 recipes) ---
    ("diamond", "light", "gentle", "prism"),
    ("glass", "aurora", "gentle", "prism"),
    ("metal", "magnet", "gentle", "compass"),
    ("magnet", "electron", "gentle", "compass"),
    ("magnet", "gold", "centrifuge", "compass"),
    ("gold", "acid", "gentle", "catalyst"),
    ("nanotube", "spark", "gentle", "catalyst"),
    ("quartz", "plasma", "gentle", "catalyst"),
    ("mercury", "glass", "gentle", "mirror"),
    ("steel", "light", "centrifuge", "mirror"),
    ("water", "gold", "gentle", "elixir"),
    ("cryo_ether", "gold", "gentle", "elixir"),
    ("oxygen", "gold", "centrifuge", "elixir"),
    ("elixir", "diamond", "centrifuge", "philosopher_stone"),
    ("catalyst", "gold", "impact", "philosopher_stone"),
    ("ruby", "elixir", "gentle", "philosopher_stone"),
    ("earth", "spark", "gentle", "golem"),
    ("earth", "lightning", "impact", "golem"),
    ("stone", "plasma", "gentle", "golem"),
    ("earth", "philosopher_stone", "gentle", "golem"),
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
        "result_id": "accretion_disk",
    },
    {
        "id": "wc_antimatter_impact",
        "match_a": {"id": "antimatter"},
        "match_b": {"any": True},
        "condition": "impact",
        "result_id": "gamma_burst",
    },
    {
        "id": "wc_time_slow_unstable_gentle",
        "match_a": {"behavior": "time_slow"},
        "match_b": {"behavior": "unstable"},
        "condition": "gentle",
        "result_id": "stasis_core",
    },
    {
        "id": "wc_gravity_centrifuge",
        "match_a": {"behavior": "gravity_well"},
        "match_b": {"any": True},
        "condition": "centrifuge",
        "result_id": "accretion_disk",
    },
    {
        "id": "wc_gravity_orbit_gentle",
        "match_a": {"behavior": "gravity_well"},
        "match_b": {"behavior": "orbit"},
        "condition": "gentle",
        "result_id": "satellite",
    },
    {
        "id": "wc_chain_spark_wave_impact",
        "match_a": {"behavior": "chain_spark"},
        "match_b": {"shape": "wave"},
        "condition": "impact",
        "result_id": "storm",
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
        "result_id": "aurora",
    },
    {
        "id": "wc_unstable_unstable_impact",
        "match_a": {"behavior": "unstable"},
        "match_b": {"behavior": "unstable"},
        "condition": "impact",
        "result_id": "supernova",
    },
    {
        "id": "wc_philosopher_stone_gentle",
        "match_a": {"id": "philosopher_stone"},
        "match_b": {"any": True},
        "condition": "gentle",
        "result_id": "elixir",
    },
    {
        "id": "wc_time_slow_ring_centrifuge",
        "match_a": {"behavior": "time_slow"},
        "match_b": {"shape": "ring"},
        "condition": "centrifuge",
        "result_id": "time_loop",
    },
    {
        "id": "wc_uranium_orb_impact",
        "match_a": {"id": "uranium"},
        "match_b": {"shape": "orb"},
        "condition": "impact",
        "result_id": "plutonium",
    },
    {
        "id": "wc_magnet_star_impact",
        "match_a": {"id": "magnet"},
        "match_b": {"shape": "star"},
        "condition": "impact",
        "result_id": "emp_pulse",
    },
]


QUESTS: list[dict[str, str]] = [
    {
        "id": "q1",
        "title": "Запусти орбиту",
        "hint": "Удержи тело на орбите вокруг грави-ядра",
        "type": "state_orbit",
    },
    {
        "id": "q2",
        "title": "Укроти распад",
        "hint": "Замедли нестабильный элемент куполом времени",
        "type": "state_time_slow_unstable",
    },
    {
        "id": "q3",
        "title": "Цепной импульс",
        "hint": "Передай искру и запусти ударный синтез",
        "type": "state_chain_impact",
    },
    {
        "id": "q4",
        "title": "Слияние в Вихре",
        "hint": "Включи Вихрь и слей пару в ядре",
        "type": "condition_centrifuge",
    },
]


SUPER_ARTIFACTS: list[dict[str, str]] = [
    {
        "id": "artifact_singularity_heart",
        "name": "Сердце Сингулярности",
        "code": "Sg",
        "title": "Сингулярный Алхимик",
        "dominant_behavior": "gravity_well",
        "color_primary": "#A855F7",
        "color_secondary": "#F3E8FF",
        "flavor": "Материя подчинилась твоей гравитации.",
    },
    {
        "id": "artifact_harmonic_orrery",
        "name": "Орбитальный Оракул",
        "code": "Or",
        "title": "Хранитель Орбит",
        "dominant_behavior": "orbit",
        "color_primary": "#2DD4BF",
        "color_secondary": "#CCFBF1",
        "flavor": "Ты выстроил идеальный танец небесных тел.",
    },
    {
        "id": "artifact_nova_catalyst",
        "name": "Катализатор Сверхновой",
        "code": "Nv",
        "title": "Повелитель Распада",
        "dominant_behavior": "unstable",
        "color_primary": "#F97316",
        "color_secondary": "#FEF08A",
        "flavor": "Хаос взрывов стал твоим источником энергии.",
    },
    {
        "id": "artifact_tesla_nexus",
        "name": "Нексус Теслы",
        "code": "Tx",
        "title": "Мастер Разряда",
        "dominant_behavior": "chain_spark",
        "color_primary": "#E879F9",
        "color_secondary": "#FAE8FF",
        "flavor": "Единая искра зажгла всю камеру коллайдера.",
    },
    {
        "id": "artifact_chrono_astrolabe",
        "name": "Хроно-Астролябия",
        "code": "Ca",
        "title": "Владыка Времени",
        "dominant_behavior": "time_slow",
        "color_primary": "#818CF8",
        "color_secondary": "#E0E7FF",
        "flavor": "Даже мгновение распада застыло в твоём куполе.",
    },
    {
        "id": "artifact_antimatter_aegis",
        "name": "Эгида Отторжения",
        "code": "Ae",
        "title": "Мастер Антиполей",
        "dominant_behavior": "repel",
        "color_primary": "#FB7185",
        "color_secondary": "#FFE4E6",
        "flavor": "Ни одна частица не нарушит твой барьер.",
    },
    {
        "id": "artifact_philosopher_core",
        "name": "Философский Камень",
        "code": "Pk",
        "title": "Великий Алхимик",
        "dominant_behavior": "neutral",
        "color_primary": "#FBBF24",
        "color_secondary": "#FEF3C7",
        "flavor": "Гармония базовых стихий в чистом равновесии.",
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
    assert 260 <= len(recipes) <= 300, f"Recipe count must be 260..300, got {len(recipes)}"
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

    # 5. BFS reachability from starters (100% of elements reachable via recipes)
    depth: dict[str, int] = {s: 0 for s in STARTER_IDS}
    queue: deque[str] = deque(STARTER_IDS)
    while queue:
        current = queue.popleft()
        # Check every pair (current, discovered) where both are already discovered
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
