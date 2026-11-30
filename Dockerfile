FROM python:3.12-slim-bookworm AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml README.md ./
COPY src ./src

RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --upgrade pip \
    && /opt/venv/bin/pip install .

FROM python:3.12-slim-bookworm AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    ILERA_ENV=staging \
    ILERA_SYNTHETIC_ONLY=true

RUN groupadd --gid 10001 ilera \
    && useradd --uid 10001 --gid ilera --create-home --shell /usr/sbin/nologin ilera

WORKDIR /app

COPY --from=builder /opt/venv /opt/venv
COPY src ./src
COPY data ./data
COPY scripts ./scripts

RUN chown -R ilera:ilera /app

USER ilera

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD sh -c "python -c \"import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\\\"PORT\\\", \\\"8001\\\")}/health/live', timeout=3)\""

CMD ["sh", "-c", "uvicorn ilera_intelligence.main:app --host 0.0.0.0 --port ${PORT:-8001}"]
