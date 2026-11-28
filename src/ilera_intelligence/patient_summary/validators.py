"""Claim-citation and clinical safety validator for optional LLM narrative outputs."""

from __future__ import annotations

import re

_CITATION_RE = re.compile(r"\[ref:([^\]]+)\]")
_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")
_FORBIDDEN_CLAIM_RE = re.compile(
    r"\b(diagnosed with|diagnosis confirmed|prescribe|start taking|no known allergies|safe to skip)\b",
    re.IGNORECASE,
)


def validate_narrative_grounding(
    *,
    narrative_text: str,
    valid_record_ids: set[str],
) -> tuple[bool, list[str], str]:
    """Verify every sentence cites valid evidence IDs and avoids forbidden diagnostic/unsafe assertions."""
    cleaned = narrative_text.strip()
    if not cleaned:
        return False, [], "Empty narrative output."
    if _FORBIDDEN_CLAIM_RE.search(cleaned):
        return (
            False,
            [],
            "Narrative contained prohibited diagnostic, prescribing, or unsafe certainty language.",
        )

    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(cleaned) if s.strip()]
    cited_ids: list[str] = []

    for sent in sentences:
        matches = _CITATION_RE.findall(sent)
        if not matches:
            return False, [], f"Uncited claim rejected: '{sent[:80]}'"
        for raw_refs in matches:
            refs = [r.strip() for r in raw_refs.split(",") if r.strip()]
            if not refs:
                return False, [], "Empty citation tag rejected."
            for ref in refs:
                if ref not in valid_record_ids:
                    return False, [], f"Hallucinated or unauthorized citation ID '{ref}' rejected."
                if ref not in cited_ids:
                    cited_ids.append(ref)

    return True, cited_ids, "Verified"
