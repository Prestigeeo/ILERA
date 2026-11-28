"""Unit tests for Module E deterministic impact calculations, idempotency, and reversals."""

from datetime import UTC, datetime
from pathlib import Path

import pytest

from ilera_intelligence.core.exceptions import ConflictError
from ilera_intelligence.impact.aggregation import aggregate_impact
from ilera_intelligence.impact.calculator import ImpactCalculator
from ilera_intelligence.impact.coefficients import ImpactCoefficientRegistry
from ilera_intelligence.schemas.modules import ImpactAggregateRequest, ImpactDecisionEvent
from ilera_intelligence.terminology.normalizer import TerminologyNormalizer
from ilera_intelligence.terminology.terminology_store import TerminologyStore

REF_DIR = Path(__file__).resolve().parents[2] / "data" / "reference"


def _make_calculator() -> tuple[ImpactCalculator, ImpactCoefficientRegistry]:
    store = TerminologyStore(REF_DIR / "terminology_catalog.json")
    norm = TerminologyNormalizer(store)
    reg = ImpactCoefficientRegistry(REF_DIR / "impact_coefficients.json")
    return ImpactCalculator(registry=reg, normalizer=norm), reg


def test_avoided_repeat_counted_once_with_idempotency() -> None:
    calc, reg = _make_calculator()
    ev = ImpactDecisionEvent(
        decision_event_id="dec_001",
        encounter_ref="enc_001",
        order_ref="ord_001",
        facility_ref="facility_b",
        clinician_ref="doc_1",
        test_name="Full Blood Count",
        outcome="REUSED_PRIOR_RESULT",
        reason="Verified CBC from Facility A accepted",
        otherwise_planned=True,
        repeat_order_performed=False,
        decision_timestamp=datetime(2026, 11, 28, 10, 0, tzinfo=UTC),
    )
    first = calc.process_event(ev)
    second = calc.process_event(ev)
    assert first.counted_as_avoided_repeat is True
    assert first.idempotent_replay is False
    assert second.idempotent_replay is True
    assert first.estimated_co2e_avoided_grams.value == 116.0
    assert first.estimated_waste_mass_avoided_grams.classification == "Unavailable"

    agg = aggregate_impact(calculator=calc, registry=reg, filters=ImpactAggregateRequest())
    assert agg.avoided_repeat_tests.value == 1
    assert agg.estimated_gross_patient_savings_ngn.value == 4500.0


def test_conflicting_duplicate_event_raises_conflict() -> None:
    calc, _ = _make_calculator()
    ev = ImpactDecisionEvent(
        decision_event_id="dec_dup",
        encounter_ref="enc_1",
        order_ref="ord_1",
        facility_ref="facility_b",
        clinician_ref="doc_1",
        test_name="CBC",
        outcome="REUSED_PRIOR_RESULT",
        reason="Accepted",
        otherwise_planned=True,
        repeat_order_performed=False,
        decision_timestamp=datetime.now(tz=UTC),
    )
    calc.process_event(ev)
    with pytest.raises(ConflictError):
        calc.process_event(ev.model_copy(update={"outcome": "REPEAT_CLINICALLY_NECESSARY"}))


def test_clinically_necessary_repeat_contributes_zero_savings() -> None:
    calc, reg = _make_calculator()
    ev = ImpactDecisionEvent(
        decision_event_id="dec_repeat_001",
        encounter_ref="enc_2",
        order_ref="ord_2",
        facility_ref="facility_b",
        clinician_ref="doc_1",
        test_name="Full Blood Count",
        outcome="REPEAT_CLINICALLY_NECESSARY",
        reason="New acute fever and pallor",
        otherwise_planned=True,
        repeat_order_performed=True,
        decision_timestamp=datetime.now(tz=UTC),
    )
    res = calc.process_event(ev)
    assert res.counted_as_avoided_repeat is False
    assert res.counted_as_clinically_necessary_repeat is True
    assert res.estimated_patient_savings_ngn.value == 0.0

    agg = aggregate_impact(calculator=calc, registry=reg, filters=ImpactAggregateRequest())
    assert agg.avoided_repeat_tests.value == 0
    assert agg.clinically_necessary_repeats.value == 1


def test_reversal_removes_savings_from_aggregate() -> None:
    calc, reg = _make_calculator()
    ev = ImpactDecisionEvent(
        decision_event_id="dec_rev_target",
        encounter_ref="enc_3",
        order_ref="ord_3",
        facility_ref="facility_b",
        clinician_ref="doc_1",
        test_name="CBC",
        outcome="REUSED_PRIOR_RESULT",
        reason="Initially reused",
        otherwise_planned=True,
        repeat_order_performed=False,
        decision_timestamp=datetime.now(tz=UTC),
    )
    calc.process_event(ev)
    rev = ImpactDecisionEvent(
        decision_event_id="dec_rev_action",
        encounter_ref="enc_3",
        order_ref="ord_3",
        facility_ref="facility_b",
        clinician_ref="doc_1",
        test_name="CBC",
        outcome="REPEAT_CLINICALLY_NECESSARY",
        reason="Clinician ordered test after symptom escalation",
        is_reversal=True,
        reverses_event_id="dec_rev_target",
        decision_timestamp=datetime.now(tz=UTC),
    )
    rev_res = calc.process_event(rev)
    assert rev_res.reversed is True
    agg = aggregate_impact(calculator=calc, registry=reg, filters=ImpactAggregateRequest())
    assert agg.avoided_repeat_tests.value == 0
    assert agg.total_decision_events == 0
