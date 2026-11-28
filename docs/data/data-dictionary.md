# ILERA Synthetic Dataset & Reference Data Dictionary

> [!IMPORTANT]
> All patient records, encounters, and diagnostic reports in `data/synthetic/` are **100% synthetic** (`seed=20261128`), generated programmatically for hackathon evaluation and testing. Zero real patient data is stored or committed.

## 1. Synthetic Evaluation Dataset (`data/synthetic/synthetic_eval_dataset.json`)

- **Patients (`36` total):** Split cleanly by `patient_ref` into `train` (`20`), `val` (`6`), and held-out `test` (`10`) to prevent patient-level data leakage.
- **Diagnostic Pairs (`144` total):** 4 scenario pairs per patient covering:
  - `alias_match`: Validated aliases (`Full Blood Count` ↔ `CBC`, `FBC` ↔ `CBC`, `MP Test` ↔ `Malaria Parasite Microscopy`, `FBS` ↔ `Fasting Plasma Glucose`, `E/U/Cr` ↔ `Electrolytes, Urea and Creatinine`, `HbA1c` ↔ `Glycated Hemoglobin`).
  - `hard_negative_timing`: `Fasting Blood Glucose` vs `Random Blood Glucose` (`expected_match=false`).
  - `hard_negative_analyte`: `HbA1c` vs `Fasting Blood Sugar` (`expected_match=false`).
  - `hard_negative_specimen`: `Serum Creatinine` vs `Urine Creatinine` (`expected_match=false`).
  - `hard_negative_subtype`: `Direct Bilirubin` vs `Total Bilirubin` (`expected_match=false`).
  - `hard_negative_panel_vs_component`: `Complete Blood Count` vs `Packed Cell Volume (PCV)` (`expected_match=false`).
  - `unrelated_test`: `Lipid Profile` vs `Urinalysis` (`expected_match=false`).
  - `superseded_or_cancelled`: `entered-in-error` records (`expected_match=false`).
  - `unverified_source`: Preliminary/unverified HBsAg screening (`expected_match=true`, surfaced strictly with `UNVERIFIED_RECORD_AVAILABLE`).
- **Terminology Cases (`25` total):** Covers curated aliases, specimen disambiguation, and mandatory abstention on ambiguous shorthands (`BS`, `Bilirubin`, `Creatinine`) and unknown tests.

## 2. Reference Registries (`data/reference/`)

| File | Version | Contents |
| :--- | :--- | :--- |
| `terminology_catalog.json` | `ilera-loinc-subset-v1.0` | 16 canonical concepts with verified LOINC codes, UCUM default units, Nigerian/international aliases, ambiguous shorthands, and `hard_distinct_from` pairs. |
| `review_policies.json` | `ilera-policy-v1.0` | Synthetic demo review policies per diagnostic category (status exclusions, unverified handling, demo recency notice windows). Not clinically approved for production. |
| `impact_coefficients.json` | `ilera-impact-coeff-v1.0` | McAlister et al. (2020) LCA CO2e estimates (`ILERA_CBC`, `ILERA_BMP`, `ILERA_PT_INR`), consumable set estimates, and clearly flagged synthetic NGN proxy prices. Unmeasured metrics stored as `null` (`Unavailable`). |
