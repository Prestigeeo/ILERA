"""Health, readiness, and Prometheus metrics endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Response

from ilera_intelligence.core.config import Settings, get_settings
from ilera_intelligence.core.metrics import metrics
from ilera_intelligence.schemas.clinical import HealthStatusResponse

router = APIRouter(tags=["operations"])


@router.get("/health/live", response_model=HealthStatusResponse)
def health_live(settings: Settings = Depends(get_settings)) -> HealthStatusResponse:
    """Liveness probe indicating process responsiveness."""
    return HealthStatusResponse(
        status="ok",
        service=settings.service_name,
        version=settings.service_version,
        synthetic_only=settings.synthetic_only,
        terminology_version=settings.terminology_version,
        policy_version=settings.policy_version,
        coefficient_version=settings.coefficient_version,
    )


@router.get("/health/ready", response_model=HealthStatusResponse)
def health_ready(settings: Settings = Depends(get_settings)) -> HealthStatusResponse:
    """Readiness probe verifying reference catalogs are present."""
    required_files = [
        settings.reference_dir / "terminology_catalog.json",
        settings.reference_dir / "review_policies.json",
        settings.reference_dir / "impact_coefficients.json",
    ]
    all_present = all(path.exists() for path in required_files)
    return HealthStatusResponse(
        status="ready" if all_present else "degraded",
        service=settings.service_name,
        version=settings.service_version,
        synthetic_only=settings.synthetic_only,
        terminology_version=settings.terminology_version,
        policy_version=settings.policy_version,
        coefficient_version=settings.coefficient_version,
    )


@router.get("/metrics")
def get_metrics() -> Response:
    """Expose Prometheus-compatible operational counters and latency sums."""
    return Response(content=metrics.render_prometheus(), media_type="text/plain; version=0.0.4")
