"""FastAPI entrypoint for the Pocket Collider V3 synthesis, judge, and Vision scan service."""

from __future__ import annotations

import base64
import binascii
import json
from contextlib import asynccontextmanager
from typing import AsyncIterator

import httpx
from fastapi import FastAPI, Header, Request
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, load_settings
from app.db import ColliderDB
from app.fallback import (
    compute_resonance_bonus,
    generate_fallback_element,
    generate_fallback_verdict,
    generate_scan_fallback,
)
from app.llm import OpenRouterSynthClient, load_element_schema
from app.models import (
    HealthResponse,
    JudgeRequest,
    JudgeResponse,
    ReactRequest,
    ReactResponse,
    ScanJsonRequest,
    ScanResponse,
)
from app.normalize import canonical_pair_key, normalize_lemma
from app.rate_limit import DailyBudgetGuard, TokenBucketRateLimiter

MAX_SCAN_IMAGE_BYTES = 6 * 1024 * 1024
MAX_SCAN_JSON_BODY_BYTES = 9 * 1024 * 1024


def _extract_client_ip(request: Request) -> str:
    """Extract client IP, honoring reverse-proxy headers from Caddy/Railway."""
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first_hop = forwarded.split(",")[0].strip()
        if first_hop:
            return first_hop
    return request.client.host if request.client else "unknown"


def _can_call_llm(request: Request, x_client_id: str | None) -> bool:
    """Check API key, per-(IP, client_id) rate limit, and daily token budget."""
    app_cfg: Settings = request.app.state.settings
    rate_limiter: TokenBucketRateLimiter = request.app.state.rate_limiter
    budget_guard: DailyBudgetGuard = request.app.state.budget_guard

    if not app_cfg.openrouter_api_key:
        return False

    client_ip = _extract_client_ip(request)
    client_id = (x_client_id or "anonymous").strip()[:64]
    rate_key = f"{client_ip}:{client_id}"
    return rate_limiter.allow(rate_key) and budget_guard.has_budget()


def _detect_image_mime(data: bytes) -> str | None:
    """Validate supported image magic bytes (JPEG, PNG, WebP) and return MIME type."""
    if len(data) < 8:
        return None
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


async def _extract_scan_image(request: Request) -> tuple[bytes | None, str | None, bytes]:
    """Parse multipart or JSON base64 upload; returns (valid_bytes, mime, seed_bytes)."""
    content_type = request.headers.get("content-type", "").lower()

    if "multipart/form-data" in content_type:
        try:
            form = await request.form()
            upload = form.get("file")
            if upload is None or not hasattr(upload, "read"):
                return None, None, b""
            raw_bytes = await upload.read()
        except Exception:
            return None, None, b""

        if not raw_bytes or len(raw_bytes) > MAX_SCAN_IMAGE_BYTES:
            return None, None, raw_bytes[:4096]
        mime = _detect_image_mime(raw_bytes)
        if mime is None:
            return None, None, raw_bytes[:4096]
        return raw_bytes, mime, raw_bytes

    try:
        raw_body = await request.body()
    except Exception:
        return None, None, b""

    if not raw_body or len(raw_body) > MAX_SCAN_JSON_BODY_BYTES:
        return None, None, raw_body[:4096]

    try:
        payload_dict = json.loads(raw_body.decode("utf-8"))
        scan_req = ScanJsonRequest.model_validate(payload_dict)
    except Exception:
        return None, None, raw_body[:4096]

    b64_data = scan_req.image_base64.strip()
    if b64_data.startswith("data:") and "," in b64_data:
        b64_data = b64_data.split(",", 1)[1].strip()

    try:
        raw_bytes = base64.b64decode(b64_data, validate=True)
    except (binascii.Error, ValueError):
        return None, None, b64_data.encode("utf-8", errors="ignore")[:4096]

    if not raw_bytes or len(raw_bytes) > MAX_SCAN_IMAGE_BYTES:
        return None, None, raw_bytes[:4096]

    mime = _detect_image_mime(raw_bytes)
    if mime is None:
        return None, None, raw_bytes[:4096]
    return raw_bytes, mime, raw_bytes


