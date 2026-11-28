"""Clinical safety regression tests covering hard negatives, status exclusion, and abstention."""

from datetime import UTC, datetime, timedelta
from pathlib import Path

from ilera_intelligence.diagnostic_intelligence.candidate_generator import DiagnosticCandidateEngine
from ilera_intelligence.diagnostic_intelligence.policy import ReviewPolicyEngine
from ilera_intelligence.schemas.clinical import (
    DiagnosticMatchRequest,
    DiagnosticRecordInput,
    ProposedTestInput,
)
from ilera_intelligence.terminology.normalizer import TerminologyNormalizer
from ilera_intelligence.terminology.terminology_store import TerminologyStore

REF_DIR = Path(__file__).resolve().parents[2] / "data" / "reference"


def _make_engine() -> DiagnosticCandidateEngine:
    store = TerminologyStore(REF_DIR / "terminology_catalog.json")
    norm = TerminologyNormalizer(store)
    pol = ReviewPolicyEngine(REF_DIR / "review_policies.json")
    return DiagnosticCandidateEngine(store=store, normalizer=norm, policy_engine=pol)


def _record(
    record_id: str,
    test_name: str,
    specimen: str,
    *,
    patient_ref: str = "pat_safe_1",
    record_status: str = "final",
    verification_status: str = "verified",
    days_ago: int = 3,
) -> DiagnosticRecordInput:
    return DiagnosticRecordInput(
        record_id=record_id,
        patient_ref=patient_ref,
        source_facility_id="facility_a",
        source_facility_name="Facility A (Synthetic)",
        test_name=test_name,
        specimen=specimen,
        result_value="95",
        result_unit="mg/dL",
        issued_at=datetime.now(tz=UTC) - timedelta(days=days_ago),
        record_status=record_status,  # type: ignore[arg-type]
        verification_status=verification_status,  # type: ignore[arg-type]
    )


def test_hard_negative_clinical_distinctions_never_match() -> None:
    engine = _make_engine()
    pairs = [
        ("Fasting Blood Glucose", "serum", "Random Blood Glucose", "serum"),
        ("Serum Creatinine", "serum", "Urine Creatinine", "urine"),
        ("Direct Bilirubin", "serum", "Total Bilirubin", "serum"),
        ("HbA1c", "whole blood", "Fasting Blood Glucose", "serum"),
        ("Complete Blood Count", "whole blood", "PCV", "whole blood"),
    ]
    for idx, (req_name, req_spec, hist_name, hist_spec) in enumerate(pairs):
        req = DiagnosticMatchRequest(
            request_id=f"hn_{idx}",
            patient_ref="pat_safe_1",
            encounter_ref="enc_1",
            requested_test=ProposedTestInput(name=req_name, specimen=req_spec, clinical_indication="Check"),
            authorized_records=[_record(f"rec_{idx}", hist_name, hist_spec)],
        )
        resp = engine.match(req=req, authorized_patient_ref="pat_safe_1")
        assert resp.candidates == [], f"False match for {req_name} vs {hist_name}"
        assert resp.status == "NO_MATCH_IN_AUTHORIZED_RECORDS"


def test_unverified_and_superseded_handling() -> None:
    engine = _make_engine()
    req = DiagnosticMatchRequest(
        request_id="unv_1",
        patient_ref="pat_safe_1",
        encounter_ref="enc_1",
        requested_test=ProposedTestInput(name="FBC", specimen="whole blood", clinical_indication="Check"),
        authorized_records=[
            _record("rec_err", "CBC", "whole blood", record_status="entered-in-error"),
            _record("rec_sup", "CBC", "whole blood", record_status="superseded"),
            _record(
                "rec_unv",
                "Complete Blood Count",
                "whole blood",
                record_status="preliminary",
                verification_status="unverified",
            ),
        ],
    )
    resp = engine.match(req=req, authorized_patient_ref="pat_safe_1")
    assert resp.status == "UNVERIFIED_RECORD_AVAILABLE"
    assert [c.record_id for c in resp.candidates] == ["rec_unv"]
    assert {e.record_id for e in resp.excluded_records} == {"rec_err", "rec_sup"}


def test_missing_context_and_ambiguous_request_abstains() -> None:
    engine = _make_engine()
    req = DiagnosticMatchRequest(
        request_id="amb_1",
        patient_ref="pat_safe_1",
        encounter_ref="enc_1",
        requested_test=ProposedTestInput(name="BS", specimen=None),
        authorized_records=[_record("rec_1", "Fasting Blood Glucose", "serum")],
    )
    resp = engine.match(req=req, authorized_patient_ref="pat_safe_1")
    assert resp.status == "INSUFFICIENT_CONTEXT"
    assert resp.candidates == []
    assert resp.clinical_review_required is True
