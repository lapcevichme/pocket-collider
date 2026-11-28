"""OpenRouter async client with strict JSON Schema output and quality/anti-dupe validator."""

from __future__ import annotations

import json
import logging
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
import jsonschema

from app.config import Settings
from app.fallback import hex_to_hsl
from app.models import Condition, ElementModel
from app.normalize import normalize_text

logger = logging.getLogger(__name__)

OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"

_CYRILLIC_RE = re.compile(r"[а-яА-ЯёЁ]")
_MIN_PRIMARY_LIGHTNESS = 0.45

_CONDITION_DESCRIPTIONS: dict[Condition, str] = {
    "gentle": "мягкое слияние (спокойная реакция, кристаллы, сплавы, газы, поля)",
    "impact": "кинетический удар на высокой скорости (сверхдавление, плазма, взрыв, молния)",
    "centrifuge": "центрифуга «Вихрь» (орбиты, гравитация, расслоение, вихревые структуры)",
}

_SYSTEM_PROMPT = (
    "Ты — квантово-алхимический реактор Pocket Collider. "
    "Объедини два входных элемента A и B с учётом физического режима столкновения и верни строго JSON по схеме.\n"
    "Правила:\n"
    "1) name: яркое русское название (1–2 слова, с заглавной буквы, 2–22 символа). "
    "ЗАПРЕЩЕНО использовать слово «Двойной»/«Двойная»/«Двойное» и ЗАПРЕЩЕНО повторять входные названия.\n"
    "2) id: ASCII snake_case (2–32 символа, ^[a-z0-9_]{2,32}$).\n"
    "3) code: 1–3 латинских символа в стиле таблицы Менделеева (^[A-Z][a-zA-Z0-9]{0,2}$).\n"
    "4) behavior: одно из [neutral, gravity_well, repel, orbit, unstable, chain_spark, time_slow]. "
    "Если оба входных элемента имеют активное (не neutral) поведение, результат ОБЯЗАН иметь активное (не neutral) поведение.\n"
    "5) color_primary и color_secondary: яркие #RRGGBB цвета, хорошо видимые на тёмном фоне (высокая яркость).\n"
    "6) mass (0.3..4.0), gravity_scale (-0.5..1.5), radius (целое 18..34).\n"
    "7) flavor: остроумная или научпоп-подпись на русском до 7 слов (максимум 64 символа)."
)


@dataclass(frozen=True)
class TokenUsage:
    """Token counts extracted from an OpenRouter response."""

    prompt_tokens: int
    completion_tokens: int
    total_tokens: int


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


def validate_llm_element(
    candidate: dict[str, Any],
    input_a_norm: str,
    input_b_norm: str,
    elem_a: ElementModel | None,
    elem_b: ElementModel | None,
    element_schema: dict[str, Any],
) -> tuple[ElementModel | None, str | None]:
    """Validate an LLM element dict against JSON Schema and domain quality rules."""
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

    if name_norm in (input_a_norm, input_b_norm):
        return None, "input_name_echo"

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
    """Async OpenRouter synthesis client reusing a shared httpx.AsyncClient."""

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
            "Синтезируй новый элемент:"
        )

    def _build_payload(
        self,
        a_label: str,
        b_label: str,
        condition: Condition,
        elem_a: ElementModel | None,
        elem_b: ElementModel | None,
    ) -> dict[str, Any]:
        models = [self.settings.openrouter_model]
        for fb in self.settings.openrouter_fallback_models:
            if fb and fb not in models:
                models.append(fb)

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
        if not self.settings.openrouter_api_key:
            return None, None

        payload = self._build_payload(a_label, b_label, condition, elem_a, elem_b)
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
                timeout=self.settings.llm_timeout_sec,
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
