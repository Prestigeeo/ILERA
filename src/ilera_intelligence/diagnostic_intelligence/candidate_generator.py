"""End-to-end diagnostic history candidate matching pipeline (Module C)."""

from __future__ import annotations

from datetime import UTC, datetime

from ilera_intelligence.diagnostic_intelligence.eligibility import check_clinical_compatibility
from ilera_intelligence.diagnostic_intelligence.explainability import (
    build_candidate_limitations,
    build_overall_explanation,
)
from ilera_intelligence.diagnostic_intelligence.policy import ReviewPolicyEngine
from ilera_intelligence.retrieval.filters import filter_authorized_records
from ilera_intelligence.retrieval.lexical import lexical_similarity
from ilera_intelligence.retrieval.ranking import rank_candidates
from ilera_intelligence.retrieval.semantic import CharNgramSemanticRetriever
from ilera_intelligence.schemas.clinical import (
    CandidateMatch,
    DiagnosticMatchRequest,
    DiagnosticMatchResponse,
    ExcludedCandidateNote,
    MatchClassification,
    TerminologyNormalizeRequest,
)
from ilera_intelligence.terminology.normalizer import TerminologyNormalizer
from ilera_intelligence.terminology.terminology_store import ClinicalConcept, TerminologyStore


class DiagnosticCandidateEngine:
    """Explainable hybrid historical diagnostic matcher with safety abstention."""

    def __init__(
        self,
        *,
        store: TerminologyStore,
        normalizer: TerminologyNormalizer,
        policy_engine: ReviewPolicyEngine,
        enable_semantic_fallback: bool = True,
        model_version: str = "ilera-matcher-v1.0",
    ) -> None:
        self._store = store
        self._normalizer = normalizer
        self._policy_engine = policy_engine
        self._enable_semantic = enable_semantic_fallback
        self._model_version = model_version
        corpus = [c.canonical_name for c in store.all_concepts()] + [
            alias for alias, _ in store.all_alias_pairs()
        ]
        self._semantic = CharNgramSemanticRetriever(corpus)

    def _resolve_concept(
        self, *, name: str, code: str | None, specimen: str | None, req_id: str
    ) -> tuple[ClinicalConcept | None, bool, str]:
        norm = self._normalizer.normalize(
            TerminologyNormalizeRequest(
                request_id=req_id,
                test_name=name,
                terminology_code=code,
                specimen=specimen,
            )
        )
        concept = self._store.get_by_id(norm.canonical_concept_id) if norm.canonical_concept_id else None
        return concept, norm.ambiguous, norm.mapping_method

    def match(
        self,
        *,
        req: DiagnosticMatchRequest,
        authorized_patient_ref: str,
    ) -> DiagnosticMatchResponse:
        """Identify explainable historical candidates within authorized patient scope."""
        now = req.request_timestamp or datetime.now(tz=UTC)
        if now.tzinfo is None:
            now = now.replace(tzinfo=UTC)

        # 1. Enforce patient scope and exclude cancelled/entered-in-error/superseded
        filter_res = filter_authorized_records(
            records=req.authorized_records,
            authorized_patient_ref=authorized_patient_ref,
        )
        excluded: list[ExcludedCandidateNote] = list(filter_res.excluded)

        # 2. Normalize requested test
        req_concept, req_ambiguous, _ = self._resolve_concept(
            name=req.requested_test.name,
            code=req.requested_test.terminology_code,
            specimen=req.requested_test.specimen,
            req_id=req.request_id,
        )

        if req_ambiguous and req_concept is None:
            return DiagnosticMatchResponse(
                request_id=req.request_id,
                patient_ref=authorized_patient_ref,
                encounter_ref=req.encounter_ref,
                status="INSUFFICIENT_CONTEXT",
                normalized_requested_test=None,
                requested_terminology_code=req.requested_test.terminology_code,
                candidates=[],
                excluded_records=excluded,
                model_version=self._model_version,
                policy_version=self._policy_engine.version,
                explanation=build_overall_explanation(status="INSUFFICIENT_CONTEXT", candidates=[]),
                limitations=[
                    "Requested test name is ambiguous; specify full assay name and specimen.",
                    "Historical matching does not establish clinical suitability.",
                ],
            )

        candidates: list[CandidateMatch] = []
        for rec in filter_res.eligible_records:
            rec_concept, rec_ambiguous, _ = self._resolve_concept(
                name=rec.test_name,
                code=rec.terminology_code,
                specimen=rec.specimen,
                req_id=f"{req.request_id}_{rec.record_id}",
            )
            if rec_ambiguous and rec_concept is None:
                excluded.append(
                    ExcludedCandidateNote(
                        record_id=rec.record_id,
                        test_name=rec.test_name,
                        exclusion_reason="Historical test label is ambiguous and lacks disambiguating specimen.",
                    )
                )
                continue

            compat = check_clinical_compatibility(
                requested_test=req.requested_test,
                requested_concept=req_concept,
                record=rec,
                record_concept=rec_concept,
            )
            if not compat.compatible:
                excluded.append(
                    ExcludedCandidateNote(
                        record_id=rec.record_id,
                        test_name=rec.test_name,
                        exclusion_reason=compat.reason,
                    )
                )
                continue

            # Determine match tier & score
            match_method: str | None = None
            score = 0.0
            reasons: list[str] = []

            if (
                req.requested_test.terminology_code
                and rec.terminology_code
                and req.requested_test.terminology_code == rec.terminology_code
            ):
                match_method = "exact_terminology_code"
                score = 1.0
                reasons.append(f"Exact LOINC code match ({rec.terminology_code})")
            elif (
                req_concept is not None
                and rec_concept is not None
                and req_concept.concept_id == rec_concept.concept_id
            ):
                match_method = "approved_concept_match"
                score = 0.96
                reasons.append(f"Normalized to equivalent concept '{req_concept.canonical_name}'")
            elif req_concept is None and rec_concept is None:
                # Only allow lexical/semantic fallback when neither mapped to conflicting curated concepts
                lex = lexical_similarity(req.requested_test.name, rec.test_name)
                sem = (
                    self._semantic.similarity(req.requested_test.name, rec.test_name)
                    if self._enable_semantic
                    else 0.0
                )
                if lex >= 0.88:
                    match_method = "lexical_similarity"
                    score = lex
                    reasons.append(f"High lexical similarity ({lex}) with compatible specimen")
                elif self._enable_semantic and sem >= 0.82 and lex >= 0.72:
                    match_method = "hybrid_semantic"
                    score = round(0.5 * lex + 0.5 * sem, 4)
                    reasons.append("Hybrid character n-gram & lexical match (unmapped test term)")

            if match_method is None:
                excluded.append(
                    ExcludedCandidateNote(
                        record_id=rec.record_id,
                        test_name=rec.test_name,
                        exclusion_reason="Below clinical concept/similarity matching threshold.",
                    )
                )
                continue

            if rec.specimen:
                reasons.append(f"Compatible recorded specimen ({rec.specimen})")
            if rec.verification_status == "verified":
                reasons.append(f"Verified result issued by {rec.source_facility_name}")

            issued = rec.issued_at if rec.issued_at.tzinfo else rec.issued_at.replace(tzinfo=UTC)
            age_days = max(0.0, (now - issued).total_seconds() / 86400.0)
            category = req_concept.diagnostic_category if req_concept else rec.diagnostic_category
            policy = self._policy_engine.get_policy(category)
            cand_limits = build_candidate_limitations(
                requested_indication=req.requested_test.clinical_indication,
                record_indication=rec.clinical_indication,
                verification_status=rec.verification_status,
                age_days=age_days,
                policy=policy,
            )

            candidates.append(
                CandidateMatch(
                    record_id=rec.record_id,
                    normalized_test_name=(rec_concept.canonical_name if rec_concept else rec.test_name),
                    original_test_name=rec.test_name,
                    terminology_code=(rec_concept.terminology_code if rec_concept else rec.terminology_code),
                    terminology_system=(
                        rec_concept.terminology_system if rec_concept else rec.terminology_system
                    ),
                    source_facility_id=rec.source_facility_id,
                    source_facility_name=rec.source_facility_name,
                    issued_at=issued,
                    age_days=round(age_days, 2),
                    result_value=rec.result_value,
                    result_unit=rec.result_unit,
                    reference_range=rec.reference_range,
                    specimen=rec.specimen,
                    methodology=rec.methodology,
                    record_status=rec.record_status,
                    verification_status=rec.verification_status,
                    matching_method=match_method,
                    matching_score=score,
                    reasons=reasons,
                    limitations=cand_limits,
                    evidence_refs=[rec.record_id],
                )
            )

        ranked = rank_candidates(candidates)
        status: MatchClassification
        if not ranked:
            status = "NO_MATCH_IN_AUTHORIZED_RECORDS"
        elif all(c.verification_status != "verified" for c in ranked):
            status = "UNVERIFIED_RECORD_AVAILABLE"
        else:
            top = ranked[0]
            cat = req_concept.diagnostic_category if req_concept else "default"
            pol = self._policy_engine.get_policy(cat)
            if not req.requested_test.clinical_indication or top.age_days > pol.reference_recency_notice_days:
                status = "REVIEW_REQUIRED"
            else:
                status = "POTENTIAL_HISTORICAL_MATCH"

        return DiagnosticMatchResponse(
            request_id=req.request_id,
            patient_ref=authorized_patient_ref,
            encounter_ref=req.encounter_ref,
            status=status,
            normalized_requested_test=req_concept.canonical_name if req_concept else None,
            requested_terminology_code=req_concept.terminology_code if req_concept else None,
            candidates=ranked,
            excluded_records=excluded,
            model_version=self._model_version,
            policy_version=self._policy_engine.version,
            explanation=build_overall_explanation(status=status, candidates=ranked),
            limitations=[
                "Historical matching does not establish clinical suitability.",
                "A matching score is a retrieval signal, not a clinical probability.",
            ],
        )
