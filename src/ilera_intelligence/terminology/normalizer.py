"""Hybrid clinical terminology normalization with ambiguity and specimen guards."""

from __future__ import annotations

import re
import unicodedata

from rapidfuzz import fuzz

from ilera_intelligence.schemas.clinical import (
    TerminologyCandidate,
    TerminologyNormalizeRequest,
    TerminologyNormalizeResponse,
)
from ilera_intelligence.terminology.terminology_store import ClinicalConcept, TerminologyStore
from ilera_intelligence.terminology.unit_normalizer import normalize_measurement

_PUNCT_RE = re.compile(r"[^\w\s/+&-]+")
_WHITESPACE_RE = re.compile(r"\s+")

_SPECIMEN_GROUP_MAP: dict[str, str] = {
    "blood": "whole_blood",
    "whole blood": "whole_blood",
    "edta blood": "whole_blood",
    "capillary blood": "whole_blood",
    "serum": "serum_or_plasma",
    "plasma": "serum_or_plasma",
    "serum or plasma": "serum_or_plasma",
    "urine": "urine",
    "random urine": "urine",
    "midstream urine": "urine",
}


def clean_test_text(text: str) -> str:
    """Apply Unicode NFKC, punctuation cleanup, and lowercase normalization."""
    normalized = unicodedata.normalize("NFKC", text)
    normalized = _PUNCT_RE.sub(" ", normalized)
    normalized = _WHITESPACE_RE.sub(" ", normalized).strip().lower()
    return normalized


def normalize_specimen_group(specimen: str | None) -> str | None:
    """Map specimen string to canonical specimen group."""
    if not specimen:
        return None
    cleaned = clean_test_text(specimen)
    return _SPECIMEN_GROUP_MAP.get(cleaned, cleaned)


