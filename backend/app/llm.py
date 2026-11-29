"""OpenRouter async client for comedy /react, /judge, and Vision /scan with strict JSON Schema."""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import jsonschema

from app.config import Settings
from app.fallback import hex_to_hsl, hsl_to_hex
from app.models import Condition, ElementBehavior, ElementModel, JudgeReactionTag
from app.normalize import normalize_text

logger = logging.getLogger(__name__)

OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"

_CYRILLIC_RE = re.compile(r"[а-яА-ЯёЁ]")
_MIN_PRIMARY_LIGHTNESS = 0.45

_CONDITION_DESCRIPTIONS: dict[Condition, str] = {
    "gentle": "мягкое слияние (мирный синтез, природа, напиток, быт, гармоничный гибрид)",
    "impact": "сильный удар на полной скорости (взрыв, катаклизм, экстрим, высокое давление, трансформация)",
    "centrifuge": "вихрь-центрифуга (раскрутка, орбиты, турбо-смесь, полёт фантазии, неожиданный микс)",
}

_SYSTEM_PROMPT = (
    "Ты — остроумный квантово-алхимический реактор Pocket Collider "
    "в стиле Teenage Engineering / Braun. "
    "Скрести два элемента A и B с учётом режима столкновения и верни строго JSON по схеме.\n"
    "Правила:\n"
    "1) name: РЕАЛЬНОЕ, существующее самостоятельное русское понятие, существительное, архетип или явление "
    "(1–2 слова, с заглавной буквы, 2–22 символа) из природы, науки, еды, культуры, истории, профессий, животных, мифологии, космоса, технологий или сленга "
    "(например: «Гроза», «Лава», «Дракон», «Пицца», «Воздухан», «Космонавт», «Эспрессо», «Робот»; "
    "Борщ + Кофе → Столовая, Взрыв + Взрыв → Сверхновая, Электричество + Волна → Радио, Человек + Воздух → Воздухан, Огонь + Воздух → Пожар).\n"
    "2) АНТИ-СКЛЕЙКА (строго как в Infinite Craft!): ЖЁСТКО ЗАПРЕЩЕНЫ искусственные склейки входов (слитно, через пробел или дефис), "
    "дешёвые гибриды и повтор слов/корней из входов "
    "(НЕ «Борщкофе», НЕ «Кофедым», НЕ «Взрыв На Взрыве», НЕ «Вольт-Волна», НЕ «Борщ-Фурия», НЕ «Мокрый Кранч», НЕ «Мокрый Бум», "
    "НЕ «Аквауглерод»/«Гидрокарбон», НЕ «Двойной ...» и не повтор входов).\n"
    "3) АНТИ-ПЕРЕКОС (строго!): опирайся на реальный смысл входов A и B. "
    "НИКОГДА не приплетай офис, айти, баги, дедлайны, кранч, выгорание, кофе или котов, если ни один из входов не связан с этой темой "
    "(например: Огонь + Воздух → Пожар/Дым, Земля + Вода → Глина/Болото). "
    "Остроумие и юмор раскрывай в flavor (<= 64 символов), не искажая логичное name.\n"
    "4) id: ASCII snake_case (2–32 символа, ^[a-z0-9_]{2,32}$).\n"
    "5) code: 1–3 латинских символа в стиле таблицы Менделеева (^[A-Z][a-zA-Z0-9]{0,2}$).\n"
    "6) behavior: одно из [neutral, gravity_well, repel, orbit, unstable, chain_spark, time_slow]. "
    "Если оба входных элемента имеют активное (не neutral) поведение, результат ОБЯЗАН иметь активное (не neutral) поведение.\n"
    "7) color_primary и color_secondary: сочные яркие #RRGGBB цвета (высокая яркость), отлично читаемые на тёмном корпусе #121210.\n"
    "8) mass (0.3..4.0), gravity_scale (-0.5..1.5), radius (целое 18..34).\n"
    "9) flavor: живая, остроумная однострочная подпись на русском (до 7 слов, строго <= 64 символов) для тоста на экране."
)

