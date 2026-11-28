"""Idempotent single-event impact calculator with reversal support."""

from __future__ import annotations

from dataclasses import dataclass
from threading import Lock

from ilera_intelligence.core.exceptions import ConflictError
from ilera_intelligence.impact.coefficients import ImpactCoefficientRegistry, ResourceCoefficient
from ilera_intelligence.schemas.clinical import ImpactClassification, TerminologyNormalizeRequest
from ilera_intelligence.schemas.modules import (
    ClassifiedMetricValue,
    ImpactDecisionEvent,
    ImpactSingleResponse,
)
from ilera_intelligence.terminology.normalizer import TerminologyNormalizer


def _unavailable_metric(unit: str, note: str) -> ClassifiedMetricValue:
    return ClassifiedMetricValue(
        value=None,
        unit=unit,
        classification="Unavailable",
        source_or_note=note,
    )


@dataclass
class RecordedImpactEntry:
    """Stored idempotent impact calculation for auditability and aggregation."""

    event: ImpactDecisionEvent
    response: ImpactSingleResponse
    reversed_by_event_id: str | None = None
    active: bool = True


class ImpactCalculator:
    """Calculates deterministic resource savings only for confirmed avoided repeat tests."""

    def __init__(
        self,
        *,
        registry: ImpactCoefficientRegistry,
        normalizer: TerminologyNormalizer,
    ) -> None:
        self._registry = registry
        self._normalizer = normalizer
        self._lock = Lock()
        self._entries: dict[str, RecordedImpactEntry] = {}

    def _resolve_concept_id(self, event: ImpactDecisionEvent) -> str | None:
        if event.canonical_concept_id:
            return event.canonical_concept_id
        norm = self._normalizer.normalize(
            TerminologyNormalizeRequest(
                request_id=f"impact_{event.decision_event_id}",
                test_name=event.test_name,
            )
        )
        return norm.canonical_concept_id

    def _compute_metrics(
        self,
        *,
        event: ImpactDecisionEvent,
        concept_id: str | None,
        coeff: ResourceCoefficient | None,
        counted_avoided: bool,
    ) -> tuple[
        ClassifiedMetricValue,
        ClassifiedMetricValue,
        ClassifiedMetricValue,
        ClassifiedMetricValue,
        ClassifiedMetricValue,
        list[str],
    ]:
        notes: list[str] = []
        if not counted_avoided:
            zero_note = (
                "Clinically necessary repeat test (zero avoided-resource savings)."
                if event.outcome == "REPEAT_CLINICALLY_NECESSARY"
                else "Event did not confirm an avoided planned repeat test."
            )
            return (
                ClassifiedMetricValue(
                    value=0.0, unit="NGN", classification="Observed", source_or_note=zero_note
                ),
                ClassifiedMetricValue(
                    value=0.0, unit="gCO2e", classification="Observed", source_or_note=zero_note
                ),
                ClassifiedMetricValue(
                    value=0, unit="sets", classification="Observed", source_or_note=zero_note
                ),
                _unavailable_metric("g", zero_note),
                _unavailable_metric("kWh", zero_note),
                [zero_note],
            )

        # Patient fee savings
        if event.unit_price_ngn is not None:
            price_cls: ImpactClassification = "Estimated" if event.price_is_proxy else "Observed"
            price_note = "Facility-supplied proxy fee" if event.price_is_proxy else "Documented facility fee"
            savings_ngn = ClassifiedMetricValue(
                value=round(event.unit_price_ngn, 2),
                unit="NGN",
                classification=price_cls,
                source_or_note=price_note,
            )
        elif coeff and coeff.proxy_price_ngn is not None:
            savings_ngn = ClassifiedMetricValue(
                value=round(coeff.proxy_price_ngn, 2),
                unit="NGN",
                classification="Estimated",
                source_or_note="Synthetic Nigerian facility proxy fee (not observed billing data)",
            )
        else:
            savings_ngn = _unavailable_metric("NGN", "No documented or proxy fee available for this test.")

        # CO2e
        if coeff and coeff.co2e_grams is not None:
            co2e = ClassifiedMetricValue(
                value=round(coeff.co2e_grams, 2),
                unit="gCO2e",
                classification="Estimated",
                source_or_note=f"{coeff.co2e_source} (95% CI: {coeff.co2e_lower_grams}-{coeff.co2e_upper_grams} g)",
            )
        else:
            co2e = _unavailable_metric(
                "gCO2e",
                f"No peer-reviewed per-test LCA CO2e coefficient available for '{concept_id or event.test_name}'.",
            )

        # Consumables
        if coeff and coeff.consumables_count is not None:
            consumables = ClassifiedMetricValue(
                value=coeff.consumables_count,
                unit=coeff.consumables_unit or "collection_set",
                classification="Estimated",
                source_or_note=coeff.consumables_source or "Estimated single specimen consumable set",
            )
        else:
            consumables = _unavailable_metric("sets", "No consumable coefficient registered.")

        # Waste mass & incremental electricity (strictly avoid fabricating numbers)
        waste = (
            ClassifiedMetricValue(
                value=coeff.waste_mass_grams,
                unit="g",
                classification="Estimated",
                source_or_note="Measured per-test waste coefficient",
            )
            if coeff and coeff.waste_mass_grams is not None
            else _unavailable_metric(
                "g",
                "Direct per-test waste mass is unmeasured; reported Unavailable rather than estimated.",
            )
        )
        electricity = (
            ClassifiedMetricValue(
                value=coeff.electricity_kwh,
                unit="kWh",
                classification="Estimated",
                source_or_note="Incremental analyzer electricity coefficient",
            )
            if coeff and coeff.electricity_kwh is not None
            else _unavailable_metric(
                "kWh",
                "Analyzer base-load standby power continues regardless of single avoided test; incremental kWh unmeasured.",
            )
        )
        notes.append("Gross avoided test estimate; excludes card and digital infrastructure footprint.")
        return savings_ngn, co2e, consumables, waste, electricity, notes

    def process_event(self, event: ImpactDecisionEvent) -> ImpactSingleResponse:
        """Process a clinician decision or reversal idempotently."""
        with self._lock:
            existing = self._entries.get(event.decision_event_id)
            if existing is not None:
                # Reject conflicting replay payloads on the same decision_event_id
                if (
                    existing.event.outcome != event.outcome
                    or existing.event.order_ref != event.order_ref
                    or existing.event.otherwise_planned != event.otherwise_planned
                    or existing.event.repeat_order_performed != event.repeat_order_performed
                ):
                    raise ConflictError(
                        code="DUPLICATE_DECISION_CONFLICT",
                        message=f"Conflicting payload for existing decision_event_id '{event.decision_event_id}'.",
                    )
                return existing.response.model_copy(update={"idempotent_replay": True})

            if event.is_reversal:
                if not event.reverses_event_id or event.reverses_event_id not in self._entries:
                    raise ConflictError(
                        code="REVERSAL_TARGET_NOT_FOUND",
                        message="Reversal requires an existing reverses_event_id.",
                    )
                target = self._entries[event.reverses_event_id]
                target.active = False
                target.reversed_by_event_id = event.decision_event_id
                rev_resp = ImpactSingleResponse(
                    decision_event_id=event.decision_event_id,
                    idempotent_replay=False,
                    counted_as_avoided_repeat=False,
                    counted_as_clinically_necessary_repeat=False,
                    reversed=True,
                    canonical_concept_id=target.response.canonical_concept_id,
                    estimated_patient_savings_ngn=ClassifiedMetricValue(
                        value=0.0,
                        unit="NGN",
                        classification="Observed",
                        source_or_note=f"Reversed {event.reverses_event_id}",
                    ),
                    estimated_co2e_avoided_grams=ClassifiedMetricValue(
                        value=0.0,
                        unit="gCO2e",
                        classification="Observed",
                        source_or_note=f"Reversed {event.reverses_event_id}",
                    ),
                    estimated_consumables_avoided=ClassifiedMetricValue(
                        value=0,
                        unit="sets",
                        classification="Observed",
                        source_or_note=f"Reversed {event.reverses_event_id}",
                    ),
                    estimated_waste_mass_avoided_grams=_unavailable_metric("g", "Reversal event"),
                    estimated_electricity_avoided_kwh=_unavailable_metric("kWh", "Reversal event"),
                    coefficient_version=self._registry.version,
                    notes=[f"Reversed prior decision event '{event.reverses_event_id}'."],
                )
                self._entries[event.decision_event_id] = RecordedImpactEntry(
                    event=event, response=rev_resp, active=False
                )
                return rev_resp

            concept_id = self._resolve_concept_id(event)
            coeff = self._registry.get(concept_id)

            counted_avoided = (
                event.outcome == "REUSED_PRIOR_RESULT"
                and event.otherwise_planned is True
                and event.repeat_order_performed is False
            )
            counted_necessary_repeat = event.outcome == "REPEAT_CLINICALLY_NECESSARY"

            savings_ngn, co2e, consumables, waste, electricity, notes = self._compute_metrics(
                event=event,
                concept_id=concept_id,
                coeff=coeff,
                counted_avoided=counted_avoided,
            )

            response = ImpactSingleResponse(
                decision_event_id=event.decision_event_id,
                idempotent_replay=False,
                counted_as_avoided_repeat=counted_avoided,
                counted_as_clinically_necessary_repeat=counted_necessary_repeat,
                reversed=False,
                canonical_concept_id=concept_id,
                estimated_patient_savings_ngn=savings_ngn,
                estimated_co2e_avoided_grams=co2e,
                estimated_consumables_avoided=consumables,
                estimated_waste_mass_avoided_grams=waste,
                estimated_electricity_avoided_kwh=electricity,
                coefficient_version=self._registry.version,
                notes=notes,
            )
            self._entries[event.decision_event_id] = RecordedImpactEntry(
                event=event, response=response, active=True
            )
            return response

    def list_active_entries(self) -> list[RecordedImpactEntry]:
        """Return snapshot of non-reversed recorded impact entries."""
        with self._lock:
            return [entry for entry in self._entries.values() if entry.active and not entry.event.is_reversal]

    def reset(self) -> None:
        """Clear ledger (for testing)."""
        with self._lock:
            self._entries.clear()
