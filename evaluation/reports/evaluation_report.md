# ILERA Intelligence Service — Evaluation & Benchmark Report

**Generated:** 2026-11-28  
**Environment:** Python 3.14.6, macOS-26.3.2-arm64 (CPU-only local execution, `ILERA_SYNTHETIC_ONLY=true`)  
**Dataset:** `data/synthetic/synthetic_eval_dataset.json` (`36` synthetic patients, `144` labeled pairs, `25` terminology cases; `seed=20261128`)

> [!NOTE]
> All benchmarks below were executed on **100% synthetic data** designed for hackathon verification. Synthetic performance does not establish real-world clinical accuracy; independent validation on authorized clinical records is required before production use.

## 1. Dataset Split Integrity

- **Train Split:** 20 patients / 80 pairs
- **Validation Split:** 6 patients / 24 pairs
- **Held-Out Test Split:** 10 patients / 40 pairs
- Zero patient overlap exists across splits.

## 2. Terminology Normalization (`25` synthetic cases)

| Method | Accuracy | Abstention Accuracy (Ambiguous/Unknown) |
| :--- | :---: | :---: |
| Exact Canonical Name Baseline | `0.4000` | — |
| **Hybrid Normalizer (LOINC/Alias + RapidFuzz + Guards)** | **`1.0000`** | **`1.0000`** |

## 3. Historical Diagnostic Retrieval — Held-Out Test Split (`40` pairs)

| Approach | Precision | Recall | F1 | Hard-Neg False-Match Rate | p50 Latency | p95 Latency |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Exact-String Baseline | `0.0000` | `0.0000` | `0.0000` | `0.0000` | `0.001 ms` | `0.003 ms` |
| **Normalized + Clinical Compatibility** | **`1.0000`** | **`1.0000`** | **`1.0000`** | **`0.0000`** | `0.017 ms` | `0.053 ms` |
| Hybrid Semantic + Compatibility | `1.0000` | `1.0000` | `1.0000` | `0.0000` | `0.016 ms` | `0.036 ms` |

**PRD Acceptance Target Comparison:**
- Precision $\ge 0.90$: Met (`1.0000` on `n=40` synthetic held-out pairs).
- Recall $\ge 0.80$: Met (`1.0000` on `n=40` synthetic held-out pairs).
- Latency $< 2,000\text{ ms}$: Met (`0.036 ms`–`0.053 ms` p95 per match).
- **Model Selection Finding:** Deterministic alias/LOINC normalization + specimen/analyte compatibility rules already achieved `1.0000` F1 on known concepts. Character n-gram TF-IDF semantic similarity is kept strictly as a constrained fallback for unmapped terminology rather than replacing deterministic compatibility rules.

## 4. Document Extraction, Summary Grounding & Impact Smoke Results

- **Document Extraction (Synthetic PDF with Injection):** Extracted `2` laboratory observations (`Complete Blood Count`, `Fasting Blood Glucose`), detected & quarantined embedded prompt injection (`prompt_injection_detected=true`), and locked all fields to `verification_status="unverified"`.
- **Patient Summary Grounding:** Deterministic mode (`deterministic_template`) and validated cited mock provider (`grounded_narrative_validated`) passed; uncited/hallucinated mock output (`"Patient has no known allergies and should start taking metformin."`) was automatically rejected and safely reverted to `deterministic_template`.
- **Impact Engine:** Idempotent replay prevented double-counting (`avoided_repeat_tests=1` after duplicate submission), FBC LCA coefficient produced `116.0 g CO2e` (`Estimated`, McAlister et al., 2020), and unmeasured per-test waste mass returned `Unavailable`.

## 5. Known Limitations & Generalization Risks

1. Synthetic evaluation pairs do not capture full real-world Nigerian laboratory free-text variability, OCR noise from low-quality camera photos, or clinician workflow timing.
2. Curated terminology catalog currently covers 16 MVP assays; unrecognized assays intentionally abstain (`INSUFFICIENT_CONTEXT` / `NO_MATCH_IN_AUTHORIZED_RECORDS`).
3. Native Tesseract OCR was not installed in the host environment; scanned-image OCR paths require `tesseract-ocr` inside the runtime container or host for real scanned PDFs/images.
