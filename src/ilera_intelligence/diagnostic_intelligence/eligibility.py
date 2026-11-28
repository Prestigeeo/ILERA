"""Deterministic clinical compatibility checks that cannot be overridden by similarity."""

from __future__ import annotations

from dataclasses import dataclass

from ilera_intelligence.schemas.clinical import DiagnosticRecordInput, ProposedTestInput
from ilera_intelligence.terminology.normalizer import normalize_specimen_group
from ilera_intelligence.terminology.terminology_store import ClinicalConcept


@dataclass(frozen=True)
class CompatibilityDecision:
    """Result of clinical compatibility validation between requested test and record."""

    compatible: bool
    reason: str


def check_clinical_compatibility(
    *,
    requested_test: ProposedTestInput,
    requested_concept: ClinicalConcept | None,
    record: DiagnosticRecordInput,
    record_concept: ClinicalConcept | None,
) -> CompatibilityDecision:
    """Verify specimen, methodology, and hard-distinct clinical concept boundaries."""
    req_spec = normalize_specimen_group(requested_test.specimen)
    rec_spec = normalize_specimen_group(record.specimen)

    if req_spec and rec_spec and req_spec != rec_spec:
        return CompatibilityDecision(
            compatible=False,
            reason=f"Incompatible specimen: requested '{req_spec}' vs historical '{rec_spec}'.",
        )

    if (
        requested_test.methodology
        and record.methodology
        and requested_test.methodology.strip().lower() != record.methodology.strip().lower()
    ):
        return CompatibilityDecision(
            compatible=False,
            reason=(
                f"Incompatible methodology: requested '{requested_test.methodology}' vs "
                f"historical '{record.methodology}'."
            ),
        )

    if requested_concept is not None and record_concept is not None:
        if record_concept.concept_id in requested_concept.hard_distinct_from:
            return CompatibilityDecision(
                compatible=False,
                reason=(
                    f"Clinically distinct test: '{requested_concept.canonical_name}' is not "
                    f"interchangeable with '{record_concept.canonical_name}'."
                ),
            )
        if requested_concept.specimen_group != record_concept.specimen_group:
            return CompatibilityDecision(
                compatible=False,
                reason=(
                    f"Concept specimen mismatch: '{requested_concept.specimen_group}' vs "
                    f"'{record_concept.specimen_group}'."
                ),
            )
        if requested_concept.concept_id != record_concept.concept_id:
            return CompatibilityDecision(
                compatible=False,
                reason=(
                    f"Different canonical diagnostic concept: '{requested_concept.canonical_name}' "
                    f"vs '{record_concept.canonical_name}'."
                ),
            )

    return CompatibilityDecision(compatible=True, reason="Compatible specimen and diagnostic concept.")
