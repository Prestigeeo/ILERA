"""Read-only loader for the curated LOINC/UCUM terminology catalog."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class ClinicalConcept:
    """Canonical clinical diagnostic concept."""

    concept_id: str
    canonical_name: str
    terminology_system: str
    terminology_code: str
    diagnostic_category: str
    analyte_family: str
    specimen_group: str
    timing_or_subtype: str
    default_ucum_unit: str | None
    aliases: tuple[str, ...]
    hard_distinct_from: tuple[str, ...]


class TerminologyStore:
    """In-memory indexed store loaded from versioned JSON catalog."""

    def __init__(self, catalog_path: Path) -> None:
        raw = json.loads(catalog_path.read_text(encoding="utf-8"))
        self.version: str = raw["version"]
        self.ambiguous_shorthands: dict[str, list[str]] = {
            k.lower(): list(v) for k, v in raw.get("ambiguous_shorthands", {}).items()
        }
        self._concepts_by_id: dict[str, ClinicalConcept] = {}
        self._concepts_by_code: dict[str, ClinicalConcept] = {}
        self._alias_to_concept_id: dict[str, str] = {}

        for item in raw["concepts"]:
            concept = ClinicalConcept(
                concept_id=item["concept_id"],
                canonical_name=item["canonical_name"],
                terminology_system=item["terminology_system"],
                terminology_code=item["terminology_code"],
                diagnostic_category=item["diagnostic_category"],
                analyte_family=item["analyte_family"],
                specimen_group=item["specimen_group"],
                timing_or_subtype=item["timing_or_subtype"],
                default_ucum_unit=item.get("default_ucum_unit"),
                aliases=tuple(item["aliases"]),
                hard_distinct_from=tuple(item.get("hard_distinct_from", [])),
            )
            self._concepts_by_id[concept.concept_id] = concept
            self._concepts_by_code[concept.terminology_code] = concept
            self._alias_to_concept_id[concept.canonical_name.lower()] = concept.concept_id
            for alias in concept.aliases:
                self._alias_to_concept_id[alias.lower()] = concept.concept_id

    def get_by_id(self, concept_id: str) -> ClinicalConcept | None:
        """Return concept by internal canonical ID."""
        return self._concepts_by_id.get(concept_id)

    def get_by_code(self, code: str) -> ClinicalConcept | None:
        """Return concept by LOINC code."""
        return self._concepts_by_code.get(code.strip())

    def get_by_exact_alias(self, normalized_text: str) -> ClinicalConcept | None:
        """Return concept if normalized text matches canonical name or curated alias."""
        cid = self._alias_to_concept_id.get(normalized_text)
        return self._concepts_by_id.get(cid) if cid else None

    def all_concepts(self) -> list[ClinicalConcept]:
        """List all concepts in catalog."""
        return list(self._concepts_by_id.values())

    def all_alias_pairs(self) -> list[tuple[str, str]]:
        """Return list of (alias_text, concept_id) for lexical matching."""
        return list(self._alias_to_concept_id.items())
