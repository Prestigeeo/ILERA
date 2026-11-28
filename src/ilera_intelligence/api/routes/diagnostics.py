"""Diagnostic history matching API endpoint (Module C)."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from ilera_intelligence.api.dependencies.auth import get_auth_context
from ilera_intelligence.api.dependencies.services import ServiceContainer, get_container
from ilera_intelligence.core.metrics import metrics
from ilera_intelligence.core.security import AuthContext, enforce_clinical_access
from ilera_intelligence.schemas.clinical import DiagnosticMatchRequest, DiagnosticMatchResponse

router = APIRouter(prefix="/api/v1/diagnostics", tags=["diagnostics"])


@router.post("/match", response_model=DiagnosticMatchResponse)
def match_diagnostic_history(
    req: DiagnosticMatchRequest,
    auth: AuthContext = Depends(get_auth_context),
    container: ServiceContainer = Depends(get_container),
) -> DiagnosticMatchResponse:
    """Retrieve and rank explainable historical diagnostic candidates within authorized scope."""
    enforce_clinical_access(
        auth,
        allowed_roles={"clinician", "system_service"},
        required_scope="intelligence:match",
        requested_patient_ref=req.patient_ref,
        require_grant=True,
    )
    assert auth.patient_ref is not None
    res = container.matcher.match(req=req, authorized_patient_ref=auth.patient_ref)
    metrics.inc("ilera_diagnostic_matches_total", status=res.status)
    return res
