"""Pydantic v2 models synchronized with shared/element.schema.json and docs/CONTRACTS.md."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ElementShape = Literal["orb", "hex", "crystal", "ring", "star", "core", "wave"]
ElementBehavior = Literal[
    "neutral",
    "gravity_well",
    "repel",
    "orbit",
    "unstable",
    "chain_spark",
    "time_slow",
]
Condition = Literal["gentle", "impact", "centrifuge"]
ResponseSource = Literal["cache", "llm", "server_fallback"]
JudgeReactionTag = Literal["genius", "chaotic", "disaster", "meh"]
JudgeSource = Literal["llm", "server_fallback"]
ScanSource = Literal["vision_llm", "server_fallback"]


class ElementModel(BaseModel):
    """Canonical element definition matching shared/element.schema.json."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., pattern=r"^[a-z0-9_]{2,32}$")
    name: str = Field(..., min_length=2, max_length=22)
    code: str = Field(..., pattern=r"^[A-Z][a-zA-Z0-9]{0,2}$")
    shape: ElementShape
    color_primary: str = Field(..., pattern=r"^#[0-9A-Fa-f]{6}$")
    color_secondary: str = Field(..., pattern=r"^#[0-9A-Fa-f]{6}$")
    behavior: ElementBehavior
    mass: float = Field(..., ge=0.3, le=4.0)
    gravity_scale: float = Field(..., ge=-0.5, le=1.5)
    radius: int = Field(..., ge=18, le=34)
    flavor: str = Field(..., max_length=64)


class ReactRequest(BaseModel):
    """POST /api/v1/react payload."""

    model_config = ConfigDict(extra="ignore")

    a: str = Field(..., min_length=1, max_length=32)
    b: str = Field(..., min_length=1, max_length=32)
    condition: Condition
    lang: str = Field(default="ru", min_length=2, max_length=8)

    @field_validator("a", "b")
    @classmethod
    def _strip_non_empty(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Element input must not be empty")
        return stripped


class ReactResponse(BaseModel):
    """POST /api/v1/react response payload."""

    key: str
    element: ElementModel
    is_first_discovery: bool
    cached: bool
    source: ResponseSource


class JudgeElementInput(BaseModel):
    """Element summary submitted to POST /api/v1/judge."""

    model_config = ConfigDict(extra="ignore")

    id: str | None = Field(default=None, max_length=64)
    name: str = Field(..., min_length=1, max_length=64)
    code: str | None = Field(default=None, max_length=8)
    behavior: ElementBehavior = "neutral"
    flavor: str = Field(default="", max_length=128)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Element name must not be empty")
        return stripped


class JudgeRequest(BaseModel):
    """POST /api/v1/judge payload."""

    model_config = ConfigDict(extra="ignore")

    order_id: str = Field(..., min_length=1, max_length=64)
    order_text: str = Field(..., min_length=1, max_length=240)
    element: JudgeElementInput
    condition: Condition | None = None
    lang: str = Field(default="ru", min_length=2, max_length=8)
    attempt_number: int | None = Field(default=None, ge=1, le=20)
    recent_verdicts: list[str] = Field(default_factory=list, max_length=5)
    is_raw_starter: bool | None = None
    is_duplicate: bool | None = None
    mood_seed: int | None = None

    @field_validator("order_id", "order_text")
    @classmethod
    def _strip_order_fields(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Order field must not be empty")
        return stripped

    @field_validator("recent_verdicts", mode="before")
    @classmethod
    def _coerce_recent_verdicts(cls, value: object) -> object:
        if value is None:
            return []
        return value

    @field_validator("recent_verdicts")
    @classmethod
    def _clean_recent_verdicts(cls, value: list[str]) -> list[str]:
        return [
            item.strip()[:200]
            for item in value
            if isinstance(item, str) and item.strip()
        ]


class JudgeResponse(BaseModel):
    """POST /api/v1/judge response payload."""

    score: int = Field(..., ge=0, le=100)
    verdict: str = Field(..., min_length=1, max_length=140)
    reaction_tag: JudgeReactionTag
    resonance_bonus: int = Field(..., ge=5, le=25)
    source: JudgeSource


class ScanJsonRequest(BaseModel):
    """JSON variant of POST /api/v1/scan payload."""

    model_config = ConfigDict(extra="ignore")

    image_base64: str = Field(..., min_length=1)
    mime_type: str = Field(default="image/jpeg", max_length=64)


class ScanResponse(BaseModel):
    """POST /api/v1/scan response payload."""

    element: ElementModel
    detected_object: str = Field(..., min_length=1, max_length=64)
    source: ScanSource


class HealthResponse(BaseModel):
    """GET /api/v1/health response payload."""

    status: Literal["ok"] = "ok"
    cached_recipes: int
    llm_enabled: bool
    vision_enabled: bool = True
    api_version: str = "v3"