_JUDGE_SYSTEM_PROMPT = (
    "Ты — Квантовый Судья в игре Pocket Collider V6. "
    "Игрок сдал синтезированный элемент под безумный запрос заказчика. "
    "Оцени, насколько смешно, изобретательно или катастрофично это решает заказ, "
    "полностью отыгрывая выданную роль судьи, и верни строго JSON по схеме.\n"
    "Правила:\n"
    "1) score: целое 0..100 (не жадничай за смешные и изобретательные решения; "
    "за сырой стартер или дубль ставь 0..25).\n"
    "2) reaction_tag: одно из [genius, chaotic, disaster, meh].\n"
    "3) verdict: короткая, острая шутка-вердикт на русском (<= 140 символов) в голосе выбранной роли, "
    "без офисных штампов, если сам заказ не про офис.\n"
    "4) НЕ повторяй формулировки из прошлых вердиктов, если они переданы в запросе."
)

_SCAN_SYSTEM_PROMPT = (
    "Ты — Vision-сканер карманного квантового реактора Pocket Collider V6. "
    "Рассмотри реальный предмет на фото со стола/вокруг пользователя и преврати его в базовый игровой элемент, "
    "чтобы он затем логично скрещивался с другими элементами в реакторе.\n"
    "Верни строго JSON {detected_object, element} по схеме:\n"
    "1) detected_object: что именно на фото (1–3 слова по-русски, <= 64 символов).\n"
    "2) element.name: СТРОГО чистое, базовое русское существительное в именительном падеже "
    "(1–2 слова, с заглавной буквы, 2–22 символа) БЕЗ шуток, мемных эпитетов и украшательств! "
    "Примеры нормализации: одеяло/плед/футболка -> Ткань, ноутбук/макбук -> Ноутбук, "
    "кружка/чашка -> Кружка, растение/кактус/цветок -> Растение, "
    "лист/тетрадь/блокнот -> Бумага, ключ/ложка/монета -> Металл, "
    "наушники -> Наушники, зарядка/кабель -> Зарядка, клавиатура -> Клавиатура, пульт -> Пульт.\n"
    "3) element.flavor: ВЕСЬ юмор, сарказм и шутку про предмет переноси СТРОГО в flavor (по-русски, <= 64 символов)!\n"
    "4) Остальные поля element строго по схеме: ASCII id (snake_case, 2–32), code (1–3 латинских символа), "
    "подходящие shape и physics behavior, яркие цвета #RRGGBB под тёмный корпус #121210 (primary lightness >= 0.45), "
    "mass (0.3..4.0), gravity_scale (-0.5..1.5), radius (18..34)."
)

_JUDGE_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["score", "verdict", "reaction_tag"],
    "additionalProperties": False,
    "properties": {
        "score": {"type": "integer", "minimum": 0, "maximum": 100},
        "verdict": {"type": "string", "minLength": 4, "maxLength": 140},
        "reaction_tag": {
            "type": "string",
            "enum": ["genius", "chaotic", "disaster", "meh"],
        },
    },
}

_VALID_TAGS: frozenset[str] = frozenset({"genius", "chaotic", "disaster", "meh"})
_BANNED_FILLER_NAMES: frozenset[str] = frozenset(
    {"аквауглерод", "гидроуглерод", "гидрокарбон", "термоуглерод", "пироуглерод"}
)


@dataclass(frozen=True)
class JudgePersona:
    """Distinct Judge persona/mood for /judge prompt rotation."""

    id: str
    title: str
    voice_instruction: str