class TerminologyNormalizer:
    """Hybrid terminology normalizer: exact LOINC -> curated alias -> lexical with safety guards."""

    def __init__(self, store: TerminologyStore, lexical_threshold: float = 0.84) -> None:
        self._store = store
        self._lexical_threshold = lexical_threshold

    def _resolve_by_specimen_disambiguation(
        self, candidate_ids: list[str], specimen_group: str | None
    ) -> ClinicalConcept | None:
        if not specimen_group:
            return None
        matched = [
            concept
            for cid in candidate_ids
            if (concept := self._store.get_by_id(cid)) is not None
            and concept.specimen_group == specimen_group
        ]
        if len(matched) == 1:
            return matched[0]
        return None

    def normalize(self, req: TerminologyNormalizeRequest) -> TerminologyNormalizeResponse:
        """Normalize test name and optional measurement into standardized clinical concept."""
        cleaned = clean_test_text(req.test_name)
        req_specimen_group = normalize_specimen_group(req.specimen)
        limitations: list[str] = []

        # 1. Exact terminology code lookup (if provided)
        if req.terminology_code:
            by_code = self._store.get_by_code(req.terminology_code)
            if by_code is not None:
                if req_specimen_group and req_specimen_group != by_code.specimen_group:
                    return self._abstain_response(
                        req=req,
                        reason=(
                            f"Specimen '{req.specimen}' conflicts with LOINC code "
                            f"{by_code.terminology_code} ({by_code.specimen_group})."
                        ),
                    )
                return self._build_resolved_response(
                    req=req,
                    concept=by_code,
                    method="exact_terminology_code",
                    score=1.0,
                    limitations=limitations,
                )

        # 2. Ambiguous shorthand guard (e.g. "BS", "bilirubin", "creatinine", "glucose")
        if cleaned in self._store.ambiguous_shorthands:
            cand_ids = self._store.ambiguous_shorthands[cleaned]
            disambiguated = self._resolve_by_specimen_disambiguation(cand_ids, req_specimen_group)
            if disambiguated is not None:
                return self._build_resolved_response(
                    req=req,
                    concept=disambiguated,
                    method="specimen_disambiguated_shorthand",
                    score=0.95,
                    limitations=limitations,
                )
            return self._ambiguous_response(req=req, candidate_ids=cand_ids)

        # 3. Exact canonical name or curated alias match
        exact_alias = self._store.get_by_exact_alias(cleaned)
        if exact_alias is not None:
            if req_specimen_group and req_specimen_group != exact_alias.specimen_group:
                # Special check: e.g. "Serum Creatinine" passed with specimen="urine" -> conflict!
                return self._abstain_response(
                    req=req,
                    reason=(
                        f"Specimen '{req.specimen}' conflicts with concept "
                        f"'{exact_alias.canonical_name}' ({exact_alias.specimen_group})."
                    ),
                )
            return self._build_resolved_response(
                req=req,
                concept=exact_alias,
                method="curated_alias_match",
                score=1.0,
                limitations=limitations,
            )

        # 4. Lexical candidate retrieval via RapidFuzz
        best_scores: dict[str, float] = {}
        for alias, cid in self._store.all_alias_pairs():
            concept = self._store.get_by_id(cid)
            if concept is None:
                continue
            if req_specimen_group and concept.specimen_group != req_specimen_group:
                continue
            ratio = fuzz.token_sort_ratio(cleaned, alias) / 100.0
            if ratio > best_scores.get(cid, 0.0):
                best_scores[cid] = ratio

        ranked = sorted(best_scores.items(), key=lambda x: x[1], reverse=True)
        if not ranked or ranked[0][1] < self._lexical_threshold:
            return self._abstain_response(
                req=req,
                reason="No high-confidence curated or lexical match in LOINC reference subset.",
            )

        top_cid, top_score = ranked[0]
        top_concept = self._store.get_by_id(top_cid)
        assert top_concept is not None

        # Guard against close lexical competitors that are hard-distinct
        if len(ranked) > 1:
            second_cid, second_score = ranked[1]
            if (top_score - second_score) < 0.08 and second_cid in top_concept.hard_distinct_from:
                return self._ambiguous_response(
                    req=req, candidate_ids=[top_cid, second_cid], score_map=dict(ranked[:3])
                )

        limitations.append("Matched via lexical similarity; confirm canonical concept.")
        return self._build_resolved_response(
            req=req,
            concept=top_concept,
            method="lexical_similarity",
            score=round(top_score, 4),
            limitations=limitations,
        )

    def _build_resolved_response(
        self,
        *,
        req: TerminologyNormalizeRequest,
        concept: ClinicalConcept,
        method: str,
        score: float,
        limitations: list[str],
    ) -> TerminologyNormalizeResponse:
        unit_res = normalize_measurement(
            value=req.result_value,
            unit=req.result_unit,
            target_unit=req.target_unit,
            analyte_family=concept.analyte_family,
        )
        if unit_res.conversion_note:
            limitations.append(unit_res.conversion_note)
        return TerminologyNormalizeResponse(
            request_id=req.request_id,
            original_test_name=req.test_name,
            normalized_test_name=concept.canonical_name,
            canonical_concept_id=concept.concept_id,
            diagnostic_category=concept.diagnostic_category,
            specimen_group=concept.specimen_group,
            original_result=unit_res.original_value,
            original_unit=unit_res.original_unit,
            normalized_result=unit_res.normalized_value,
            normalized_unit=unit_res.normalized_unit,
            terminology_system=concept.terminology_system,
            terminology_code=concept.terminology_code,
            terminology_version=self._store.version,
            mapping_method=method,
            mapping_quality_score=score,
            ambiguous=False,
            abstained=False,
            review_required=True,
            unit_conversion_note=unit_res.conversion_note,
            limitations=limitations,
        )

    def _ambiguous_response(
        self,
        *,
        req: TerminologyNormalizeRequest,
        candidate_ids: list[str],
        score_map: dict[str, float] | None = None,
    ) -> TerminologyNormalizeResponse:
        candidates: list[TerminologyCandidate] = []
        for cid in candidate_ids:
            concept = self._store.get_by_id(cid)
            if concept is None:
                continue
            candidates.append(
                TerminologyCandidate(
                    concept_id=concept.concept_id,
                    canonical_name=concept.canonical_name,
                    terminology_system=concept.terminology_system,
                    terminology_code=concept.terminology_code,
                    specimen_group=concept.specimen_group,
                    matching_score=round(score_map.get(cid, 0.5), 4) if score_map else 0.5,
                )
            )
        return TerminologyNormalizeResponse(
            request_id=req.request_id,
            original_test_name=req.test_name,
            normalized_test_name=None,
            canonical_concept_id=None,
            diagnostic_category=None,
            specimen_group=normalize_specimen_group(req.specimen),
            original_result=req.result_value,
            original_unit=req.result_unit,
            normalized_result=req.result_value,
            normalized_unit=req.result_unit,
            terminology_version=self._store.version,
            mapping_method="abstained_ambiguous",
            mapping_quality_score=0.0,
            ambiguous=True,
            abstained=True,
            review_required=True,
            alternative_candidates=candidates,
            limitations=[
                "Input test name is clinically ambiguous across distinct assays or specimens; clinician clarification required."
            ],
        )

    def _abstain_response(
        self, *, req: TerminologyNormalizeRequest, reason: str
    ) -> TerminologyNormalizeResponse:
        return TerminologyNormalizeResponse(
            request_id=req.request_id,
            original_test_name=req.test_name,
            normalized_test_name=None,
            canonical_concept_id=None,
            diagnostic_category=None,
            specimen_group=normalize_specimen_group(req.specimen),
            original_result=req.result_value,
            original_unit=req.result_unit,
            normalized_result=req.result_value,
            normalized_unit=req.result_unit,
            terminology_version=self._store.version,
            mapping_method="abstained_unmatched",
            mapping_quality_score=0.0,
            ambiguous=False,
            abstained=True,
            review_required=True,
            limitations=[reason],
        )
