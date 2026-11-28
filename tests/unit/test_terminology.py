"""Unit tests for Module B terminology and UCUM unit normalization."""

from pathlib import Path

from ilera_intelligence.schemas.clinical import TerminologyNormalizeRequest
from ilera_intelligence.terminology.normalizer import TerminologyNormalizer
from ilera_intelligence.terminology.terminology_store import TerminologyStore

REF_DIR = Path(__file__).resolve().parents[2] / "data" / "reference"


def _build_normalizer() -> TerminologyNormalizer:
    store = TerminologyStore(REF_DIR / "terminology_catalog.json")
    return TerminologyNormalizer(store)


def test_curated_alias_resolution_and_loinc() -> None:
    norm = _build_normalizer()
    res = norm.normalize(
        TerminologyNormalizeRequest(
            request_id="t1",
            test_name="FBC",
            specimen="whole blood",
        )
    )
    assert not res.abstained
    assert res.canonical_concept_id == "ILERA_CBC"
    assert res.terminology_code == "58410-2"
    assert res.normalized_test_name == "Complete Blood Count"


def test_ambiguous_shorthand_abstains_without_specimen() -> None:
    norm = _build_normalizer()
    res = norm.normalize(TerminologyNormalizeRequest(request_id="t2", test_name="BS"))
    assert res.abstained is True
    assert res.ambiguous is True
    assert len(res.alternative_candidates) >= 2


def test_specimen_conflict_rejects_match() -> None:
    norm = _build_normalizer()
    res = norm.normalize(
        TerminologyNormalizeRequest(
            request_id="t3",
            test_name="Serum Creatinine",
            specimen="urine",
        )
    )
    assert res.abstained is True
    assert res.canonical_concept_id is None


def test_validated_glucose_unit_conversion_preserves_original() -> None:
    norm = _build_normalizer()
    res = norm.normalize(
        TerminologyNormalizeRequest(
            request_id="t4",
            test_name="Fasting Blood Glucose",
            specimen="serum",
            result_value=90.08,
            result_unit="mg/dL",
            target_unit="mmol/L",
        )
    )
    assert res.original_result == 90.08
    assert res.original_unit == "mg/dL"
    assert res.normalized_result == 5.0
    assert res.normalized_unit == "mmol/L"


def test_incompatible_unit_conversion_does_not_convert() -> None:
    norm = _build_normalizer()
    res = norm.normalize(
        TerminologyNormalizeRequest(
            request_id="t5",
            test_name="Fasting Blood Glucose",
            specimen="serum",
            result_value=95.0,
            result_unit="mg/dL",
            target_unit="U/L",
        )
    )
    assert res.normalized_result == 95.0
    assert res.normalized_unit == "mg/dL"
    assert res.unit_conversion_note is not None
    assert "Incompatible" in res.unit_conversion_note