def create_app(
    settings: Settings | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> FastAPI:
    """Construct the configured FastAPI application with lifespan-managed resources."""
    cfg = settings or load_settings()
    element_schema = load_element_schema(cfg.element_schema_path)

    @asynccontextmanager
    async def lifespan(fastapi_app: FastAPI) -> AsyncIterator[None]:
        db = ColliderDB(cfg.db_path, cache_namespace=cfg.cache_namespace)
        db.init_schema()
        db.seed_from_json(cfg.seed_graph_path)

        owns_client = http_client is None
        client = http_client or httpx.AsyncClient(
            timeout=httpx.Timeout(
                max(cfg.llm_timeout_sec, cfg.vision_timeout_sec) + 1.5,
                connect=2.0,
            ),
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
        title="Pocket Collider V3 Synthesis API",
        version="0.3.0",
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
        has_key = bool(app_cfg.openrouter_api_key)
        return HealthResponse(
            status="ok",
            cached_recipes=db.count_recipes(),
            llm_enabled=has_key,
            vision_enabled=has_key and bool(app_cfg.openrouter_vision_model),
            api_version="v3",
        )

    @fastapi_app.post("/api/v1/react", response_model=ReactResponse)
    async def react(
        body: ReactRequest,
        request: Request,
        x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
    ) -> ReactResponse:
        db: ColliderDB = request.app.state.db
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

        # Tier 2: SQLite WAL v3-namespaced cache hit (never consumes rate-limit/budget).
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

        if _can_call_llm(request, x_client_id):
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

    @fastapi_app.post("/api/v1/judge", response_model=JudgeResponse)
    async def judge(
        body: JudgeRequest,
        request: Request,
        x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
    ) -> JudgeResponse:
        budget_guard: DailyBudgetGuard = request.app.state.budget_guard
        llm_client: OpenRouterSynthClient = request.app.state.llm_client

        if _can_call_llm(request, x_client_id):
            llm_result, usage = await llm_client.judge_order(
                order_id=body.order_id,
                order_text=body.order_text,
                element_name=body.element.name,
                behavior=body.element.behavior,
                flavor=body.element.flavor,
                condition=body.condition,
                attempt_number=body.attempt_number,
                recent_verdicts=body.recent_verdicts,
                is_raw_starter=body.is_raw_starter,
                is_duplicate=body.is_duplicate,
                mood_seed=body.mood_seed,
            )
            if usage is not None:
                budget_guard.record_usage(
                    prompt_tokens=usage.prompt_tokens,
                    completion_tokens=usage.completion_tokens,
                    total_tokens=usage.total_tokens,
                )
            if llm_result is not None:
                return JudgeResponse(
                    score=llm_result.score,
                    verdict=llm_result.verdict,
                    reaction_tag=llm_result.reaction_tag,
                    resonance_bonus=compute_resonance_bonus(llm_result.score),
                    source="llm",
                )

        score, verdict, tag, bonus = generate_fallback_verdict(
            order_id=body.order_id,
            order_text=body.order_text,
            element_name=body.element.name,
            behavior=body.element.behavior,
            flavor=body.element.flavor,
            condition=body.condition,
            attempt_number=body.attempt_number,
            recent_verdicts=body.recent_verdicts,
            is_raw_starter=body.is_raw_starter,
            is_duplicate=body.is_duplicate,
            mood_seed=body.mood_seed,
        )
        return JudgeResponse(
            score=score,
            verdict=verdict,
            reaction_tag=tag,
            resonance_bonus=bonus,
            source="server_fallback",
        )

    @fastapi_app.post("/api/v1/scan", response_model=ScanResponse)
    async def scan(
        request: Request,
        x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
    ) -> ScanResponse:
        budget_guard: DailyBudgetGuard = request.app.state.budget_guard
        llm_client: OpenRouterSynthClient = request.app.state.llm_client

        image_bytes, mime_type, seed_bytes = await _extract_scan_image(request)
        if image_bytes is not None and mime_type is not None and _can_call_llm(request, x_client_id):
            scan_result, usage = await llm_client.scan_photo(
                image_bytes=image_bytes,
                mime_type=mime_type,
            )
            if usage is not None:
                budget_guard.record_usage(
                    prompt_tokens=usage.prompt_tokens,
                    completion_tokens=usage.completion_tokens,
                    total_tokens=usage.total_tokens,
                )
            if scan_result is not None:
                return ScanResponse(
                    element=scan_result.element,
                    detected_object=scan_result.detected_object,
                    source="vision_llm",
                )

        detected_object, fallback_element = generate_scan_fallback(seed_bytes)
        return ScanResponse(
            element=fallback_element,
            detected_object=detected_object,
            source="server_fallback",
        )

    return fastapi_app


app = create_app()
