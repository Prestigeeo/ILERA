"""Clinical field extraction, normalization, validation, and provenance attachment."""

from __future__ import annotations

import re
from datetime import UTC, datetime

from ilera_intelligence.core.config import Settings
from ilera_intelligence.document_intelligence.ingestion import (
    DocumentIngestionGuard,
    scan_and_quarantine_prompt_injection,
)
from ilera_intelligence.document_intelligence.parsers import (
    ParsedDocumentPayload,
    parse_csv_document,
    parse_image_document,
    parse_json_document,
    parse_pdf_document,
)
from ilera_intelligence.schemas.clinical import TerminologyNormalizeRequest
from ilera_intelligence.schemas.modules import (
    DocumentExtractionResponse,
    EvidenceReference,
    ExtractedObservationField,
)
from ilera_intelligence.terminology.normalizer import TerminologyNormalizer

PARSER_VERSION = "ilera-doc-parser-v1.0"

# Matches lines like: "Fasting Blood Glucose: 94 mg/dL (Ref: 70 - 99 mg/dL) | Specimen: serum"
_LAB_LINE_RE = re.compile(
    r"^(?P<test>[A-Za-z][A-Za-z0-9\s/()\-]{1,64}?)\s*[:\-]\s*"
    r"(?P<value>[<>]?\d+(?:\.\d+)?|Positive|Negative|Reactive|Non-reactive)\s*"
    r"(?P<unit>mg/dL|mmol/L|g/dL|g/L|U/L|IU/L|umol/L|%|s|10\*9/L)?\s*"
    r"(?:\((?:Ref|Reference)[:\s]*(?P<ref>[^)]+)\))?"
    r"(?:.*?Specimen[:\s]*(?P<specimen>[A-Za-z\s]+))?",
    re.IGNORECASE,
)

_FACILITY_RE = re.compile(r"^Facility\s*:\s*(.+)$", re.IGNORECASE)
_PATIENT_RE = re.compile(r"^Patient(?:\s+Name)?\s*:\s*(.+)$", re.IGNORECASE)
_DATE_RE = re.compile(r"^(?:Report\s+Date|Issue\s+Date|Date)\s*:\s*(.+)$", re.IGNORECASE)


def _classify_document(text: str) -> str:
    lower = text.lower()
    if any(k in lower for k in ("laboratory", "lab report", "specimen", "mg/dl", "fbc", "cbc")):
        return "laboratory_report"
    if any(k in lower for k in ("x-ray", "ultrasound", "ct ", "mri", "radiology", "imaging")):
        return "imaging_report"
    if "discharge" in lower:
        return "discharge_summary"
    if "prescription" in lower or "rx" in lower:
        return "prescription_record"
    return "general_clinical_note"