JUDGE_PERSONAS: tuple[JudgePersona, ...] = (
    JudgePersona(
        id="hot_chef",
        title="Вспыльчивый шеф-повар",
        voice_instruction=(
            "Реагируй как шеф на адской кухне: кричи про прожарку, сырые ингредиенты и вкус подачи, "
            "но бурно хвали дерзкое идеальное блюдо."
        ),
    ),
    JudgePersona(
        id="gost_inspector",
        title="Дотошный инспектор ГОСТ",
        voice_instruction=(
            "Говори как въедливый приборный ревизор: цепляйся к квантовым пломбам, параграфам допуска, "
            "погрешностям и инструкции по эксплуатации колбы."
        ),
    ),
    JudgePersona(
        id="scipop_host",
        title="Восторженный ведущий научпопа",
        voice_instruction=(
            "Комментируй как харизматичный ведущий экспериментального шоу: с азартом и юмором "
            "объясняй физику удачи или феерического взрыва."
        ),
    ),
    JudgePersona(
        id="sarcastic_cat",
        title="Саркастичный кот-критик",
        voice_instruction=(
            "Смотри на реактор с высоты шкафа с ленивым презрением: оценивай, достойно ли это "
            "внимания или хочется просто сбросить сферу лапой со стола."
        ),
    ),
    JudgePersona(
        id="drama_critic",
        title="Пафосный театральный критик",
        voice_instruction=(
            "Разбирай сдачу как громкую премьеру на сцене: драматургия, катарсис, крушение декораций "
            "или триумфальный выход на бис."
        ),
    ),
    JudgePersona(
        id="standup_comic",
        title="Ироничный стендап-комик",
        voice_instruction=(
            "Бей острыми бытовыми наблюдениями и панчлайнами, подкалывай игрока и заказчика "
            "так, будто весь зал реактора наблюдает за этим номером."
        ),
    ),
)


def select_judge_persona(
    order_id: str,
    element_name: str,
    attempt_number: int | None = None,
    mood_seed: int | None = None,
) -> JudgePersona:
    """Deterministically rotate through the 6 Judge personas using submission context."""
    base_key = f"{normalize_text(order_id)}|{normalize_text(element_name)}"
    digest = hashlib.sha256(base_key.encode("utf-8")).digest()
    base_idx = int.from_bytes(digest[:4], "big")
    attempt_offset = (attempt_number - 1) if attempt_number is not None else 0
    seed_offset = mood_seed if mood_seed is not None else 0
    idx = (base_idx + attempt_offset + seed_offset) % len(JUDGE_PERSONAS)
    return JUDGE_PERSONAS[idx]


def build_judge_user_prompt(
    order_id: str,
    order_text: str,
    element_name: str,
    behavior: ElementBehavior,
    flavor: str,
    condition: Condition | None = None,
    attempt_number: int | None = None,
    recent_verdicts: Sequence[str] | None = None,
    is_raw_starter: bool | None = None,
    is_duplicate: bool | None = None,
    mood_seed: int | None = None,
) -> str:
    """Assemble the /judge user prompt with rotated persona, strike context, and anti-repetition."""
    persona = select_judge_persona(
        order_id=order_id,
        element_name=element_name,
        attempt_number=attempt_number,
        mood_seed=mood_seed,
    )
    lines: list[str] = [
        f"Характер судьи: {persona.title} — {persona.voice_instruction}",
        f"Заказ ({order_id}): {order_text}",
        f"Сданный элемент: {element_name} (behavior={behavior})",
        f"Описание элемента: {flavor or 'нет'}",
        f"Режим синтеза: {condition or 'не указан'}",
    ]
    if attempt_number is not None:
        urgency = " (терпение на исходе!)" if attempt_number >= 3 else ""
        lines.append(f"Попытка по заказу: {attempt_number}{urgency}")
    if is_raw_starter:
        lines.append(
            "ВНИМАНИЕ: игрок подсунул сырой стартовый элемент без синтеза! "
            "Высмей лень, поставь низкий score (0–25) и тег disaster или meh."
        )
    if is_duplicate:
        lines.append(
            "ВНИМАНИЕ: игрок сдал дубликат уже проверенного в этом заказе элемента! "
            "Высмей повтор, поставь низкий score (0–25) и тег disaster или meh."
        )
    cleaned_recent = [v.strip() for v in (recent_verdicts or ()) if isinstance(v, str) and v.strip()]
    if cleaned_recent:
        lines.append("НЕ повторяй формулировки из прошлых вердиктов:")
        for prev in cleaned_recent:
            lines.append(f"- {prev}")
    lines.append("Вынеси вердикт:")
    return "\n".join(lines)


