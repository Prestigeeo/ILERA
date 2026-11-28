# ILERA Intelligence Service — Privacy Governance & NDPA 2023 Checklist

> [!IMPORTANT]
> Implementation of encryption, JWT auth, and PHI-safe logging does **not** constitute legal compliance. Production deployment with real patient data in Nigeria requires formal review by qualified legal counsel and a designated Data Protection Officer (DPO) under the **Nigeria Data Protection Act (NDPA) 2023** and the **National Health Act 2014**.

## 1. Data Inventory & Minimization

| Data Element | Source | Stored in Intelligence Service? | Purpose | Retention Policy |
| :--- | :--- | :--- | :--- | :--- |
| `patient_ref` (opaque ID) | AY Backend / JWT | Ephemeral request scope + audit correlation hash | Scope matching & summary to authorized patient | Request lifetime (impact ledger stores anonymized `decision_event_id` + `test_code` + `facility_ref`, no patient PII) |
| Diagnostic observations & text | AY Backend payload | Never persisted | Terminology normalization, candidate matching, grounded summary | Discarded immediately after HTTP response |
| Uploaded synthetic documents | Authorized upload | Never persisted (ephemeral memory buffer) | Field extraction + provenance | Discarded immediately after extraction |
| Synthetic datasets & reference catalogs | Repository `data/` | Versioned JSON files | Benchmarking & terminology lookup | Synthetic only — zero real PHI |

## 2. NDPA 2023 Readiness Checklist (Pre-Production Gates)

- [x] **Synthetic-Only Guardrail:** `ILERA_SYNTHETIC_ONLY=true` default mode documented for hackathon/staging.
- [x] **Section 65 Sensitive Data Recognition:** Health records treated as sensitive personal data; no unauthenticated endpoints for clinical data.
- [x] **Section 30 Consent / Scope Enforcement:** Scoped short-lived grant (`grant_id`, `scope`, `exp`) verified on every clinical intelligence request.
- [x] **PHI-Free Telemetry:** Operational logs and Prometheus metrics exclude patient names, lab values, and raw clinical text.
- [ ] **DPIA (Data Protection Impact Assessment):** Formal DPIA required before processing real patient records.
- [ ] **DPO Designation & NDPC Registration:** Required if organization qualifies as a Data Controller/Processor of Major Importance under NDPC guidelines.
- [ ] **Subprocessor & Cross-Border Transfer Assessment:** Required before enabling any external hosted LLM provider (must verify DPA, zero-retention guarantees, and cross-border transfer legality under NDPA Part VI).
- [ ] **Incident Response & Breach Notification:** Align 72-hour NDPC breach notification workflow across AY, Taiwo, and facility administrators.
