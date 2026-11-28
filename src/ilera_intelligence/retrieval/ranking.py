"""Transparent deterministic ranking for compatible diagnostic candidates."""

from __future__ import annotations

from ilera_intelligence.schemas.clinical import CandidateMatch

_METHOD_PRIORITY = {
    "exact_terminology_code": 4,
    "approved_concept_match": 3,
    "curated_alias_match": 3,
    "lexical_similarity": 2,
    "hybrid_semantic": 1,
}


def rank_candidates(candidates: list[CandidateMatch]) -> list[CandidateMatch]:
    """Rank candidates by verification state, match tier, matching score, and recency."""

    def sort_key(item: CandidateMatch) -> tuple[int, int, float, float]:
        verified_rank = 1 if item.verification_status == "verified" else 0
        method_rank = _METHOD_PRIORITY.get(item.matching_method, 0)
        # Smaller age_days is preferred as tie-breaker only among equivalent candidates
        return (verified_rank, method_rank, item.matching_score, -item.age_days)

    return sorted(candidates, key=sort_key, reverse=True)