@dataclass(frozen=True)
class TokenUsage:
    """Token counts extracted from an OpenRouter response."""

    prompt_tokens: int
    completion_tokens: int
    total_tokens: int


@dataclass(frozen=True)
class JudgeLlmResult:
    """Validated judge verdict returned by OpenRouter."""

    score: int
    verdict: str
    reaction_tag: JudgeReactionTag


@dataclass(frozen=True)
class ScanLlmResult:
    """Validated Vision scan result returned by OpenRouter."""

    detected_object: str
    element: ElementModel


def load_element_schema(schema_path: Path) -> dict[str, Any]:
    """Load shared/element.schema.json from disk."""
    return json.loads(schema_path.read_text(encoding="utf-8"))


def build_response_format(element_schema: dict[str, Any]) -> dict[str, Any]:
    """Build OpenRouter strict json_schema response_format from shared/element.schema.json."""
    strict_schema = {
        k: v
        for k, v in element_schema.items()
        if k not in ("$schema", "$id")
    }
    return {
        "type": "json_schema",
        "json_schema": {
            "name": "pocket_collider_element",
            "strict": True,
            "schema": strict_schema,
        },
    }


def build_scan_response_format(element_schema: dict[str, Any]) -> dict[str, Any]:
    """Build OpenRouter strict json_schema response_format for Vision /scan."""
    strict_element = {
        k: v
        for k, v in element_schema.items()
        if k not in ("$schema", "$id")
    }
    scan_schema: dict[str, Any] = {
        "type": "object",
        "required": ["detected_object", "element"],
        "additionalProperties": False,
        "properties": {
            "detected_object": {
                "type": "string",
                "minLength": 2,
                "maxLength": 64,
            },
            "element": strict_element,
        },
    }
    return {
        "type": "json_schema",
        "json_schema": {
            "name": "pocket_collider_scan",
            "strict": True,
            "schema": scan_schema,
        },
    }


def _strip_code_fences(raw_text: str) -> str:
    text = raw_text.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()
    return text


def _dedupe_models(primary: str, fallbacks: tuple[str, ...]) -> list[str]:
    models = [primary] if primary else []
    for fb in fallbacks:
        if fb and fb not in models:
            models.append(fb)
    return models


