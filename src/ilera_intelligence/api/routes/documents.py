"""Secure medical document extraction endpoint (Module A)."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, File, Form, UploadFile

from ilera_intelligence.api.dependencies.auth import get_auth_context
from ilera_intelligence.api.dependencies.services import ServiceContainer, get_container
from ilera_intelligence.core.metrics import metrics
from ilera_intelligence.core.security import AuthContext, enforce_clinical_access
from ilera_intelligence.schemas.modules import DocumentExtractionResponse

router = APIRouter(prefix="/api/v1/documents", tags=["documents"])


@router.post("/extract", response_model=DocumentExtractionResponse)
async def extract_document(
    patient_ref: str = Form(..., min_length=1, max_length=128),
    document_id: str | None = Form(default=None, max_length=128),
    file: UploadFile = File(...),
    auth: AuthContext = Depends(get_auth_context),
    container: ServiceContainer = Depends(get_container),
) -> DocumentExtractionResponse:
    """Extract structured unverified diagnostic fields with provenance from uploaded document."""
    enforce_clinical_access(
        auth,
        allowed_roles={"clinician", "lab_staff", "system_service"},
        required_scope="documents:extract",
        requested_patient_ref=patient_ref,
        require_grant=True,
    )
    raw_bytes = await file.read()
    doc_id = document_id or f"doc_{uuid.uuid4().hex[:12]}"
    assert auth.patient_ref is not None
    res = container.document_extractor.extract(
        document_id=doc_id,
        patient_ref=auth.patient_ref,
        filename=file.filename or "upload.bin",
        content_type=file.content_type,
        raw_bytes=raw_bytes,
    )
    metrics.inc(
        "ilera_document_extractions_total",
        mime=res.mime_type,
        injection=str(res.prompt_injection_detected).lower(),
    )
    return res
