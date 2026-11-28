"""Resumable async BFS cache-warmer and LLM smoke-test tool for Pocket Collider.

Usage:
  uv run python scripts/warm_cache.py --target 1500 --concurrency 5
  uv run python scripts/warm_cache.py --smoke 200 --concurrency 5
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import time
from pathlib import Path

import httpx

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import load_settings  # noqa: E402
from app.db import ColliderDB  # noqa: E402
from app.llm import OpenRouterSynthClient, load_element_schema  # noqa: E402
from app.models import Condition, ElementModel  # noqa: E402
from app.normalize import canonical_pair_key, normalize_lemma  # noqa: E402
from app.rate_limit import DailyBudgetGuard  # noqa: E402

CONDITIONS: tuple[Condition, ...] = ("gentle", "impact", "centrifuge")


def _generate_candidate_pairs(
    elements: list[ElementModel],
    db: ColliderDB,
    limit: int,
) -> list[tuple[ElementModel, ElementModel, Condition, str]]:
    """Generate uncached (elem_a, elem_b, condition, canonical_key) combinations in BFS order."""
    candidates: list[tuple[ElementModel, ElementModel, Condition, str]] = []
    seen_keys: set[str] = set()

    for i, elem_a in enumerate(elements):
        for elem_b in elements[i:]:
            for condition in CONDITIONS:
                key = canonical_pair_key(
                    elem_a.name,
                    elem_b.name,
                    condition,
                    synonyms=db.synonyms,
                    id_to_name=db.id_to_name,
                )
                if key in seen_keys:
                    continue
                seen_keys.add(key)
                if db.get_recipe(key) is not None:
                    continue
                candidates.append((elem_a, elem_b, condition, key))
                if len(candidates) >= limit:
                    return candidates
    return candidates


async def run_warmer(target: int, concurrency: int, smoke_count: int | None) -> int:
    """Warm SQLite WAL cache up to `target` recipes or run `smoke_count` LLM probes."""
    settings = load_settings()
    if not settings.openrouter_api_key:
        print("ERROR: OPENROUTER_API_KEY is not set in environment or backend/.env.", file=sys.stderr)
        return 1

    db = ColliderDB(settings.db_path, cache_namespace=settings.cache_namespace)
    db.init_schema()
    db.seed_from_json(settings.seed_graph_path)
    element_schema = load_element_schema(settings.element_schema_path)
    budget_guard = DailyBudgetGuard(db=db, daily_token_budget=settings.daily_token_budget)

    initial_count = db.count_recipes()
    print(f"DB={settings.db_path} | ns={settings.cache_namespace} | initial_recipes={initial_count} | model={settings.openrouter_model}")

    latencies_ms: list[float] = []
    succeeded = 0
    failed = 0
    total_tokens = 0
    sem = asyncio.Semaphore(max(1, concurrency))

    async with httpx.AsyncClient(
        timeout=httpx.Timeout(settings.llm_timeout_sec + 1.5, connect=3.0),
        limits=httpx.Limits(max_connections=max(8, concurrency * 2)),
    ) as http_client:
        llm = OpenRouterSynthClient(
            http_client=http_client,
            settings=settings,
            element_schema=element_schema,
        )

        async def process_one(
            elem_a: ElementModel,
            elem_b: ElementModel,
            condition: Condition,
            key: str,
        ) -> None:
            nonlocal succeeded, failed, total_tokens
            if not budget_guard.has_budget():
                return
            async with sem:
                if not budget_guard.has_budget():
                    return
                t0 = time.perf_counter()
                norm_a = normalize_lemma(elem_a.name, synonyms=db.synonyms, id_to_name=db.id_to_name)
                norm_b = normalize_lemma(elem_b.name, synonyms=db.synonyms, id_to_name=db.id_to_name)
                result, usage = await llm.synthesize(
                    a_label=elem_a.name,
                    b_label=elem_b.name,
                    input_a_norm=norm_a,
                    input_b_norm=norm_b,
                    condition=condition,
                    elem_a=elem_a,
                    elem_b=elem_b,
                )
                elapsed_ms = (time.perf_counter() - t0) * 1000.0
                latencies_ms.append(elapsed_ms)

                if usage is not None:
                    total_tokens += usage.total_tokens
                    budget_guard.record_usage(
                        usage.prompt_tokens,
                        usage.completion_tokens,
                        usage.total_tokens,
                    )

                if result is not None:
                    db.save_llm_reaction(
                        recipe_key=key,
                        input_a=norm_a,
                        input_b=norm_b,
                        condition=condition,
                        element=result,
                    )
                    succeeded += 1
                else:
                    failed += 1

        if smoke_count is not None:
            elements = db.get_all_elements()
            batch = _generate_candidate_pairs(elements, db, limit=smoke_count)
            print(f"Smoke mode: testing {len(batch)} uncached pairs with concurrency={concurrency}...")
            await asyncio.gather(*(process_one(*item) for item in batch))
        else:
            wave = 0
            while db.count_recipes() < target:
                if not budget_guard.has_budget():
                    print("Daily token budget reached; stopping cleanly (progress saved in SQLite).")
                    break
                remaining = target - db.count_recipes()
                elements = db.get_all_elements()
                batch = _generate_candidate_pairs(elements, db, limit=min(remaining, 100))
                if not batch:
                    print("No more uncached pairs available from current element pool.")
                    break
                wave += 1
                print(
                    f"Wave {wave}: recipes={db.count_recipes()}/{target}, "
                    f"elements={len(elements)}, dispatching={len(batch)}..."
                )
                await asyncio.gather(*(process_one(*item) for item in batch))

    final_count = db.count_recipes()
    db.close()

    latencies_ms.sort()
    p50 = latencies_ms[len(latencies_ms) // 2] if latencies_ms else 0.0
    p95 = latencies_ms[int(len(latencies_ms) * 0.95)] if latencies_ms else 0.0
    print(
        f"Summary: recipes={final_count} (+{final_count - initial_count}), "
        f"ok={succeeded}, rejected_or_failed={failed}, tokens={total_tokens}, "
        f"p50={p50:.0f}ms, p95={p95:.0f}ms"
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Resumable async BFS cache-warmer for Pocket Collider SQLite WAL."
    )
    parser.add_argument("--target", type=int, default=1500, help="Target total recipes in SQLite.")
    parser.add_argument("--concurrency", type=int, default=5, help="Max concurrent OpenRouter requests.")
    parser.add_argument(
        "--smoke",
        type=int,
        default=None,
        help="Optional smoke-test mode: test N uncached pairs and print latency/pass summary.",
    )
    args = parser.parse_args()
    return asyncio.run(run_warmer(args.target, args.concurrency, args.smoke))


if __name__ == "__main__":
    raise SystemExit(main())
