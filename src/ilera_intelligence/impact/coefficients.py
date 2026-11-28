"""Versioned coefficient registry for sustainability and operational impact."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class ResourceCoefficient:
    """Resource impact parameters for a canonical diagnostic concept."""

    concept_id: str
    co2e_grams: float | None
    co2e_lower_grams: float | None
    co2e_upper_grams: float | None
    co2e_source: str | None
    consumables_count: int | None
    consumables_unit: str | None
    consumables_source: str | None
    waste_mass_grams: float | None
    electricity_kwh: float | None
    proxy_price_ngn: float | None


class ImpactCoefficientRegistry:
    """Loads versioned resource and proxy cost coefficients without inventing missing factors."""

    def __init__(self, coeff_path: Path) -> None:
        raw = json.loads(coeff_path.read_text(encoding="utf-8"))
        self.version: str = raw["version"]
        self.lifecycle_caveats: tuple[str, ...] = tuple(raw.get("lifecycle_caveats", []))
        self._by_concept: dict[str, ResourceCoefficient] = {}

        for cid, entry in raw.get("coefficients", {}).items():
            self._by_concept[cid] = ResourceCoefficient(
                concept_id=cid,
                co2e_grams=entry.get("co2e_grams"),
                co2e_lower_grams=entry.get("co2e_lower_grams"),
                co2e_upper_grams=entry.get("co2e_upper_grams"),
                co2e_source=entry.get("co2e_source"),
                consumables_count=entry.get("consumables_count"),
                consumables_unit=entry.get("consumables_unit"),
                consumables_source=entry.get("consumables_source"),
                waste_mass_grams=entry.get("waste_mass_grams"),
                electricity_kwh=entry.get("electricity_kwh"),
                proxy_price_ngn=entry.get("proxy_price_ngn"),
            )

    def get(self, concept_id: str | None) -> ResourceCoefficient | None:
        """Return coefficient record for canonical concept, or None if unavailable."""
        if not concept_id:
            return None
        return self._by_concept.get(concept_id)
