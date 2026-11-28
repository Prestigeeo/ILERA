"""Unit tests for Module D evidence-grounded patient summaries."""

from ilera_intelligence.integrations.model_provider import SyntheticSafeMockModelProvider
from ilera_intelligence.patient_summary.builder import PatientSummaryBuilder
from ilera_intelligence.schemas.modules import PatientSummaryInputRecord, PatientSummaryRequest


def test_deterministic_summary_cites_records_and_flags_missing_and_conflicts() -> None:
    builder = PatientSummaryBuilder()
    req = PatientSummaryRequest(
        request_id="sum_1",
        patient_ref="pat_1",
        include_narrative=False,
        records=[
            PatientSummaryInputRecord(
                record_id="rec_1",
                patient_ref="pat_1",
                category="diagnostic_result",
                summary_text="CBC Hb 13.4 g/dL",
                conflict_group="hb",
            ),
            PatientSummaryInputRecord(
                record_id="rec_2",
                patient_ref="pat_1",
                category="diagnostic_result",
                summary_text="CBC Hb 10.1 g/dL",
                conflict_group="hb",
                verification_status="unverified",
            ),
            # Foreign patient record injected into payload must be dropped
            PatientSummaryInputRecord(
                record_id="rec_foreign",
                patient_ref="pat_other",
                category="allergy",
                summary_text="Penicillin allergy",
            ),
        ],
    )
    res = builder.build(req=req, authorized_patient_ref="pat_1")
    assert res.generation_mode == "deterministic_template"
    assert all("rec_foreign" not in item.evidence_refs for item in res.items)
    assert any("allergy" in msg.lower() for msg in res.missing_information)
    assert len(res.conflicting_information) == 1
    assert res.unverified_records_note is not None


def test_hallucinated_llm_narrative_falls_back_safely() -> None:
    bad_provider = SyntheticSafeMockModelProvider(
        override_text="Patient has no known allergies and is diagnosed with anemia."
    )
    builder = PatientSummaryBuilder(model_provider=bad_provider)
    req = PatientSummaryRequest(
        request_id="sum_2",
        patient_ref="pat_1",
        include_narrative=True,
        records=[
            PatientSummaryInputRecord(
                record_id="rec_1",
                patient_ref="pat_1",
                category="diagnostic_result",
                summary_text="CBC Hb 13.4 g/dL",
            )
        ],
    )
    res = builder.build(req=req, authorized_patient_ref="pat_1")
    assert res.generation_mode == "deterministic_template"
    assert any("rejected by grounding validator" in lim for lim in res.limitations)


def test_valid_cited_narrative_passes_validation() -> None:
    good_provider = SyntheticSafeMockModelProvider()
    builder = PatientSummaryBuilder(model_provider=good_provider)
    req = PatientSummaryRequest(
        request_id="sum_3",
        patient_ref="pat_1",
        include_narrative=True,
        records=[
            PatientSummaryInputRecord(
                record_id="rec_1",
                patient_ref="pat_1",
                category="diagnostic_result",
                summary_text="CBC Hb 13.4 g/dL",
            )
        ],
    )
    res = builder.build(req=req, authorized_patient_ref="pat_1")
    assert res.generation_mode == "grounded_narrative_validated"
    assert res.narrative_citations == ["rec_1"]
