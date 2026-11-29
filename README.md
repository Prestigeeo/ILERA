# ILERA Intelligence Service

**One Patient. One Card. Connected Care.**  
**Workstream:** AI & Intelligence Engineering (10Alytics Global Hackathon 2026 · Health Track · SDG 12)

The ILERA Intelligence Service (`ilera-intelligence`) is a stateless, API-first Python microservice providing clinical test-name standardization, explainable historical diagnostic matching, deterministic SDG 12 sustainability impact accounting, secure medical document extraction, and evidence-grounded patient summaries.

> [!IMPORTANT]
> **Clinical & Data Boundary:** This service operates in `ILERA_SYNTHETIC_ONLY=true` mode by default. It never independently diagnoses patients, prescribes treatment, or cancels diagnostic orders. Real clinical production deployment requires independent clinical validation, qualified legal/DPO review under Nigeria's **NDPA 2023**, and institutional approvals.

---

## Architecture & Modules

- **Core & Security (`core/`):** Environment configuration, PHI-redacting structured JSON logs, correlation IDs, Prometheus `/metrics`, and verified service-to-service JWT + patient-scope enforcement (`registration_clerk` blocked with `403`).
- **Module B — Terminology & Unit Normalization (`terminology/`):** Curated LOINC/UCUM catalog (`16` MVP assays), RapidFuzz lexical matching, dimension-checked conversions (`mg/dL` ↔ `mmol/L`, `umol/L`, `g/L`), and mandatory abstention on ambiguous shorthands (`BS`, `Bilirubin`, `Creatinine`).
- **Module C — Diagnostic History Matching (`retrieval/`, `diagnostic_intelligence/`):** Patient-scoped filtering, hard exclusion of `cancelled`/`entered-in-error`/`superseded` records, analyte/specimen/methodology compatibility guards (`Fasting` vs `Random` glucose, `Serum` vs `Urine` creatinine, `Total` vs `Direct` bilirubin, `HbA1c` vs `Glucose`, `CBC` vs `PCV`), versioned review policies, and explainable candidate ranking.
- **Module E — Sustainability Impact Engine (`impact/`):** Idempotent clinician decision accounting (`REUSED_PRIOR_RESULT` + `otherwise_planned=true` + `repeat_order_performed=false`), reversal support, peer-reviewed LCA coefficients (McAlister et al., 2020), synthetic Nigerian proxy prices, and explicit `Observed` / `Estimated` / `Simulated` / `Unavailable` classifications.
- **Module A — Document Intelligence (`document_intelligence/`):** Magic-byte & size/page/pixel validation, SHA-256 duplicate detection, indirect prompt-injection quarantine, PyMuPDF text/bbox extraction, Pillow preprocessing + pluggable OCR adapter, with every output locked to `verification_status="unverified"`.
- **Module D — Evidence-Grounded Patient Summaries (`patient_summary/`):** IPS-inspired deterministic summary with per-claim `record_id` citations, explicit missing/conflicting record reporting, and deterministic claim-citation validation for optional LLM narratives.

---

## Quickstart Commands

All commands run from `ilera-intelligence/`:

```bash
# 1. Install dependencies (Python 3.12+)
make install

# 2. Generate reproducible synthetic dataset (seed=20261128)
make generate-data

# 3. Start the intelligence API locally on port 8001
make run

# 4. Run full automated tests (unit, integration, contract, security, safety)
make test

# 5. Run lint and static type checking
make lint
make typecheck

# 6. Run evaluation benchmarks (outputs evaluation/reports/benchmark_report.json)
make evaluate

# 7. Run end-to-end synthetic demonstration script
PYTHONPATH=src .venv/bin/python scripts/run_demo.py

# 8. Build and run via Docker
make docker-build
make docker-up
```

---

## Documentation Index

- **Architecture & Decisions:**
  - [Repository & Requirements Assessment](docs/architecture/repository-assessment.md)
  - [System Architecture & Data Flow](docs/architecture/system-architecture.md)
  - [Requirements Traceability Matrix](docs/architecture/requirements-traceability-matrix.md)
  - [Research Register](docs/architecture/research-register.md)
  - [Engineering Backlog](docs/architecture/engineering-backlog.md)
  - [ADR-001](docs/adr/ADR-001-service-boundary-and-statelessness.md) · [ADR-002](docs/adr/ADR-002-hybrid-terminology-and-matching.md) · [ADR-003](docs/adr/ADR-003-impact-calculation-methodology.md) · [ADR-004](docs/adr/ADR-004-document-extraction-and-llm-safety.md)
- **Integration & API:**
  - [Backend Integration Guide (AY)](docs/api/backend-integration-ay.md)
  - [Frontend UI-State Guide (Taiwo)](docs/api/frontend-ui-guide-taiwo.md)
  - [Exported OpenAPI Specification](docs/api/openapi.json)
- **Data, Models & Evaluation:**
  - [Data Dictionary](docs/data/data-dictionary.md)
  - [Model & Engine Cards](docs/models/model-cards.md)
  - [Evaluation Report](evaluation/reports/evaluation_report.md)
- **Safety, Security & Operations:**
  - [Clinical Safety Risk Register](docs/security/clinical-safety-risk-register.md)
  - [Security Threat Model](docs/security/security-threat-model.md)
  - [Privacy Governance & NDPA 2023 Checklist](docs/security/privacy-governance-checklist.md)
  - [Operations, Incident & Rollback Runbook](docs/runbooks/operations-and-incident-runbook.md)
- **Hackathon Cross-Country Analysis (10Alytics Health Track · SDG 12):**
  - [Analytical Report](analysis/ANALYTICAL_REPORT.md) (5 Challenge Brief areas, 6 figures, method notes, and ILERA bridge)
  - [Summary Metrics JSON](analysis/results/summary_metrics.json)
  - [Analysis & Chart Scripts](analysis/run_analysis.py) · [Chart Generator](analysis/generate_charts.py)
  - [Organizer Star-Schema Dataset](data/organizer/) (synthetic, 32 countries, 212 regions, 2018 Q1–2024 Q4)
