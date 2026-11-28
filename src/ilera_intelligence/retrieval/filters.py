"""Authorized record filtering before retrieval and ranking."""

from __future__ import annotations

from dataclasses import dataclass

from ilera_intelligence.schemas.clinical import DiagnosticRecordInput, ExcludedCandidateNote

_EXCLUDED_STATUSES = {"cancelled", "entered-in-error", "superseded"}


@dataclass(frozen=True)
class FilterResult:
    """Result of patient-scope and lifecycle status filtering."""

    eligible_records: list[DiagnosticRecordInput]
    excluded: list[ExcludedCandidateNote]


def filter_authorized_records(
    *,
    records: list[DiagnosticRecordInput],
    authorized_patient_ref: str,
) -> FilterResult:
    """Enforce strict patient scope and exclude cancelled, erroneous, or superseded records."""
    eligible: list[DiagnosticRecordInput] = []
    excluded: list[ExcludedCandidateNote] = []

    for rec in records:
        if rec.patient_ref != authorized_patient_ref:
            # Never leak details of cross-patient records; omit from candidate output entirely
            continue
        if rec.record_status in _EXCLUDED_STATUSES:
            excluded.append(
                ExcludedCandidateNote(
                    record_id=rec.record_id,
                    test_name=rec.test_name,
                    exclusion_reason=f"Record status is '{rec.record_status}' and excluded from reuse candidates.",
                )
            )
            continue
        eligible.append(rec)

    return FilterResult(eligible_records=eligible, excluded=excluded)
