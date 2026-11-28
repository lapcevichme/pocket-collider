"""FastAPI entrypoint for the Pocket Collider synthesis service."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import AsyncIterator

import httpx
from fastapi import FastAPI, Header, Request
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, load_settings
from app.db import ColliderDB
from app.fallback import generate_fallback_element
from app.llm import OpenRouterSynthClient, load_element_schema
from app.models import HealthResponse, ReactRequest, ReactResponse
from app.normalize import canonical_pair_key, normalize_lemma
from app.rate_limit import DailyBudgetGuard, TokenBucketRateLimiter


def _extract_client_ip(request: Request) -> str:
    """Extract client IP, honoring reverse-proxy headers from Caddy."""
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first_hop = forwarded.split(",")[0].strip()
        if first_hop:
            return first_hop
    return request.client.host if request.client else "unknown"


def create_app(
    settings: Settings | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> FastAPI:
    """Construct the configured FastAPI application with lifespan-managed resources."""
    cfg = settings or load_settings()
    element_schema = load_element_schema(cfg.element_schema_path)

    @asynccontextmanager
    async def lifespan(fastapi_app: FastAPI) -> AsyncIterator[None]:
        db = ColliderDB(cfg.db_path)
        db.init_schema()
        db.seed_from_json(cfg.seed_graph_path)

        owns_client = http_client is None
        client = http_client or httpx.AsyncClient(
            timeout=httpx.Timeout(cfg.llm_timeout_sec + 1.0, connect=2.0),
            limits=httpx.Limits(max_connections=32, max_keepalive_connections=16),
        )

        fastapi_app.state.settings = cfg
        fastapi_app.state.db = db
        fastapi_app.state.http_client = client
        fastapi_app.state.rate_limiter = TokenBucketRateLimiter(
            capacity=cfg.rate_limit_per_min,
            window_seconds=60.0,
        )
        fastapi_app.state.budget_guard = DailyBudgetGuard(
            db=db,
            daily_token_budget=cfg.daily_token_budget,
        )
        fastapi_app.state.llm_client = OpenRouterSynthClient(
            http_client=client,
            settings=cfg,
            element_schema=element_schema,
        )
        try:
            yield
        finally:
            if owns_client:
                await client.aclose()
            db.close()

    fastapi_app = FastAPI(
        title="Pocket Collider Synthesis API",
        version="0.1.0",
        lifespan=lifespan,
    )

    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_allow_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "X-Client-Id"],
    )

    @fastapi_app.get("/api/v1/health", response_model=HealthResponse)
    async def health(request: Request) -> HealthResponse:
        db: ColliderDB = request.app.state.db
        app_cfg: Settings = request.app.state.settings
        return HealthResponse(
            status="ok",
            cached_recipes=db.count_recipes(),
            llm_enabled=bool(app_cfg.openrouter_api_key),
        )

    @fastapi_app.post("/api/v1/react", response_model=ReactResponse)
    async def react(
        body: ReactRequest,
        request: Request,
        x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
    ) -> ReactResponse:
        db: ColliderDB = request.app.state.db
        app_cfg: Settings = request.app.state.settings
        rate_limiter: TokenBucketRateLimiter = request.app.state.rate_limiter
        budget_guard: DailyBudgetGuard = request.app.state.budget_guard
        llm_client: OpenRouterSynthClient = request.app.state.llm_client

        norm_a = normalize_lemma(body.a, synonyms=db.synonyms, id_to_name=db.id_to_name)
        norm_b = normalize_lemma(body.b, synonyms=db.synonyms, id_to_name=db.id_to_name)
        key = canonical_pair_key(
            body.a,
            body.b,
            body.condition,
            synonyms=db.synonyms,
            id_to_name=db.id_to_name,
        )

        # Tier 2: SQLite WAL cache hit (never consumes LLM rate-limit or token budget).
        cached_element = db.get_recipe(key)
        if cached_element is not None:
            return ReactResponse(
                key=key,
                element=cached_element,
                is_first_discovery=False,
                cached=True,
                source="cache",
            )

        elem_a = db.get_element_by_term(body.a)
        elem_b = db.get_element_by_term(body.b)
        a_label = elem_a.name if elem_a else body.a
        b_label = elem_b.name if elem_b else body.b

        client_ip = _extract_client_ip(request)
        client_id = (x_client_id or "anonymous").strip()[:64]
        rate_key = f"{client_ip}:{client_id}"

        can_call_llm = (
            bool(app_cfg.openrouter_api_key)
            and rate_limiter.allow(rate_key)
            and budget_guard.has_budget()
        )

        if can_call_llm:
            llm_element, usage = await llm_client.synthesize(
                a_label=a_label,
                b_label=b_label,
                input_a_norm=norm_a,
                input_b_norm=norm_b,
                condition=body.condition,
                elem_a=elem_a,
                elem_b=elem_b,
            )
            if usage is not None:
                budget_guard.record_usage(
                    prompt_tokens=usage.prompt_tokens,
                    completion_tokens=usage.completion_tokens,
                    total_tokens=usage.total_tokens,
                )
            if llm_element is not None:
                saved_element, is_first = db.save_llm_reaction(
                    recipe_key=key,
                    input_a=norm_a,
                    input_b=norm_b,
                    condition=body.condition,
                    element=llm_element,
                )
                return ReactResponse(
                    key=key,
                    element=saved_element,
                    is_first_discovery=is_first,
                    cached=False,
                    source="llm",
                )

        # Silent 200 OK deterministic fallback on missing key, rate limit, budget cap, or LLM failure.
        fallback_element = generate_fallback_element(
            a_raw=body.a,
            b_raw=body.b,
            condition=body.condition,
            elem_a=elem_a,
            elem_b=elem_b,
        )
        return ReactResponse(
            key=key,
            element=fallback_element,
            is_first_discovery=False,
            cached=False,
            source="server_fallback",
        )

    return fastapi_app


app = create_app()
