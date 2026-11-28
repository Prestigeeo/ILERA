"""Request correlation ID, request size limit, and rate-limiting middleware."""

from __future__ import annotations

import time
import uuid
from collections import defaultdict, deque
from threading import Lock

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint

from ilera_intelligence.core.config import Settings
from ilera_intelligence.core.logging import correlation_id_var, get_logger
from ilera_intelligence.core.metrics import metrics

logger = get_logger(__name__)


class RequestGuardMiddleware(BaseHTTPMiddleware):
    """Attach correlation IDs, enforce payload size limits, rate limits, and operational telemetry."""

    def __init__(self, app, settings: Settings) -> None:  # type: ignore[no-untyped-def]
        super().__init__(app)
        self._settings = settings
        self._rate_lock = Lock()
        self._request_times: dict[str, deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        correlation_id = request.headers.get("X-Correlation-ID") or f"corr_{uuid.uuid4().hex[:12]}"
        token = correlation_id_var.set(correlation_id)
        start = time.perf_counter()

        try:
            content_length = request.headers.get("content-length")
            max_bytes = (
                self._settings.max_upload_bytes
                if request.url.path.endswith("/documents/extract")
                else self._settings.max_request_bytes
            )
            if content_length and int(content_length) > max_bytes:
                return JSONResponse(
                    status_code=413,
                    content={
                        "error": {
                            "code": "PAYLOAD_TOO_LARGE",
                            "message": "Request payload exceeds configured size limit.",
                            "correlation_id": correlation_id,
                            "retryable": False,
                        }
                    },
                    headers={"X-Correlation-ID": correlation_id},
                )

            if not request.url.path.startswith("/health"):
                client_key = request.client.host if request.client else "unknown"
                now = time.monotonic()
                with self._rate_lock:
                    window = self._request_times[client_key]
                    while window and now - window[0] > 60.0:
                        window.popleft()
                    if len(window) >= self._settings.rate_limit_per_minute:
                        metrics.inc("ilera_rate_limited_total", path=request.url.path)
                        return JSONResponse(
                            status_code=429,
                            content={
                                "error": {
                                    "code": "RATE_LIMIT_EXCEEDED",
                                    "message": "Too many requests; retry shortly.",
                                    "correlation_id": correlation_id,
                                    "retryable": True,
                                }
                            },
                            headers={"X-Correlation-ID": correlation_id},
                        )
                    window.append(now)

            response = await call_next(request)
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            metrics.inc(
                "ilera_http_requests_total",
                method=request.method,
                path=request.url.path,
                status=str(response.status_code),
            )
            metrics.observe_latency(request.url.path, elapsed_ms)
            response.headers["X-Correlation-ID"] = correlation_id
            logger.info(
                "http_request_completed",
                extra={
                    "extra_fields": {
                        "method": request.method,
                        "path": request.url.path,
                        "status_code": response.status_code,
                        "duration_ms": round(elapsed_ms, 2),
                    }
                },
            )
            return response
        finally:
            correlation_id_var.reset(token)