def validate_llm_element(
    candidate: dict[str, Any],
    input_a_norm: str,
    input_b_norm: str,
    elem_a: ElementModel | None,
    elem_b: ElementModel | None,
    element_schema: dict[str, Any],
) -> tuple[ElementModel | None, str | None]:
    """Validate an LLM element dict against JSON Schema and V3 quality rules."""
    try:
        jsonschema.validate(instance=candidate, schema=element_schema)
        model = ElementModel.model_validate(candidate)
    except Exception as exc:
        return None, f"schema_error: {exc}"

    name_norm = normalize_text(model.name)
    if not _CYRILLIC_RE.search(model.name):
        return None, "missing_cyrillic_name"

    if name_norm.startswith(("двойной ", "двойная ", "двойное ")) or name_norm in (
        "двойной",
        "двойная",
        "двойное",
    ):
        return None, "banned_double_prefix"

    if name_norm in _BANNED_FILLER_NAMES:
        return None, "banned_dry_filler"

    if name_norm in (input_a_norm, input_b_norm):
        return None, "input_name_echo"

    compact_name = re.sub(r"[\s\-]+", "", name_norm)
    compact_a = re.sub(r"[\s\-]+", "", input_a_norm)
    compact_b = re.sub(r"[\s\-]+", "", input_b_norm)
    if compact_a and compact_b and compact_name in (
        compact_a + compact_b,
        compact_b + compact_a,
    ):
        return None, "banned_input_gluing"

    stems = [w[:4] for w in re.findall(r"[а-яa-z0-9]+", name_norm) if len(w) >= 4]
    if len(stems) >= 2 and len(stems) != len(set(stems)):
        return None, "banned_repeated_word"

    inputs_text = f"{input_a_norm} {input_b_norm}"
    if elem_a is not None:
        inputs_text += f" {normalize_text(elem_a.name)}"
    if elem_b is not None:
        inputs_text += f" {normalize_text(elem_b.name)}"
    if "кранч" in name_norm and "кранч" not in inputs_text and "дедлайн" not in inputs_text:
        return None, "banned_crunch_bias"

    if (elem_a and model.id == elem_a.id) or (elem_b and model.id == elem_b.id):
        return None, "input_id_echo"

    if (
        elem_a is not None
        and elem_b is not None
        and elem_a.behavior != "neutral"
        and elem_b.behavior != "neutral"
        and model.behavior == "neutral"
    ):
        return None, "active_behavior_collapsed_to_neutral"

    _, _, lightness = hex_to_hsl(model.color_primary)
    if lightness < _MIN_PRIMARY_LIGHTNESS:
        return None, f"color_too_dark ({model.color_primary}, L={lightness:.2f})"

    return model, None


