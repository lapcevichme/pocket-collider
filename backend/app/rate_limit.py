"""Token-bucket per-client rate limiter and SQLite-backed daily token budget guard."""

from __future__ import annotations

import time
from dataclasses import dataclass
from datetime import datetime, timezone

from app.db import ColliderDB


@dataclass
class _Bucket:
    tokens: float
    last_refill: float


class TokenBucketRateLimiter:
    """In-memory per-(ip, client_id) token bucket allowing `capacity` calls per minute."""

    def __init__(self, capacity: int = 30, window_seconds: float = 60.0) -> None:
        self.capacity = float(max(1, capacity))
        self.window_seconds = max(1.0, window_seconds)
        self.refill_rate = self.capacity / self.window_seconds
        self._buckets: dict[str, _Bucket] = {}

    def allow(self, key: str, now: float | None = None) -> bool:
        """Consume 1 token if available; returns False when rate limit is exceeded."""
        ts = time.monotonic() if now is None else now
        if len(self._buckets) > 10_000:
            self._prune_stale(ts)

        bucket = self._buckets.get(key)
        if bucket is None:
            bucket = _Bucket(tokens=self.capacity, last_refill=ts)
            self._buckets[key] = bucket
        else:
            elapsed = max(0.0, ts - bucket.last_refill)
            bucket.tokens = min(self.capacity, bucket.tokens + elapsed * self.refill_rate)
            bucket.last_refill = ts

        if bucket.tokens >= 1.0:
            bucket.tokens -= 1.0
            return True
        return False

    def _prune_stale(self, now: float) -> None:
        cutoff = now - (self.window_seconds * 10.0)
        stale_keys = [k for k, b in self._buckets.items() if b.last_refill < cutoff]
        for k in stale_keys:
            del self._buckets[k]


class DailyBudgetGuard:
    """Enforces a hard daily OpenRouter token budget backed by SQLite daily_usage."""

    def __init__(self, db: ColliderDB, daily_token_budget: int) -> None:
        self.db = db
        self.daily_token_budget = max(0, daily_token_budget)

    @staticmethod
    def today_utc() -> str:
        """Return current UTC date key as YYYY-MM-DD."""
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")

    def has_budget(self) -> bool:
        """Return True if daily token usage is strictly below the configured cap."""
        if self.daily_token_budget <= 0:
            return False
        used = self.db.get_daily_usage(self.today_utc())
        return used < self.daily_token_budget

    def record_usage(
        self,
        prompt_tokens: int,
        completion_tokens: int,
        total_tokens: int,
    ) -> None:
        """Persist token usage from an OpenRouter response."""
        safe_prompt = max(0, prompt_tokens)
        safe_completion = max(0, completion_tokens)
        safe_total = max(0, total_tokens or (safe_prompt + safe_completion))
        self.db.add_daily_usage(
            self.today_utc(),
            safe_prompt,
            safe_completion,
            safe_total,
        )
