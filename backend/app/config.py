"""Environment-backed configuration for the Pocket Collider backend."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent


def _load_dotenv_if_present(env_path: Path) -> None:
    """Populate missing os.environ keys from a local .env file without overwriting."""
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


def _resolve_path(raw: str) -> Path:
    """Resolve relative paths against the backend/ directory."""
    path = Path(raw)
    if path.is_absolute():
        return path
    return (BACKEND_ROOT / path).resolve()


def _parse_csv(raw: str) -> tuple[str, ...]:
    """Split a comma-separated env string into non-empty stripped items."""
    return tuple(item.strip() for item in raw.split(",") if item.strip())


@dataclass(frozen=True)
class Settings:
    """Immutable runtime configuration loaded from environment variables."""

    openrouter_api_key: str
    openrouter_model: str
    openrouter_fallback_models: tuple[str, ...]
    openrouter_vision_model: str
    openrouter_vision_fallback_models: tuple[str, ...]
    openrouter_http_referer: str
    openrouter_app_title: str
    db_path: Path
    seed_graph_path: Path
    element_schema_path: Path
    rate_limit_per_min: int
    daily_token_budget: int
    llm_timeout_sec: float
    vision_timeout_sec: float
    llm_max_tokens: int
    llm_temperature: float
    cache_namespace: str
    cors_allow_origins: tuple[str, ...]


def load_settings() -> Settings:
    """Load backend settings from process environment and optional backend/.env."""
    _load_dotenv_if_present(BACKEND_ROOT / ".env")

    cors_raw = os.getenv("CORS_ALLOW_ORIGINS", "*").strip()
    cors_origins = ("*",) if cors_raw == "*" else _parse_csv(cors_raw)

    return Settings(
        openrouter_api_key=os.getenv("OPENROUTER_API_KEY", "").strip(),
        openrouter_model=os.getenv(
            "OPENROUTER_MODEL", "deepseek/deepseek-v4.1-flash"
        ).strip(),
        openrouter_fallback_models=_parse_csv(
            os.getenv(
                "OPENROUTER_FALLBACK_MODELS",
                "deepseek/deepseek-v4.1-flash-1017,google/gemini-3.1-flash-lite",
            )
        ),
        openrouter_vision_model=os.getenv(
            "OPENROUTER_VISION_MODEL", "google/gemini-3.1-flash-lite"
        ).strip(),
        openrouter_vision_fallback_models=_parse_csv(
            os.getenv(
                "OPENROUTER_VISION_FALLBACK_MODELS",
                "deepseek/deepseek-v4.1-flash",
            )
        ),
        openrouter_http_referer=os.getenv(
            "OPENROUTER_HTTP_REFERER", "https://pocket-collider.local"
        ).strip(),
        openrouter_app_title=os.getenv(
            "OPENROUTER_APP_TITLE", "Pocket Collider"
        ).strip(),
        db_path=_resolve_path(os.getenv("DB_PATH", "data/collider.db")),
        seed_graph_path=_resolve_path(
            os.getenv("SEED_GRAPH_PATH", "../app/data/seed_graph.json")
        ),
        element_schema_path=_resolve_path(
            os.getenv("ELEMENT_SCHEMA_PATH", "../shared/element.schema.json")
        ),
        rate_limit_per_min=max(1, int(os.getenv("RATE_LIMIT_PER_MIN", "30"))),
        daily_token_budget=max(0, int(os.getenv("DAILY_TOKEN_BUDGET", "200000"))),
        llm_timeout_sec=max(0.5, float(os.getenv("LLM_TIMEOUT_SEC", "3.5"))),
        vision_timeout_sec=max(1.0, float(os.getenv("VISION_TIMEOUT_SEC", "7.5"))),
        llm_max_tokens=max(64, int(os.getenv("LLM_MAX_TOKENS", "160"))),
        llm_temperature=float(os.getenv("LLM_TEMPERATURE", "0.7")),
        cache_namespace=os.getenv("CACHE_NAMESPACE", "v3").strip() or "v3",
        cors_allow_origins=cors_origins or ("*",),
    )
