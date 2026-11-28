"""UCUM-inspired unit normalization and dimension-safe conversions."""

from __future__ import annotations

from dataclasses import dataclass

_UNIT_ALIASES: dict[str, str] = {
    "mg/dl": "mg/dL",
    "mg / dl": "mg/dL",
    "mmol/l": "mmol/L",
    "mmol / l": "mmol/L",
    "g/dl": "g/dL",
    "g / dl": "g/dL",
    "g/l": "g/L",
    "u/l": "U/L",
    "iu/l": "U/L",
    "%": "%",
    "percent": "%",
    "s": "s",
    "sec": "s",
    "seconds": "s",
    "umol/l": "umol/L",
    "µmol/l": "umol/L",
    "10^9/l": "10*9/L",
    "10*9/l": "10*9/L",
    "x10^9/l": "10*9/L",
}


@dataclass(frozen=True)
class UnitNormalizationResult:
    """Outcome of unit normalization and optional validated conversion."""

    original_value: float | str | None
    original_unit: str | None
    normalized_value: float | str | None
    normalized_unit: str | None
    conversion_note: str | None


def canonicalize_ucum_unit(unit: str | None) -> str | None:
    """Map common clinical unit strings to canonical UCUM representation."""
    if not unit:
        return None
    cleaned = " ".join(unit.strip().split())
    return _UNIT_ALIASES.get(cleaned.lower(), cleaned)


def normalize_measurement(
    *,
    value: float | str | None,
    unit: str | None,
    target_unit: str | None,
    analyte_family: str | None,
) -> UnitNormalizationResult:
    """Convert measurement only via validated analyte-specific dimensional rules."""
    canon_unit = canonicalize_ucum_unit(unit)
    canon_target = canonicalize_ucum_unit(target_unit)

    if value is None or canon_unit is None:
        return UnitNormalizationResult(
            original_value=value,
            original_unit=unit,
            normalized_value=value,
            normalized_unit=canon_unit,
            conversion_note=None,
        )

    if canon_target is None or canon_unit == canon_target:
        return UnitNormalizationResult(
            original_value=value,
            original_unit=unit,
            normalized_value=value,
            normalized_unit=canon_unit,
            conversion_note="Unit canonicalized without numeric conversion." if unit != canon_unit else None,
        )

    if not isinstance(value, (int, float)):
        return UnitNormalizationResult(
            original_value=value,
            original_unit=unit,
            normalized_value=value,
            normalized_unit=canon_unit,
            conversion_note="Non-numeric value preserved without unit conversion.",
        )

    numeric = float(value)
    # Validated analyte-specific molar mass / dimensional factors
    if analyte_family == "glucose":
        # Molar mass of glucose = 180.156 g/mol -> 1 mmol/L = 18.016 mg/dL
        if canon_unit == "mg/dL" and canon_target == "mmol/L":
            return UnitNormalizationResult(
                original_value=value,
                original_unit=unit,
                normalized_value=round(numeric / 18.016, 2),
                normalized_unit="mmol/L",
                conversion_note="Converted glucose mg/dL to mmol/L (factor 18.016).",
            )
        if canon_unit == "mmol/L" and canon_target == "mg/dL":
            return UnitNormalizationResult(
                original_value=value,
                original_unit=unit,
                normalized_value=round(numeric * 18.016, 1),
                normalized_unit="mg/dL",
                conversion_note="Converted glucose mmol/L to mg/dL (factor 18.016).",
            )

    if analyte_family == "creatinine":
        # Molar mass of creatinine = 113.12 g/mol -> 1 mg/dL = 88.4 umol/L
        if canon_unit == "mg/dL" and canon_target == "umol/L":
            return UnitNormalizationResult(
                original_value=value,
                original_unit=unit,
                normalized_value=round(numeric * 88.4, 1),
                normalized_unit="umol/L",
                conversion_note="Converted creatinine mg/dL to umol/L (factor 88.4).",
            )
        if canon_unit == "umol/L" and canon_target == "mg/dL":
            return UnitNormalizationResult(
                original_value=value,
                original_unit=unit,
                normalized_value=round(numeric / 88.4, 2),
                normalized_unit="mg/dL",
                conversion_note="Converted creatinine umol/L to mg/dL (factor 88.4).",
            )

    if analyte_family == "bilirubin":
        # Molar mass of bilirubin = 584.66 g/mol -> 1 mg/dL = 17.104 umol/L
        if canon_unit == "mg/dL" and canon_target == "umol/L":
            return UnitNormalizationResult(
                original_value=value,
                original_unit=unit,
                normalized_value=round(numeric * 17.104, 1),
                normalized_unit="umol/L",
                conversion_note="Converted bilirubin mg/dL to umol/L (factor 17.104).",
            )
        if canon_unit == "umol/L" and canon_target == "mg/dL":
            return UnitNormalizationResult(
                original_value=value,
                original_unit=unit,
                normalized_value=round(numeric / 17.104, 2),
                normalized_unit="mg/dL",
                conversion_note="Converted bilirubin umol/L to mg/dL (factor 17.104).",
            )

    if canon_unit == "g/dL" and canon_target == "g/L":
        return UnitNormalizationResult(
            original_value=value,
            original_unit=unit,
            normalized_value=round(numeric * 10.0, 1),
            normalized_unit="g/L",
            conversion_note="Converted g/dL to g/L (factor 10).",
        )
    if canon_unit == "g/L" and canon_target == "g/dL":
        return UnitNormalizationResult(
            original_value=value,
            original_unit=unit,
            normalized_value=round(numeric / 10.0, 2),
            normalized_unit="g/dL",
            conversion_note="Converted g/L to g/dL (factor 0.1).",
        )

    return UnitNormalizationResult(
        original_value=value,
        original_unit=unit,
        normalized_value=value,
        normalized_unit=canon_unit,
        conversion_note=(
            f"Incompatible or unvalidated conversion from '{canon_unit}' to '{canon_target}'; "
            "original unit preserved."
        ),
    )
