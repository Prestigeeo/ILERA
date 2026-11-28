"""Structured clinician-facing explanations and provenance builder."""

from __future__ import annotations

from ilera_intelligence.diagnostic_intelligence.policy import CategoryReviewPolicy
from ilera_intelligence.schemas.clinical import CandidateMatch, MatchClassification


def build_candidate_limitations(
    *,
    requested_indication: str | None,
    record_indication: str | None,
    verification_status: str,
    age_days: float,
    policy: CategoryReviewPolicy,
) -> list[str]:
    """Assemble explicit limitations so clinicians never infer suitability from recency alone."""
    limitations: list[str] = []
    if verification_status != "verified":
        limitations.append(
            f"Record verification status is '{verification_status}'; confirm source before clinical reliance."
        )
    if not requested_indication:
        limitations.append("Current clinical indication unavailable.")
    if not record_indication:
        limitations.append("Historical clinical indication unavailable.")
    if age_days > policy.reference_recency_notice_days:
        limitations.append(
            f"Result is {round(age_days, 1)} days old (exceeds {policy.reference_recency_notice_days}-day "
            "demo review notice window); assess interval clinical changes."
        )
    limitations.append(policy.evidence_source)
    return limitations


def build_overall_explanation(
    *,
    status: MatchClassification,
    candidates: list[CandidateMatch],
) -> str:
    """Create concise, clinician-safe explanation summarizing match outcome."""
    if status == "INSUFFICIENT_CONTEXT":
        return (
            "Proposed test terminology or specimen context is ambiguous. Clarify exact test "
            "and specimen before relying on historical matching."
        )
    if status == "NO_MATCH_IN_AUTHORIZED_RECORDS":
        return (
            "No compatible historical diagnostic results were found in the patient's authorized "
            "records. Proceed with standard clinical ordering."
        )
    top = candidates[0]
    age_str = f"{round(top.age_days, 1)} days ago"
    if status == "UNVERIFIED_RECORD_AVAILABLE":
        return (
            f"A potentially relevant historical record ({top.normalized_test_name}) from "
            f"{top.source_facility_name} issued {age_str} is marked '{top.verification_status}'. "
            "Verify source provenance and clinical appropriateness before use."
        )
    return (
        f"A prior {top.normalized_test_name} result ({top.verification_status}) from "
        f"{top.source_facility_name} was issued {age_str}. Historical matching does not establish "
        "clinical suitability; a qualified clinician must review current symptoms and indication."
    )
