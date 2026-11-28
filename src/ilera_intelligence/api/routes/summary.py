"""Evidence-grounded patient summary API endpoint (Module D)."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from ilera_intelligence.api.dependencies.auth import get_auth_context
from ilera_intelligence.api.dependencies.services import ServiceContainer, get_container
from ilera_intelligence.core.metrics import metrics
from ilera_intelligence.core.security import AuthContext, enforce_clinical_access
from ilera_intelligence.schemas.modules import PatientSummaryRequest, PatientSummaryResponse

router = APIRouter(prefix="/api/v1/patients", tags=["patient-summary"])


@router.post("/summary", response_model=PatientSummaryResponse)
def build_patient_summary(
    req: PatientSummaryRequest,
    auth: AuthContext = Depends(get_auth_context),
    container: ServiceContainer = Depends(get_container),
) -> PatientSummaryResponse:
    """Generate IPS-inspired evidence-grounded summary strictly from authorized patient records."""
    enforce_clinical_access(
        auth,
        allowed_roles={"clinician", "system_service"},
        required_scope="summary:read",
        requested_patient_ref=req.patient_ref,
        require_grant=True,
    )
    assert auth.patient_ref is not None
    res = container.summary_builder.build(req=req, authorized_patient_ref=auth.patient_ref)
    metrics.inc("ilera_patient_summaries_total", mode=res.generation_mode)
    return res
