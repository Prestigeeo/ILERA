# ILERA Intelligence Service — Model & Engine Cards

## 1. Hybrid Terminology Normalizer (`ilera-loinc-subset-v1.0`)

- **Model Type:** Deterministic rule + curated LOINC/UCUM lookup + RapidFuzz token-sort lexical matcher + specimen/ambiguity abstention guards.
- **Intended Use:** Standardize Nigerian and international laboratory test names (`FBC` → `Complete Blood Count`, LOINC `58410-2`) and convert compatible UCUM measurements while preserving original values.
- **Out-of-Scope / Misuse:** Not a full LOINC ontology browser; must abstain on unknown or specimen-ambiguous terms rather than guessing.
- **Limitations:** Covers 16 high-frequency MVP diagnostic concepts; additional assays require clinical review before adding to `terminology_catalog.json`.

## 2. Diagnostic History Candidate Matcher (`ilera-matcher-v1.0`)

- **Model Type:** Patient-scoped filter → deterministic clinical compatibility engine (`analyte`, `specimen_group`, `hard_distinct_from`) → tiered retrieval (exact LOINC code, curated concept match, RapidFuzz lexical, optional char n-gram TF-IDF semantic similarity) → versioned review policy engine.
- **Intended Use:** Surface explainable historical diagnostic candidates with source facility, date, verification status, reasons, and missing-context limitations for clinician review.
- **Safety Boundaries:** Never cancels orders, never asserts clinical suitability from recency, and never surfaces `cancelled` / `entered-in-error` / `superseded` records as reusable.
- **Limitations:** Evaluation was conducted on synthetic fixtures (`144` pairs, `10` held-out test patients); real hospital naming variance and clinical utility must be evaluated during a controlled pilot.

## 3. Document Extraction Pipeline (`ilera-doc-parser-v1.0`)

- **Model Type:** Security guard (magic bytes, size/page/pixel limits, prompt-injection quarantine) + PyMuPDF native PDF parser + Pillow image preprocessing + pluggable OCR adapter (`tesseract` when installed).
- **Safety Boundaries:** Extracted fields are permanently locked to `verification_status="unverified"` until confirmed by authorized clinical/lab staff. Extracted patient names never establish patient identity.
- **Limitations:** Scanned image OCR requires `tesseract` installed in the runtime image/host; handwritten prescriptions and raw DICOM are out of scope.

## 4. Evidence-Grounded Patient Summary Builder (`ilera-evidence-bundle-v1.0`)

- **Model Type:** Deterministic IPS-inspired structured template builder with explicit `evidence_refs`, missing-info/conflict surfacing, and optional provider-agnostic LLM narrative checked by `validate_narrative_grounding`.
- **Safety Boundaries:** Any LLM sentence lacking a valid `record_id` citation or containing forbidden diagnostic/prescribing phrases triggers automatic fallback to the deterministic summary.
