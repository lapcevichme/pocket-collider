FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_SYSTEM_PYTHON=1

WORKDIR /app/backend

RUN pip install --no-cache-dir uv

COPY backend/pyproject.toml /app/backend/pyproject.toml
RUN uv pip install --system --no-cache -r /app/backend/pyproject.toml

COPY shared/element.schema.json /app/shared/element.schema.json
COPY app/data/seed_graph.json /app/app/data/seed_graph.json
COPY backend/app /app/backend/app
COPY backend/scripts /app/backend/scripts

RUN mkdir -p /app/backend/data

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
