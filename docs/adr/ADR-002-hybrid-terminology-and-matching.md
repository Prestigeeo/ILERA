# ADR-002: Hybrid Terminology Normalization and Clinical Compatibility Filtering

**Status:** Accepted for MVP Implementation  
**Date:** 2026-11-28  
**Owner:** Prestige (AI & Intelligence Engineering)

## Context

Nigerian facilities use heterogeneous diagnostic labels (e.g., `FBC`, `Full Blood Count`, `CBC`, `Complete Blood Count`, `MP`, `Malaria Parasite Microscopy`, `PCV`, `Hematocrit`, `FBS`, `RBS`). Pure string matching misses legitimate equivalents, whereas naive fuzzy or embedding similarity falsely equates clinically distinct tests (e.g., *Fasting Blood Glucose* vs. *Random Blood Glucose*, *HbA1c* vs. *Blood Glucose*, *Serum Creatinine* vs. *Urine Creatinine*, *Total Bilirubin* vs. *Direct Bilirubin*).

## Decision

Implement a multi-stage hybrid pipeline where **deterministic clinical compatibility constraints strictly dominate similarity scores**:

1. **Normalize & Canonicalize:** Unicode NFKC, whitespace/punctuation cleanup, lowercase, expand curated clinical abbreviations.
2. **Curated Concept Resolution (Primary):** Exact code match (LOINC) → exact canonical name / curated alias match → RapidFuzz lexical candidate generation.
3. **Hard Clinical Distinction Guards:** Each canonical concept carries `analyte`, `specimen_group`, `timing_or_method`, and `hard_distinct_from` attributes. If a candidate conflicts on specimen (e.g., blood vs. urine), timing/method (fasting vs. random, HbA1c vs. point glucose), or sub-component (total vs. direct bilirubin), it is **never** surfaced as a reusable match regardless of lexical/embedding similarity.
4. **Abstention by Default:** Unknown or ambiguous inputs (e.g., ambiguous abbreviation `"BS"` = Blood Sugar vs. Blood Smear, or low lexical similarity without curated mapping) return `ambiguous=true` / `abstained=true` and `review_required=true` rather than guessing.
5. **Experimental Evaluation of Semantic Retrieval:** Compare Exact Baseline vs. Normalized+Alias+Lexical vs. Hybrid (+ TF-IDF / character n-gram semantic similarity) on a patient-split held-out dataset. Enable semantic ranking boost only if held-out F1/recall improves without increasing hard-negative false matches.

## Consequences

- Prevents dangerous false equivalence on look-alike lab names.
- Zero reliance on external embedding APIs or heavy GPU models; deterministic sub-10ms local execution.
- New test panels require adding verified entries to `data/reference/terminology_catalog.json`.
