"""Deterministic snapshot accounting over durable decisions, never an in-memory ledger."""

import hashlib
import json
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

from ilera_core.decision_schemas import FacilityOverview, ImpactMetric, ImpactResponse
from ilera_core.identity import iso


class ImpactRegistry:
    def __init__(self, directory: Path):
        raw = (directory / "impact_coefficients.json").read_bytes()
        catalog_raw = (directory / "terminology_catalog.json").read_bytes()
        self.data = json.loads(raw)
        catalog = json.loads(catalog_raw)
        self.code_to_concept = {c["terminology_code"]: c["concept_id"] for c in catalog["concepts"]}
        self.artifact_hash = hashlib.sha256(raw + catalog_raw).hexdigest()

    def snapshot(self, order, decision):
        avoided = decision.outcome == "REUSED_PRIOR_RESULT"
        concept = self.code_to_concept.get(order["test_code"])
        coefficient = self.data["coefficients"].get(concept, {})
        values = {}
        # Resource estimates assume a whole standalone collection was avoided. Without that
        # explicit confirmation, per-test collection/LCA coefficients do not establish savings.
        for key, field, needs_collection in [
            ("patient_savings_ngn", "proxy_price_ngn", False),
            ("co2e_avoided", "co2e_grams", True),
            ("consumables_avoided", "consumables_count", True),
            ("waste_mass_grams", "waste_mass_grams", True),
            ("electricity_kwh", "electricity_kwh", True),
        ]:
            raw = coefficient.get(field)
            value = None
            if not avoided:
                value = "0"
            elif raw is not None and (not needs_collection or decision.standalone_collection_avoided):
                number = Decimal(str(raw))
                if number.is_finite() and number >= 0:
                    value = str(number.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP))
            values[key] = value
        return {
            "counted_as_avoided": avoided,
            "classification": "Simulated",
            "coefficient_version": self.data["version"],
            "artifact_sha256": self.artifact_hash,
            "concept_id": concept,
            "test_code": order["test_code"],
            "coefficient": coefficient,
            "standalone_collection_avoided": decision.standalone_collection_avoided,
            "values": values,
            "lifecycle_caveats": self.data["lifecycle_caveats"],
            "methodology": "Synthetic gross scenario estimates; not measured savings or net environmental benefit.",
        }


def aggregate_impact(connection, facility_id: str, now: int):
    rows = connection.execute(
        "SELECT outcome,impact_json FROM decisions WHERE facility_id=? AND active=1", (facility_id,)
    ).fetchall()
    breakdown = {
        k: 0
        for k in ("reused_prior_result", "repeat_clinically_necessary", "deferred", "rejected_prior_result")
    }
    snapshots = []
    for row in rows:
        breakdown[row["outcome"].lower()] += 1
        snap = json.loads(row["impact_json"])
        if snap["counted_as_avoided"]:
            snapshots.append(snap)
    count = len(snapshots)
    metrics = [
        ImpactMetric(
            key="avoided_repeat_tests",
            label="Confirmed avoided repeat tests",
            value=count,
            unit="tests",
            classification="Simulated",
            source="Active clinician decisions at this facility",
            methodology_note="One active decision per proposed order; reversals and replaced decisions excluded.",
        )
    ]
    for key, label, unit in [
        ("patient_savings_ngn", "Gross patient expenditure avoided", "NGN"),
        ("co2e_avoided", "Modeled gross carbon footprint avoided", "gCO2e"),
        ("consumables_avoided", "Modeled collection sets avoided", "collection_sets"),
        ("waste_mass_grams", "Modeled waste mass avoided", "g"),
        ("electricity_kwh", "Modeled incremental electricity avoided", "kWh"),
    ]:
        values = [s["values"][key] for s in snapshots]
        covered = sum(v is not None for v in values)
        # Never silently publish a covered subset as the total for all avoided tests.
        value = float(sum((Decimal(v) for v in values), Decimal(0))) if covered == count else None
        metrics.append(
            ImpactMetric(
                key=key,
                label=label,
                value=value,
                unit=unit,
                classification="Simulated" if value is not None else "Unavailable",
                source="Persisted coefficient snapshots: "
                + ", ".join(sorted({s["coefficient_version"] for s in snapshots})),
                methodology_note=f"Coefficient/confirmation coverage {covered}/{count}. Synthetic proxy/model assumptions; gross only, excludes card and digital footprint.",
            )
        )
    for key, label, unit in [
        ("registration_time", "Registration time saved", "seconds"),
        ("capacity_proxy", "Staff or machine time released", "minutes"),
    ]:
        metrics.append(
            ImpactMetric(
                key=key,
                label=label,
                value=None,
                unit=unit,
                classification="Unavailable",
                source="No controlled baseline or validated time factor",
                methodology_note="Not inferred from decision counts or client timing alone.",
            )
        )
    enrolled_patients = connection.execute(
        "SELECT count(*) FROM patients WHERE enrollment_facility_id=?", (facility_id,)
    ).fetchone()[0]
    total_visits = connection.execute(
        "SELECT count(*) FROM encounters WHERE facility_id=?", (facility_id,)
    ).fetchone()[0]
    verified_lab_results = connection.execute(
        "SELECT count(*) FROM diagnostic_results WHERE facility_id=? AND verification_status='VERIFIED'",
        (facility_id,),
    ).fetchone()[0]
    emergency_access_count = connection.execute(
        "SELECT count(*) FROM access_grants WHERE facility_id=? AND is_emergency=1",
        (facility_id,),
    ).fetchone()[0]
    return ImpactResponse(
        metrics=metrics,
        confirmed_avoided_tests=count,
        clinically_necessary_repeats=breakdown["repeat_clinically_necessary"],
        override_count=breakdown["repeat_clinically_necessary"] + breakdown["rejected_prior_result"],
        decision_breakdown=breakdown,
        facility_overview=FacilityOverview(
            enrolled_patients=enrolled_patients,
            total_visits=total_visits,
            verified_lab_results=verified_lab_results,
            emergency_access_count=emergency_access_count,
        ),
        updated_at=iso(now),
    )
