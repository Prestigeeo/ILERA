"""Aggregation of sustainability and clinical review metrics across events."""

from __future__ import annotations

from datetime import UTC

from ilera_intelligence.impact.calculator import ImpactCalculator
from ilera_intelligence.impact.coefficients import ImpactCoefficientRegistry
from ilera_intelligence.schemas.modules import (
    ClassifiedMetricValue,
    ImpactAggregateRequest,
    ImpactAggregateResponse,
)


def aggregate_impact(
    *,
    calculator: ImpactCalculator,
    registry: ImpactCoefficientRegistry,
    filters: ImpactAggregateRequest,
) -> ImpactAggregateResponse:
    """Aggregate active recorded clinician decisions into transparent impact metrics."""
    entries = calculator.list_active_entries()

    filtered = []
    for entry in entries:
        ev = entry.event
        if filters.facility_ref and ev.facility_ref != filters.facility_ref:
            continue
        ts = (
            ev.decision_timestamp
            if ev.decision_timestamp.tzinfo
            else ev.decision_timestamp.replace(tzinfo=UTC)
        )
        if filters.start_time:
            st = filters.start_time if filters.start_time.tzinfo else filters.start_time.replace(tzinfo=UTC)
            if ts < st:
                continue
        if filters.end_time:
            et = filters.end_time if filters.end_time.tzinfo else filters.end_time.replace(tzinfo=UTC)
            if ts > et:
                continue
        filtered.append(entry)

    avoided_count = sum(1 for e in filtered if e.response.counted_as_avoided_repeat)
    repeat_count = sum(1 for e in filtered if e.response.counted_as_clinically_necessary_repeat)
    other_count = len(filtered) - avoided_count - repeat_count

    ngn_values = [
        float(e.response.estimated_patient_savings_ngn.value)
        for e in filtered
        if e.response.counted_as_avoided_repeat and e.response.estimated_patient_savings_ngn.value is not None
    ]
    co2_values = [
        float(e.response.estimated_co2e_avoided_grams.value)
        for e in filtered
        if e.response.counted_as_avoided_repeat and e.response.estimated_co2e_avoided_grams.value is not None
    ]
    cons_values = [
        int(e.response.estimated_consumables_avoided.value)
        for e in filtered
        if e.response.counted_as_avoided_repeat and e.response.estimated_consumables_avoided.value is not None
    ]
    waste_values = [
        float(e.response.estimated_waste_mass_avoided_grams.value)
        for e in filtered
        if e.response.counted_as_avoided_repeat
        and e.response.estimated_waste_mass_avoided_grams.value is not None
    ]
    kwh_values = [
        float(e.response.estimated_electricity_avoided_kwh.value)
        for e in filtered
        if e.response.counted_as_avoided_repeat
        and e.response.estimated_electricity_avoided_kwh.value is not None
    ]

    return ImpactAggregateResponse(
        facility_ref=filters.facility_ref,
        total_decision_events=len(filtered),
        avoided_repeat_tests=ClassifiedMetricValue(
            value=avoided_count,
            unit="tests",
            classification="Observed",
            source_or_note="Confirmed REUSED_PRIOR_RESULT with otherwise_planned=true and repeat_order_performed=false.",
        ),
        clinically_necessary_repeats=ClassifiedMetricValue(
            value=repeat_count,
            unit="tests",
            classification="Observed",
            source_or_note="Clinician-confirmed necessary repeats (zero penalty, zero avoided savings).",
        ),
        deferred_or_rejected_reviews=ClassifiedMetricValue(
            value=other_count,
            unit="events",
            classification="Observed",
            source_or_note="Deferred reviews or rejected historical matches.",
        ),
        estimated_gross_patient_savings_ngn=ClassifiedMetricValue(
            value=round(sum(ngn_values), 2) if ngn_values else (0.0 if avoided_count == 0 else None),
            unit="NGN",
            classification="Estimated" if ngn_values or avoided_count == 0 else "Unavailable",
            source_or_note="Sum of facility or synthetic proxy fees for confirmed avoided tests.",
        ),
        estimated_co2e_avoided_grams=ClassifiedMetricValue(
            value=round(sum(co2_values), 2) if co2_values else (0.0 if avoided_count == 0 else None),
            unit="gCO2e",
            classification="Estimated"
            if co2_values
            else ("Observed" if avoided_count == 0 else "Unavailable"),
            source_or_note="Sum of McAlister et al. (2020) LCA factors for covered tests only.",
        ),
        estimated_consumables_avoided=ClassifiedMetricValue(
            value=sum(cons_values) if cons_values else (0 if avoided_count == 0 else None),
            unit="collection_sets",
            classification="Estimated"
            if cons_values
            else ("Observed" if avoided_count == 0 else "Unavailable"),
            source_or_note="Estimated standalone specimen collection consumable sets avoided.",
        ),
        estimated_waste_mass_avoided_grams=ClassifiedMetricValue(
            value=round(sum(waste_values), 2) if waste_values else None,
            unit="g",
            classification="Estimated" if waste_values else "Unavailable",
            source_or_note="Unavailable unless verified per-test waste mass coefficients are supplied.",
        ),
        estimated_electricity_avoided_kwh=ClassifiedMetricValue(
            value=round(sum(kwh_values), 4) if kwh_values else None,
            unit="kWh",
            classification="Estimated" if kwh_values else "Unavailable",
            source_or_note="Unavailable: base-load analyzer power is not avoided per single skipped test.",
        ),
        estimated_admin_minutes_saved=ClassifiedMetricValue(
            value=None,
            unit="minutes",
            classification="Unavailable",
            source_or_note="Reported separately from controlled registration timing runs; not assumed per lab event.",
        ),
        coefficient_version=registry.version,
        lifecycle_caveats=list(registry.lifecycle_caveats),
        source_event_ids=[e.event.decision_event_id for e in filtered],
    )
