# Pocket Collider Backend

FastAPI + SQLite (WAL) + OpenRouter synthesis server for **Pocket Collider**.

## Local Development (`uv`)

```bash
cd backend
cp .env.example .env   # add OPENROUTER_API_KEY (optional; works in fallback mode without it)
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

Run tests:

```bash
uv run pytest
```

## Cache Warming & Smoke Test

Resumable async BFS cache-warmer (saves directly into SQLite WAL):

```bash
uv run python scripts/warm_cache.py --target 1500 --concurrency 5
```

200-pair latency & schema smoke test:

```bash
uv run python scripts/warm_cache.py --smoke 200 --concurrency 5
```

## 5-Minute VPS Deploy (Docker + Caddy Auto-HTTPS)

1. Point your domain's DNS `A` record (`collider.yourdomain.com`) to the VPS IP.
2. Create `backend/.env` from `.env.example` with `OPENROUTER_API_KEY=...` and set `COLLIDER_DOMAIN=collider.yourdomain.com`.
3. Launch from `backend/`:

```bash
docker compose up -d --build
```

4. Verify HTTPS health:

```bash
curl https://collider.yourdomain.com/api/v1/health
```

## API Endpoints

- `GET /api/v1/health` → `{ "status": "ok", "cached_recipes": 1500, "llm_enabled": true }`
- `POST /api/v1/react` → always returns `200 OK` (`source`: `"cache" | "llm" | "server_fallback"`, never `429`/`503`).
