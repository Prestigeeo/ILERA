"""Clinical terminology and unit normalization API endpoint (Module B)."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from ilera_intelligence.api.dependencies.auth import get_auth_context
from ilera_intelligence.api.dependencies.services import ServiceContainer, get_container
from ilera_intelligence.core.metrics import metrics
from ilera_intelligence.core.security import AuthContext, enforce_clinical_access
from ilera_intelligence.schemas.clinical import (
    TerminologyNormalizeRequest,
    TerminologyNormalizeResponse,
)

router = APIRouter(prefix="/api/v1/terminology", tags=["terminology"])


@router.post("/normalize", response_model=TerminologyNormalizeResponse)
def normalize_terminology(
    req: TerminologyNormalizeRequest,
    auth: AuthContext = Depends(get_auth_context),
    container: ServiceContainer = Depends(get_container),
) -> TerminologyNormalizeResponse:
    """Normalize clinical test name and optional measurement into LOINC/UCUM concepts."""
    enforce_clinical_access(
        auth,
        allowed_roles={"clinician", "lab_staff", "system_service"},
        required_scope="intelligence:match",
        require_grant=False,
    )
    res = container.normalizer.normalize(req)
    metrics.inc(
        "ilera_terminology_requests_total",
        abstained=str(res.abstained).lower(),
        ambiguous=str(res.ambiguous).lower(),
    )
    return res
