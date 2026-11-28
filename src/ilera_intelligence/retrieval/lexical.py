"""Lexical similarity scoring for diagnostic test names."""

from __future__ import annotations

from rapidfuzz import fuzz

from ilera_intelligence.terminology.normalizer import clean_test_text


def lexical_similarity(query_name: str, candidate_name: str) -> float:
    """Compute normalized [0, 1] token-sort lexical similarity."""
    q = clean_test_text(query_name)
    c = clean_test_text(candidate_name)
    if not q or not c:
        return 0.0
    if q == c:
        return 1.0
    return round(fuzz.token_sort_ratio(q, c) / 100.0, 4)
