"""Sustainability impact calculation and aggregation endpoints (Module E)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from ilera_intelligence.api.dependencies.auth import get_auth_context
from ilera_intelligence.api.dependencies.services import ServiceContainer, get_container
from ilera_intelligence.core.metrics import metrics
from ilera_intelligence.core.security import AuthContext, enforce_clinical_access
from ilera_intelligence.impact.aggregation import aggregate_impact
from ilera_intelligence.schemas.modules import (
    ImpactAggregateRequest,
    ImpactAggregateResponse,
    ImpactDecisionEvent,
    ImpactSingleResponse,
)

router = APIRouter(prefix="/api/v1/impact", tags=["impact"])


@router.post("/calculate", response_model=ImpactSingleResponse)
def calculate_single_impact(
    event: ImpactDecisionEvent,
    auth: AuthContext = Depends(get_auth_context),
    container: ServiceContainer = Depends(get_container),
) -> ImpactSingleResponse:
    """Idempotently record a clinician review decision and calculate resource impact."""
    enforce_clinical_access(
        auth,
        allowed_roles={"clinician", "system_service"},
        required_scope="impact:write",
        require_grant=False,
    )
    res = container.impact_calculator.process_event(event)
    metrics.inc(
        "ilera_impact_events_total",
        avoided=str(res.counted_as_avoided_repeat).lower(),
        replay=str(res.idempotent_replay).lower(),
    )
    return res


@router.post("/aggregate", response_model=ImpactAggregateResponse)
def aggregate_impact_post(
    filters: ImpactAggregateRequest,
    auth: AuthContext = Depends(get_auth_context),
    container: ServiceContainer = Depends(get_container),
) -> ImpactAggregateResponse:
    """Aggregate sustainability and clinical review metrics for authorized facility/period."""
    enforce_clinical_access(
        auth,
        allowed_roles={"clinician", "facility_admin", "system_service"},
        required_scope="impact:read",
        require_grant=False,
    )
    return aggregate_impact(
        calculator=container.impact_calculator,
        registry=container.impact_registry,
        filters=filters,
    )


@router.get("/aggregate", response_model=ImpactAggregateResponse)
def aggregate_impact_get(
    facility_ref: str | None = Query(default=None),
    auth: AuthContext = Depends(get_auth_context),
    container: ServiceContainer = Depends(get_container),
) -> ImpactAggregateResponse:
    """GET variant of aggregated sustainability impact metrics."""
    enforce_clinical_access(
        auth,
        allowed_roles={"clinician", "facility_admin", "system_service"},
        required_scope="impact:read",
        require_grant=False,
    )
    return aggregate_impact(
        calculator=container.impact_calculator,
        registry=container.impact_registry,
        filters=ImpactAggregateRequest(facility_ref=facility_ref),
    )
