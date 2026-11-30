FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    ILERA_CORE_DATABASE_PATH=/app/var/ilera-demo.sqlite3 \
    ILERA_CORE_REFERENCE_DATA_DIR=/app/data/reference

WORKDIR /app
COPY core-backend/requirements.lock /app/requirements.lock
RUN pip install -r requirements.lock
COPY core-backend/pyproject.toml /app/core/pyproject.toml
COPY core-backend/src /app/core/src
RUN pip install --no-deps /app/core \
    && groupadd --gid 10001 ilera \
    && useradd --uid 10001 --gid ilera --create-home --shell /usr/sbin/nologin ilera \
    && mkdir /app/var && chown ilera:ilera /app/var
COPY data/reference /app/data/reference
USER ilera
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD sh -c "python -c \"import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\\\"PORT\\\", \\\"8000\\\")}/health/ready', timeout=3)\""
CMD ["sh", "-c", "if [ -n \"$ILERA_CORE_DEMO_PASSWORD\" ]; then python -m ilera_core.seed; fi && uvicorn ilera_core.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
