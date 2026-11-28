"""Versioned evidence bundle builder with strict patient isolation and conflict detection (Module D)."""

from __future__ import annotations

from dataclasses import dataclass

from ilera_intelligence.schemas.modules import ClinicalSummaryItem, PatientSummaryInputRecord

_CORE_SUMMARY_CATEGORIES = (
    (
        "allergy",
        "No allergy records available in authorized history (does not confirm absence of allergies).",
    ),
    ("chronic_condition", "No documented chronic conditions available in authorized history."),
    ("current_medication", "No active medication records available in authorized history."),
    ("diagnostic_result", "No recent diagnostic results available in authorized history."),
)


@dataclass(frozen=True)
class EvidenceBundle:
    """Authorized, patient-scoped evidence bundle prepared for deterministic or LLM summary."""

    version: str
    patient_ref: str
    items: list[ClinicalSummaryItem]
    missing_information: list[str]
    conflicting_information: list[str]
    unverified_count: int


def build_evidence_bundle(
    *,
    patient_ref: str,
    records: list[PatientSummaryInputRecord],
    bundle_version: str = "ilera-evidence-bundle-v1.0",
) -> EvidenceBundle:
    """Filter authorized records, construct cited items, and surface missing/conflicting info."""
    scoped = [r for r in records if r.patient_ref == patient_ref]
    items: list[ClinicalSummaryItem] = []
    present_categories: set[str] = set()
    conflict_groups: dict[str, set[str]] = {}
    unverified_count = 0

    for rec in scoped:
        present_categories.add(rec.category)
        if rec.verification_status != "verified":
            unverified_count += 1
        if rec.conflict_group:
            conflict_groups.setdefault(rec.conflict_group, set()).add(rec.summary_text.strip())

        items.append(
            ClinicalSummaryItem(
                category=rec.category,
                statement=rec.summary_text.strip(),
                recorded_date=rec.recorded_date,
                verification_status=rec.verification_status,
                evidence_refs=[rec.record_id],
            )
        )

    missing = [note for cat, note in _CORE_SUMMARY_CATEGORIES if cat not in present_categories]
    conflicts = [
        f"Conflicting records detected in '{group}': {'; '.join(sorted(statements))}"
        for group, statements in sorted(conflict_groups.items())
        if len(statements) > 1
    ]

    return EvidenceBundle(
        version=bundle_version,
        patient_ref=patient_ref,
        items=items,
        missing_information=missing,
        conflicting_information=conflicts,
        unverified_count=unverified_count,
    )
