"""Seeded reproducible synthetic dataset generator for ILERA evaluation and demos."""

from __future__ import annotations

import hashlib
import json
import random
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

FIXED_BASE_TIME = datetime(2026, 11, 28, 12, 0, 0, tzinfo=UTC)

FACILITIES = [
    ("facility_a", "Ikeja Community Health Center (Synthetic)"),
    ("facility_b", "Surulere General Outpatient Annex (Synthetic)"),
    ("facility_c", "Yaba Diagnostic Reference Clinic (Synthetic)"),
]

# Each scenario template defines (proposed_test_name, proposed_specimen, hist_test_name, hist_specimen,
# expected_match_bool, category_tag, expected_concept_id, record_status, verification_status, age_days, indication)
PAIR_TEMPLATES: list[dict[str, Any]] = [
    {
        "tag": "alias_match",
        "proposed_name": "Full Blood Count",
        "proposed_specimen": "whole blood",
        "hist_name": "CBC",
        "hist_specimen": "whole blood",
        "expected_match": True,
        "expected_concept_id": "ILERA_CBC",
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 5,
        "indication": "Routine follow-up fatigue check",
    },
    {
        "tag": "alias_match",
        "proposed_name": "CBC",
        "proposed_specimen": "whole blood",
        "hist_name": "FBC",
        "hist_specimen": "whole blood",
        "expected_match": True,
        "expected_concept_id": "ILERA_CBC",
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 9,
        "indication": "Pre-clinic baseline review",
    },
    {
        "tag": "alias_match",
        "proposed_name": "Malaria Parasite Microscopy",
        "proposed_specimen": "whole blood",
        "hist_name": "MP Test",
        "hist_specimen": "whole blood",
        "expected_match": True,
        "expected_concept_id": "ILERA_MALARIA_MICRO",
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 1,
        "indication": "Fever evaluation",
    },
    {
        "tag": "alias_match",
        "proposed_name": "FBS",
        "proposed_specimen": "serum",
        "hist_name": "Fasting Plasma Glucose",
        "hist_specimen": "plasma",
        "expected_match": True,
        "expected_concept_id": "ILERA_FBG",
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 7,
        "indication": "Glycemic screening",
    },
    {
        "tag": "alias_match",
        "proposed_name": "Electrolytes, Urea and Creatinine",
        "proposed_specimen": "serum",
        "hist_name": "E/U/Cr",
        "hist_specimen": "serum",
        "expected_match": True,
        "expected_concept_id": "ILERA_BMP",
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 10,
        "indication": "Hypertension review",
    },
    {
        "tag": "alias_match",
        "proposed_name": "Glycated Hemoglobin",
        "proposed_specimen": "whole blood",
        "hist_name": "HbA1c",
        "hist_specimen": "whole blood",
        "expected_match": True,
        "expected_concept_id": "ILERA_HBA1C",
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 21,
        "indication": "Diabetes monitoring",
    },
    {
        "tag": "hard_negative_timing",
        "proposed_name": "Fasting Blood Glucose",
        "proposed_specimen": "serum",
        "hist_name": "Random Blood Glucose",
        "hist_specimen": "serum",
        "expected_match": False,
        "expected_concept_id": None,
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 3,
        "indication": "Fasting check",
    },
    {
        "tag": "hard_negative_analyte",
        "proposed_name": "HbA1c",
        "proposed_specimen": "whole blood",
        "hist_name": "Fasting Blood Sugar",
        "hist_specimen": "serum",
        "expected_match": False,
        "expected_concept_id": None,
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 4,
        "indication": "Diabetes workup",
    },
    {
        "tag": "hard_negative_specimen",
        "proposed_name": "Serum Creatinine",
        "proposed_specimen": "serum",
        "hist_name": "Urine Creatinine",
        "hist_specimen": "urine",
        "expected_match": False,
        "expected_concept_id": None,
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 6,
        "indication": "Renal assessment",
    },
    {
        "tag": "hard_negative_subtype",
        "proposed_name": "Direct Bilirubin",
        "proposed_specimen": "serum",
        "hist_name": "Total Bilirubin",
        "hist_specimen": "serum",
        "expected_match": False,
        "expected_concept_id": None,
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 5,
        "indication": "Jaundice evaluation",
    },
    {
        "tag": "hard_negative_panel_vs_component",
        "proposed_name": "Complete Blood Count",
        "proposed_specimen": "whole blood",
        "hist_name": "Packed Cell Volume (PCV)",
        "hist_specimen": "whole blood",
        "expected_match": False,
        "expected_concept_id": None,
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 4,
        "indication": "Full hematology panel needed",
    },
    {
        "tag": "unrelated_test",
        "proposed_name": "Lipid Profile",
        "proposed_specimen": "serum",
        "hist_name": "Urinalysis",
        "hist_specimen": "urine",
        "expected_match": False,
        "expected_concept_id": None,
        "record_status": "final",
        "verification_status": "verified",
        "age_days": 7,
        "indication": "Cardiovascular check",
    },
    {
        "tag": "superseded_or_cancelled",
        "proposed_name": "Full Blood Count",
        "proposed_specimen": "whole blood",
        "hist_name": "Complete Blood Count",
        "hist_specimen": "whole blood",
        "expected_match": False,
        "expected_concept_id": None,
        "record_status": "entered-in-error",
        "verification_status": "verified",
        "age_days": 3,
        "indication": "Routine follow-up",
    },
    {
        "tag": "unverified_source",
        "proposed_name": "Hepatitis B Surface Antigen",
        "proposed_specimen": "serum",
        "hist_name": "HBsAg Screening",
        "hist_specimen": "serum",
        "expected_match": True,
        "expected_concept_id": "ILERA_HBSAG",
        "record_status": "preliminary",
        "verification_status": "unverified",
        "age_days": 12,
        "indication": "Antenatal screening",
    },
]


