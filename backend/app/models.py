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


class HealthResponse(BaseModel):
    """GET /api/v1/health response payload."""

    status: Literal["ok"] = "ok"
    cached_recipes: int
    llm_enabled: bool
