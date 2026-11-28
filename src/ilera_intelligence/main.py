"""FastAPI entrypoint and safe global exception handlers for ILERA Intelligence Service."""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from ilera_intelligence.api.middleware.request_guard import RequestGuardMiddleware
from ilera_intelligence.api.routes import (
    diagnostics,
    documents,
    health,
    impact,
    summary,
    terminology,
)
from ilera_intelligence.core.config import Settings, get_settings
from ilera_intelligence.core.exceptions import IleraError
from ilera_intelligence.core.logging import configure_logging, correlation_id_var, get_logger

logger = get_logger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create configured FastAPI application instance."""
    cfg = settings or get_settings()
    configure_logging(cfg.log_level)

    app = FastAPI(
        title="ILERA Intelligence Service",
        version=cfg.service_version,
        description=(
            "Clinical standardization, explainable historical diagnostic matching, "
            "deterministic SDG 12 impact accounting, secure document extraction, and "
            "evidence-grounded patient summaries. Synthetic/staging build."
        ),
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
    )

    app.add_middleware(RequestGuardMiddleware, settings=cfg)

    @app.exception_handler(IleraError)
    async def ilera_error_handler(_request: Request, exc: IleraError) -> JSONResponse:
        corr = correlation_id_var.get()
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": exc.code,
                    "message": exc.message,
                    "correlation_id": corr,
                    "retryable": exc.retryable,
                }
            },
            headers={"X-Correlation-ID": corr},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(_request: Request, _exc: RequestValidationError) -> JSONResponse:
        corr = correlation_id_var.get()
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Request payload failed schema validation.",
                    "correlation_id": corr,
                    "retryable": False,
                }
            },
            headers={"X-Correlation-ID": corr},
        )

    @app.exception_handler(Exception)
    async def unhandled_error_handler(_request: Request, exc: Exception) -> JSONResponse:
        corr = correlation_id_var.get()
        logger.error(
            "unhandled_exception",
            extra={"extra_fields": {"exception_type": type(exc).__name__}},
        )
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_ERROR",
                    "message": "An unexpected internal error occurred.",
                    "correlation_id": corr,
                    "retryable": False,
                }
            },
            headers={"X-Correlation-ID": corr},
        )

    app.include_router(health.router)
    app.include_router(terminology.router)
    app.include_router(diagnostics.router)
    app.include_router(impact.router)
    app.include_router(documents.router)
    app.include_router(summary.router)

    return app


app = create_app()