def generate_synthetic_dataset(
    output_dir: Path, seed: int = 20261128, num_patients: int = 36
) -> dict[str, Any]:
    """Generate deterministic synthetic patients, diagnostic records, and patient-split evaluation pairs."""
    rng = random.Random(seed)
    output_dir.mkdir(parents=True, exist_ok=True)

    patients: list[dict[str, Any]] = []
    all_pairs: list[dict[str, Any]] = []
    terminology_samples: list[dict[str, Any]] = []

    pair_idx = 0
    for p_idx in range(num_patients):
        patient_ref = f"pat_syn_{p_idx + 1:03d}"
        split = "train" if p_idx < 20 else ("val" if p_idx < 26 else "test")
        home_fac = FACILITIES[p_idx % len(FACILITIES)]
        visit_fac = FACILITIES[(p_idx + 1) % len(FACILITIES)]

        patients.append(
            {
                "patient_ref": patient_ref,
                "synthetic_label": f"Synthetic Patient {p_idx + 1:03d}",
                "home_facility_id": home_fac[0],
                "split": split,
            }
        )

        # Pick 3-4 templates per patient to produce >= 120 labeled pairs with zero patient leakage across splits
        chosen = rng.sample(PAIR_TEMPLATES, k=4)
        for tpl in chosen:
            pair_idx += 1
            rec_id = f"rec_syn_{pair_idx:04d}"
            issued_at = FIXED_BASE_TIME - timedelta(days=tpl["age_days"], hours=rng.randint(1, 12))
            missing_indication = rng.random() < 0.25
            record = {
                "record_id": rec_id,
                "patient_ref": patient_ref,
                "encounter_ref": f"enc_syn_{p_idx + 1:03d}_{pair_idx}",
                "source_facility_id": home_fac[0],
                "source_facility_name": home_fac[1],
                "test_name": tpl["hist_name"],
                "terminology_code": None,
                "diagnostic_category": "laboratory",
                "specimen": tpl["hist_specimen"],
                "methodology": "automated"
                if "CBC" in tpl["hist_name"] or "FBC" in tpl["hist_name"]
                else None,
                "result_value": "13.2" if "CBC" in tpl["hist_name"] or "FBC" in tpl["hist_name"] else "92",
                "result_unit": "g/dL" if "CBC" in tpl["hist_name"] or "FBC" in tpl["hist_name"] else "mg/dL",
                "reference_range": "Reference range in facility report",
                "collected_at": issued_at.isoformat(),
                "issued_at": issued_at.isoformat(),
                "record_status": tpl["record_status"],
                "verification_status": tpl["verification_status"],
                "clinical_indication": None if missing_indication else tpl["indication"],
            }
            all_pairs.append(
                {
                    "pair_id": f"pair_syn_{pair_idx:04d}",
                    "split": split,
                    "patient_ref": patient_ref,
                    "facility_ref": visit_fac[0],
                    "scenario_tag": tpl["tag"],
                    "requested_test": {
                        "name": tpl["proposed_name"],
                        "terminology_code": None,
                        "specimen": tpl["proposed_specimen"],
                        "clinical_indication": None if missing_indication else tpl["indication"],
                    },
                    "historical_record": record,
                    "expected_match": tpl["expected_match"],
                    "expected_concept_id": tpl["expected_concept_id"],
                }
            )

    # Also build labeled terminology normalization cases (including ambiguous & hard-negative terms)
    term_cases = [
        ("Full Blood Count", "whole blood", "ILERA_CBC", False),
        ("FBC", "whole blood", "ILERA_CBC", False),
        ("Complete Blood Count", "whole blood", "ILERA_CBC", False),
        ("PCV", "whole blood", "ILERA_PCV", False),
        ("Hematocrit", "whole blood", "ILERA_PCV", False),
        ("FBS", "serum", "ILERA_FBG", False),
        ("Fasting Plasma Glucose", "plasma", "ILERA_FBG", False),
        ("RBS", "serum", "ILERA_RBG", False),
        ("Random Blood Glucose", "serum", "ILERA_RBG", False),
        ("HbA1c", "whole blood", "ILERA_HBA1C", False),
        ("Serum Creatinine", "serum", "ILERA_CREAT_SERUM", False),
        ("Urine Creatinine", "urine", "ILERA_CREAT_URINE", False),
        ("Total Bilirubin", "serum", "ILERA_BILI_TOTAL", False),
        ("Direct Bilirubin", "serum", "ILERA_BILI_DIRECT", False),
        ("MP Test", "whole blood", "ILERA_MALARIA_MICRO", False),
        ("HBsAg", "serum", "ILERA_HBSAG", False),
        ("Urinalysis", "urine", "ILERA_URINALYSIS", False),
        ("Lipid Profile", "serum", "ILERA_LIPID_PANEL", False),
        ("ALT", "serum", "ILERA_ALT", False),
        ("E/U/Cr", "serum", "ILERA_BMP", False),
        ("PT/INR", "plasma", "ILERA_PT_INR", False),
        ("BS", None, None, True),
        ("Bilirubin", None, None, True),
        ("Creatinine", None, None, True),
        ("Unknown Exotic Panel XYZ", None, None, True),
    ]
    for idx, (raw_name, spec, exp_cid, exp_abstain) in enumerate(term_cases, start=1):
        terminology_samples.append(
            {
                "case_id": f"term_syn_{idx:03d}",
                "test_name": raw_name,
                "specimen": spec,
                "expected_concept_id": exp_cid,
                "expected_abstained": exp_abstain,
            }
        )

    dataset = {
        "metadata": {
            "dataset_name": "ilera_synthetic_diagnostic_eval",
            "version": "1.0.0",
            "seed": seed,
            "synthetic_disclaimer": "100% synthetic data generated for ILERA hackathon development and evaluation; not real patient records.",
            "patient_count": len(patients),
            "pair_count": len(all_pairs),
            "terminology_case_count": len(terminology_samples),
            "splits": {
                "train_patients": sum(1 for p in patients if p["split"] == "train"),
                "val_patients": sum(1 for p in patients if p["split"] == "val"),
                "test_patients": sum(1 for p in patients if p["split"] == "test"),
                "train_pairs": sum(1 for p in all_pairs if p["split"] == "train"),
                "val_pairs": sum(1 for p in all_pairs if p["split"] == "val"),
                "test_pairs": sum(1 for p in all_pairs if p["split"] == "test"),
            },
        },
        "patients": patients,
        "diagnostic_pairs": all_pairs,
        "terminology_cases": terminology_samples,
    }

    out_file = output_dir / "synthetic_eval_dataset.json"
    encoded = json.dumps(dataset, indent=2).encode("utf-8")
    out_file.write_bytes(encoded)
    sha256 = hashlib.sha256(encoded).hexdigest()

    manifest = {
        "file": out_file.name,
        "sha256": sha256,
        "seed": seed,
        "patient_count": len(patients),
        "pair_count": len(all_pairs),
        "generated_at": FIXED_BASE_TIME.isoformat(),
    }
    (output_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    result = generate_synthetic_dataset(root / "data" / "synthetic")
    print(json.dumps(result, indent=2))