class DocumentExtractor:
    """End-to-end Module A pipeline producing unverified structured observations with provenance."""

    def __init__(self, *, settings: Settings, normalizer: TerminologyNormalizer) -> None:
        self._settings = settings
        self._normalizer = normalizer
        self._guard = DocumentIngestionGuard(settings)

    def reset_duplicate_cache(self) -> None:
        """Clear ingestion duplicate cache (for tests)."""
        self._guard.reset_cache()

    def extract(
        self,
        *,
        document_id: str,
        patient_ref: str,
        filename: str,
        content_type: str | None,
        raw_bytes: bytes,
    ) -> DocumentExtractionResponse:
        """Ingest, validate, scan, parse, normalize, and attach provenance."""
        ingested = self._guard.validate_and_ingest(
            document_id=document_id,
            patient_ref=patient_ref,
            filename=filename,
            content_type=content_type,
            raw_bytes=raw_bytes,
        )

        if ingested.detected_mime == "application/pdf":
            parsed = parse_pdf_document(ingested.raw_bytes, ocr_engine=self._settings.ocr_engine)
        elif ingested.detected_mime in {"image/png", "image/jpeg"}:
            parsed = parse_image_document(ingested.raw_bytes, ocr_engine=self._settings.ocr_engine)
        elif ingested.detected_mime == "application/json":
            parsed = parse_json_document(ingested.raw_bytes)
        else:
            parsed = parse_csv_document(ingested.raw_bytes)

        return self._build_response(
            document_id=document_id,
            patient_ref=patient_ref,
            mime_type=ingested.detected_mime,
            fingerprint=ingested.fingerprint_sha256,
            duplicate=ingested.duplicate_detected,
            page_count=ingested.page_count,
            parsed=parsed,
        )

    def _build_response(
        self,
        *,
        document_id: str,
        patient_ref: str,
        mime_type: str,
        fingerprint: str,
        duplicate: bool,
        page_count: int,
        parsed: ParsedDocumentPayload,
    ) -> DocumentExtractionResponse:
        now = datetime.now(tz=UTC)
        observations: list[ExtractedObservationField] = []
        flagged_incomplete: list[str] = []
        security_warnings: list[str] = list(parsed.warnings)
        injection_found = False

        facility_name = parsed.facility_hint
        patient_name = parsed.patient_name_hint
        report_date = parsed.report_date_hint
        all_text_parts: list[str] = []

        # Process text segments (PDF / OCR)
        for seg in parsed.segments:
            sanitized, inj = scan_and_quarantine_prompt_injection(seg.text)
            if inj:
                injection_found = True
            all_text_parts.append(sanitized)

            for raw_line in sanitized.splitlines():
                line = raw_line.strip()
                if not line or line == "[QUARANTINED_INJECTION_DIRECTIVE]":
                    continue
                if fac_m := _FACILITY_RE.match(line):
                    facility_name = facility_name or fac_m.group(1).strip()
                    continue
                if pat_m := _PATIENT_RE.match(line):
                    patient_name = patient_name or pat_m.group(1).strip()
                    continue
                if date_m := _DATE_RE.match(line):
                    report_date = report_date or date_m.group(1).strip()
                    continue

                m = _LAB_LINE_RE.match(line)
                if m:
                    test_raw = m.group("test").strip()
                    val_raw = m.group("value").strip()
                    unit_raw = m.group("unit").strip() if m.group("unit") else None
                    ref_raw = m.group("ref").strip() if m.group("ref") else None
                    spec_raw = m.group("specimen").strip() if m.group("specimen") else None

                    norm = self._normalizer.normalize(
                        TerminologyNormalizeRequest(
                            request_id=f"doc_{document_id}_{len(observations) + 1}",
                            test_name=test_raw,
                            specimen=spec_raw,
                            result_unit=unit_raw,
                        )
                    )
                    uncertain = (
                        norm.abstained
                        or norm.ambiguous
                        or (unit_raw is None and val_raw.replace(".", "", 1).isdigit())
                    )
                    quality = 0.9 if (not uncertain and seg.method == "pymupdf_native_text") else 0.65
                    if uncertain:
                        flagged_incomplete.append(f"{test_raw}: incomplete unit or uncertain terminology")

                    observations.append(
                        ExtractedObservationField(
                            test_name=test_raw,
                            normalized_test_name=norm.normalized_test_name,
                            terminology_code=norm.terminology_code,
                            result_value=val_raw,
                            result_unit=norm.normalized_unit or unit_raw,
                            reference_range=ref_raw,
                            specimen=spec_raw,
                            report_issue_date=report_date,
                            extraction_quality=quality,
                            uncertain=uncertain,
                            evidence=EvidenceReference(
                                source_document_id=document_id,
                                document_fingerprint_sha256=fingerprint,
                                page=seg.page,
                                text_span=line,
                                bbox=seg.bbox,
                                extraction_method=seg.method,
                                parser_version=PARSER_VERSION,
                                extracted_at=now,
                            ),
                        )
                    )

        # Process structured JSON / CSV rows
        for idx, row in enumerate(parsed.structured_rows, start=1):
            row_str = " | ".join(f"{k}={v}" for k, v in row.items())
            sanitized_row, inj = scan_and_quarantine_prompt_injection(row_str)
            if inj:
                injection_found = True
            test_raw = row.get("test_name") or row.get("test") or ""
            if not test_raw:
                flagged_incomplete.append(f"Row {idx}: missing test_name")
                continue
            val_raw = row.get("result_value") or row.get("value")
            unit_raw = row.get("result_unit") or row.get("unit")
            spec_raw = row.get("specimen")
            norm = self._normalizer.normalize(
                TerminologyNormalizeRequest(
                    request_id=f"doc_{document_id}_row_{idx}",
                    test_name=test_raw,
                    specimen=spec_raw,
                    result_unit=unit_raw,
                )
            )
            uncertain = norm.abstained or val_raw is None
            if uncertain:
                flagged_incomplete.append(f"{test_raw}: uncertain mapping or missing value")
            observations.append(
                ExtractedObservationField(
                    test_name=test_raw,
                    normalized_test_name=norm.normalized_test_name,
                    terminology_code=norm.terminology_code,
                    result_value=val_raw,
                    result_unit=norm.normalized_unit or unit_raw,
                    reference_range=row.get("reference_range"),
                    specimen=spec_raw,
                    sample_collection_date=row.get("collected_at"),
                    report_issue_date=row.get("issued_at") or report_date,
                    extraction_quality=0.95 if not uncertain else 0.7,
                    uncertain=uncertain,
                    evidence=EvidenceReference(
                        source_document_id=document_id,
                        document_fingerprint_sha256=fingerprint,
                        page=1,
                        text_span=sanitized_row[:300],
                        bbox=None,
                        extraction_method=f"structured_{mime_type.split('/')[-1]}",
                        parser_version=PARSER_VERSION,
                        extracted_at=now,
                    ),
                )
            )

        if injection_found:
            security_warnings.append(
                "Prompt-injection pattern detected and quarantined inside document content; requires manual audit."
            )
        if not observations:
            flagged_incomplete.append("No structured laboratory result rows extracted.")

        doc_cat = (
            "laboratory_report" if parsed.structured_rows else _classify_document("\n".join(all_text_parts))
        )

        return DocumentExtractionResponse(
            document_id=document_id,
            patient_ref=patient_ref,
            document_fingerprint_sha256=fingerprint,
            duplicate_ingestion_detected=duplicate,
            document_category=doc_cat,
            mime_type=mime_type,
            page_count=page_count,
            prompt_injection_detected=injection_found,
            security_warnings=security_warnings,
            extracted_facility_name=facility_name,
            extracted_patient_name_untrusted=patient_name,
            observations=observations,
            flagged_incomplete_fields=flagged_incomplete,
            limitations=[
                "All extracted fields remain 'unverified' until confirmed by authorized clinical/lab staff.",
                "Extraction quality score reflects parser confidence, not clinical authenticity.",
            ],
        )
