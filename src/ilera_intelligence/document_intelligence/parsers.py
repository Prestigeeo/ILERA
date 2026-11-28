"""Document format parsers for PDF, JSON, CSV, and OCR text."""

from __future__ import annotations

import csv
import io
import json
from dataclasses import dataclass

import pymupdf

from ilera_intelligence.core.exceptions import DocumentValidationError
from ilera_intelligence.document_intelligence.ocr import run_ocr_on_image
from ilera_intelligence.document_intelligence.preprocessing import preprocess_image


@dataclass(frozen=True)
class ParsedTextSegment:
    """Text segment with page and optional bounding box provenance."""

    page: int
    text: str
    bbox: list[float] | None
    method: str


@dataclass(frozen=True)
class ParsedDocumentPayload:
    """Intermediate parsed text/rows from a validated document."""

    segments: list[ParsedTextSegment]
    structured_rows: list[dict[str, str]]
    facility_hint: str | None
    patient_name_hint: str | None
    report_date_hint: str | None
    warnings: list[str]


def parse_pdf_document(raw_bytes: bytes, ocr_engine: str = "auto") -> ParsedDocumentPayload:
    """Extract native PDF blocks with coordinates; render scanned pages via OCR adapter if empty."""
    doc = pymupdf.open(stream=raw_bytes, filetype="pdf")  # type: ignore[no-untyped-call]
    segments: list[ParsedTextSegment] = []
    warnings: list[str] = []
    try:
        for idx in range(doc.page_count):
            page = doc.load_page(idx)  # type: ignore[no-untyped-call]
            blocks = page.get_text("blocks")
            page_has_text = False
            for blk in blocks:
                x0, y0, x1, y1, text, *_ = blk
                cleaned = str(text).strip()
                if cleaned:
                    page_has_text = True
                    segments.append(
                        ParsedTextSegment(
                            page=idx + 1,
                            text=cleaned,
                            bbox=[
                                round(float(x0), 2),
                                round(float(y0), 2),
                                round(float(x1), 2),
                                round(float(y1), 2),
                            ],
                            method="pymupdf_native_text",
                        )
                    )
            if not page_has_text:
                pix = page.get_pixmap(dpi=150)
                png_bytes = pix.tobytes("png")
                prep = preprocess_image(png_bytes)
                ocr_res = run_ocr_on_image(png_bytes, prep.image_bytes, engine_pref=ocr_engine)
                warnings.extend(ocr_res.warnings)
                if ocr_res.text.strip():
                    segments.append(
                        ParsedTextSegment(
                            page=idx + 1,
                            text=ocr_res.text.strip(),
                            bbox=None,
                            method=ocr_res.engine_used,
                        )
                    )
                else:
                    warnings.append(
                        f"Page {idx + 1} appears to be a scanned image with no readable OCR text."
                    )
    finally:
        doc.close()  # type: ignore[no-untyped-call]

    return ParsedDocumentPayload(
        segments=segments,
        structured_rows=[],
        facility_hint=None,
        patient_name_hint=None,
        report_date_hint=None,
        warnings=list(dict.fromkeys(warnings)),
    )


def parse_image_document(raw_bytes: bytes, ocr_engine: str = "auto") -> ParsedDocumentPayload:
    """Preprocess image and invoke OCR adapter."""
    prep = preprocess_image(raw_bytes)
    warnings: list[str] = []
    if prep.low_resolution_warning:
        warnings.append(
            f"Low-resolution scan detected ({prep.width}x{prep.height}); extraction quality reduced."
        )
    ocr_res = run_ocr_on_image(raw_bytes, prep.image_bytes, engine_pref=ocr_engine)
    warnings.extend(ocr_res.warnings)
    segments: list[ParsedTextSegment] = []
    if ocr_res.text.strip():
        segments.append(
            ParsedTextSegment(
                page=1,
                text=ocr_res.text.strip(),
                bbox=None,
                method=ocr_res.engine_used,
            )
        )
    return ParsedDocumentPayload(
        segments=segments,
        structured_rows=[],
        facility_hint=None,
        patient_name_hint=None,
        report_date_hint=None,
        warnings=list(dict.fromkeys(warnings)),
    )


def parse_json_document(raw_bytes: bytes) -> ParsedDocumentPayload:
    """Parse approved structured JSON lab report payload."""
    try:
        data = json.loads(raw_bytes.decode("utf-8"))
    except Exception as exc:
        raise DocumentValidationError(code="DOCUMENT_INVALID", message="Malformed JSON document.") from exc

    rows: list[dict[str, str]] = []
    facility = None
    patient_name = None
    report_date = None
    if isinstance(data, dict):
        facility = str(data["facility_name"]) if data.get("facility_name") else None
        patient_name = str(data["patient_name"]) if data.get("patient_name") else None
        report_date = str(data["report_issue_date"]) if data.get("report_issue_date") else None
        raw_rows = data.get("observations") or data.get("results") or []
        if isinstance(raw_rows, list):
            for item in raw_rows:
                if isinstance(item, dict):
                    rows.append({str(k): str(v) for k, v in item.items() if v is not None})
    elif isinstance(data, list):
        for item in data:
            if isinstance(item, dict):
                rows.append({str(k): str(v) for k, v in item.items() if v is not None})

    return ParsedDocumentPayload(
        segments=[],
        structured_rows=rows,
        facility_hint=facility,
        patient_name_hint=patient_name,
        report_date_hint=report_date,
        warnings=[],
    )


def parse_csv_document(raw_bytes: bytes) -> ParsedDocumentPayload:
    """Parse approved CSV lab template."""
    text = raw_bytes.decode("utf-8")
    reader = csv.DictReader(io.StringIO(text))
    rows: list[dict[str, str]] = []
    for row in reader:
        cleaned = {str(k).strip(): str(v).strip() for k, v in row.items() if k and v is not None}
        if cleaned:
            rows.append(cleaned)
    return ParsedDocumentPayload(
        segments=[],
        structured_rows=rows,
        facility_hint=None,
        patient_name_hint=None,
        report_date_hint=None,
        warnings=[],
    )