class OpenRouterSynthClient:
    """Async OpenRouter client for /react, /judge, and Vision /scan."""

    def __init__(
        self,
        http_client: httpx.AsyncClient,
        settings: Settings,
        element_schema: dict[str, Any],
    ) -> None:
        self.http_client = http_client
        self.settings = settings
        self.element_schema = element_schema
        self.response_format = build_response_format(element_schema)
        self.scan_response_format = build_scan_response_format(element_schema)
        self.judge_response_format: dict[str, Any] = {
            "type": "json_schema",
            "json_schema": {
                "name": "pocket_collider_judge",
                "strict": True,
                "schema": _JUDGE_JSON_SCHEMA,
            },
        }

    def _build_user_prompt(
        self,
        a_label: str,
        b_label: str,
        condition: Condition,
        elem_a: ElementModel | None,
        elem_b: ElementModel | None,
    ) -> str:
        beh_a = elem_a.behavior if elem_a else "unknown"
        beh_b = elem_b.behavior if elem_b else "unknown"
        return (
            f"A: {a_label} (behavior={beh_a})\n"
            f"B: {b_label} (behavior={beh_b})\n"
            f"Режим: {condition} — {_CONDITION_DESCRIPTIONS[condition]}\n"
            "Синтезируй логичный, яркий и живой элемент:"
        )

    def _build_payload(
        self,
        a_label: str,
        b_label: str,
        condition: Condition,
        elem_a: ElementModel | None,
        elem_b: ElementModel | None,
    ) -> dict[str, Any]:
        models = _dedupe_models(
            self.settings.openrouter_model,
            self.settings.openrouter_fallback_models,
        )
        payload: dict[str, Any] = {
            "model": self.settings.openrouter_model,
            "messages": [
                {"role": "system", "content": _SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": self._build_user_prompt(
                        a_label, b_label, condition, elem_a, elem_b
                    ),
                },
            ],
            "temperature": self.settings.llm_temperature,
            "max_tokens": self.settings.llm_max_tokens,
            "reasoning": {"enabled": False},
            "provider": {"require_parameters": True, "allow_fallbacks": True},
            "response_format": self.response_format,
        }
        if len(models) > 1:
            payload["models"] = models
        return payload

    async def _post_openrouter(
        self,
        payload: dict[str, Any],
        timeout_sec: float,
    ) -> tuple[dict[str, Any] | None, TokenUsage | None]:
        """Send an OpenRouter chat completion request and parse JSON object content."""
        if not self.settings.openrouter_api_key:
            return None, None

        headers = {
            "Authorization": f"Bearer {self.settings.openrouter_api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": self.settings.openrouter_http_referer,
            "X-OpenRouter-Title": self.settings.openrouter_app_title,
        }

        try:
            response = await self.http_client.post(
                OPENROUTER_CHAT_URL,
                json=payload,
                headers=headers,
                timeout=timeout_sec,
            )
        except httpx.HTTPError as exc:
            logger.warning("OpenRouter HTTP error: %s", exc)
            return None, None

        if response.status_code != 200:
            logger.warning(
                "OpenRouter returned status %s: %s",
                response.status_code,
                response.text[:240],
            )
            return None, None

        try:
            body = response.json()
        except ValueError as exc:
            logger.warning("OpenRouter non-JSON response: %s", exc)
            return None, None

        if isinstance(body, dict) and "error" in body:
            logger.warning("OpenRouter JSON error payload: %s", body["error"])
            return None, None

        usage_raw = body.get("usage") if isinstance(body, dict) else None
        usage: TokenUsage | None = None
        if isinstance(usage_raw, dict):
            prompt_t = int(usage_raw.get("prompt_tokens") or 0)
            completion_t = int(usage_raw.get("completion_tokens") or 0)
            total_t = int(usage_raw.get("total_tokens") or (prompt_t + completion_t))
            usage = TokenUsage(
                prompt_tokens=prompt_t,
                completion_tokens=completion_t,
                total_tokens=total_t,
            )

        try:
            content = body["choices"][0]["message"]["content"]
            if isinstance(content, list):
                content = "".join(
                    part.get("text", "")
                    for part in content
                    if isinstance(part, dict)
                )
            parsed = json.loads(_strip_code_fences(str(content)))
        except (KeyError, IndexError, TypeError, ValueError) as exc:
            logger.warning("Failed to parse OpenRouter completion content: %s", exc)
            return None, usage

        if not isinstance(parsed, dict):
            logger.warning("OpenRouter content is not a JSON object")
            return None, usage

        return parsed, usage

    async def synthesize(
        self,
        a_label: str,
        b_label: str,
        input_a_norm: str,
        input_b_norm: str,
        condition: Condition,
        elem_a: ElementModel | None,
        elem_b: ElementModel | None,
    ) -> tuple[ElementModel | None, TokenUsage | None]:
        """Call OpenRouter and validate the generated element; returns (None, usage) on any error."""
        payload = self._build_payload(a_label, b_label, condition, elem_a, elem_b)
        parsed, usage = await self._post_openrouter(payload, self.settings.llm_timeout_sec)
        if parsed is None:
            return None, usage

        model, reject_reason = validate_llm_element(
            parsed,
            input_a_norm=input_a_norm,
            input_b_norm=input_b_norm,
            elem_a=elem_a,
            elem_b=elem_b,
            element_schema=self.element_schema,
        )
        if model is None:
            logger.info("LLM element rejected (%s): %s", reject_reason, parsed.get("name"))
            return None, usage

        return model, usage

    async def judge_order(
        self,
        order_id: str,
        order_text: str,
        element_name: str,
        behavior: ElementBehavior,
        flavor: str,
        condition: Condition | None = None,
        attempt_number: int | None = None,
        recent_verdicts: Sequence[str] | None = None,
        is_raw_starter: bool | None = None,
        is_duplicate: bool | None = None,
        mood_seed: int | None = None,
    ) -> tuple[JudgeLlmResult | None, TokenUsage | None]:
        """Call OpenRouter to roast/score a Quantum Order submission."""
        models = _dedupe_models(
            self.settings.openrouter_model,
            self.settings.openrouter_fallback_models,
        )
        user_prompt = build_judge_user_prompt(
            order_id=order_id,
            order_text=order_text,
            element_name=element_name,
            behavior=behavior,
            flavor=flavor,
            condition=condition,
            attempt_number=attempt_number,
            recent_verdicts=recent_verdicts,
            is_raw_starter=is_raw_starter,
            is_duplicate=is_duplicate,
            mood_seed=mood_seed,
        )
        payload: dict[str, Any] = {
            "model": self.settings.openrouter_model,
            "messages": [
                {"role": "system", "content": _JUDGE_SYSTEM_PROMPT},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": max(0.7, self.settings.llm_temperature),
            "max_tokens": 180,
            "reasoning": {"enabled": False},
            "provider": {"require_parameters": True, "allow_fallbacks": True},
            "response_format": self.judge_response_format,
        }
        if len(models) > 1:
            payload["models"] = models

        parsed, usage = await self._post_openrouter(payload, self.settings.llm_timeout_sec)
        if parsed is None:
            return None, usage

        try:
            jsonschema.validate(instance=parsed, schema=_JUDGE_JSON_SCHEMA)
            score = int(parsed["score"])
            verdict = str(parsed["verdict"]).strip()
            reaction_tag = str(parsed["reaction_tag"])
        except Exception as exc:
            logger.info("Judge LLM output rejected: %s", exc)
            return None, usage

        if reaction_tag not in _VALID_TAGS or not _CYRILLIC_RE.search(verdict):
            return None, usage

        return (
            JudgeLlmResult(
                score=max(0, min(100, score)),
                verdict=verdict[:140],
                reaction_tag=reaction_tag,  # type: ignore[arg-type]
            ),
            usage,
        )

    async def scan_photo(
        self,
        image_bytes: bytes,
        mime_type: str = "image/jpeg",
    ) -> tuple[ScanLlmResult | None, TokenUsage | None]:
        """Call OpenRouter Vision LLM to convert a desk photo into a valid ElementModel."""
        models = _dedupe_models(
            self.settings.openrouter_vision_model,
            self.settings.openrouter_vision_fallback_models,
        )
        b64 = base64.b64encode(image_bytes).decode("ascii")
        payload: dict[str, Any] = {
            "model": self.settings.openrouter_vision_model,
            "messages": [
                {"role": "system", "content": _SCAN_SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": "Определи главный предмет на фото и преврати его в элемент реактора:",
                        },
                        {
                            "type": "image_url",
                            "image_url": {"url": f"data:{mime_type};base64,{b64}"},
                        },
                    ],
                },
            ],
            "temperature": self.settings.llm_temperature,
            "max_tokens": 240,
            "reasoning": {"enabled": False},
            "provider": {"require_parameters": True, "allow_fallbacks": True},
            "response_format": self.scan_response_format,
        }
        if len(models) > 1:
            payload["models"] = models

        parsed, usage = await self._post_openrouter(payload, self.settings.vision_timeout_sec)
        if parsed is None:
            return None, usage

        detected_raw = parsed.get("detected_object")
        elem_raw = parsed.get("element")
        if not isinstance(detected_raw, str) or not isinstance(elem_raw, dict):
            return None, usage

        detected = " ".join(detected_raw.strip().split())[:64]
        if len(detected) < 2:
            return None, usage

        try:
            jsonschema.validate(instance=elem_raw, schema=self.element_schema)
            elem = ElementModel.model_validate(elem_raw)
        except Exception as exc:
            logger.info("Vision LLM element rejected by schema: %s", exc)
            return None, usage

        if not _CYRILLIC_RE.search(elem.name):
            return None, usage

        h, s, lightness = hex_to_hsl(elem.color_primary)
        if lightness < _MIN_PRIMARY_LIGHTNESS:
            bright_primary = hsl_to_hex(h, max(0.55, s), 0.56)
            elem = elem.model_copy(update={"color_primary": bright_primary})

        return ScanLlmResult(detected_object=detected, element=elem), usage
