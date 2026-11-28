# ILERA Intelligence Service — Repository & Requirements Assessment

**Date:** 2026-11-28  
**Author:** Prestige (AI & Intelligence Engineering)  
**PRD Baseline:** ILERA Product Requirements Document v1.0 (Proposed MVP for joint team approval, 28 November 2026)

---

## 1. Initial Repository State

Upon inspection of `/Users/prestige/Workspace/ILERA`:

- The repository directory was empty at initialization (no existing backend, frontend, database migrations, or CI configuration present).
- No pre-existing code from AY (Backend) or Taiwo (Frontend) exists in this workspace.
- Environment runtime detected: Python 3.14.6 (`/opt/homebrew/bin/python3`), Git 2.55.0, Docker CLI installed (daemon inactive at inspection time), no system `tesseract` binary installed.

Because the workspace is empty, this workstream scaffolds an independently deployable intelligence service under `ilera-intelligence/` with clear, versioned integration contracts and mock backend adapters so development and verification are never blocked while AY and Taiwo build their services.

---

## 2. Confirmed Requirements vs. Proposed Assumptions

### Confirmed in PRD v1.0 (Proposed for Joint Team Approval)

| Area | PRD Reference | Status / Details |
| :--- | :--- | :--- |
| **Product Scope** | PRD §01–02 | Two simulated participating facilities, synthetic patients, ATM-sized QR card (`85.6 × 54 mm`), opaque QR reference (no clinical data or reusable auth token in QR), shared demo DB representing cross-facility exchange. |
| **P0 Functional Requirements** | PRD §03 (FR-01 to FR-10) | Enrollment, QR issuance/revocation, staff/facility auth, scoped patient authorization (proposed 10-min grant), encounter creation, structured diagnostic results, clinical history review, **test-order matching (`FR-08`)**, **clinician decision recording (`FR-09`)**, and **impact & audit trail (`FR-10`)**. |
| **P1 Stretch Requirements** | PRD §03 (FR-11, FR-12) | `FR-11`: Extract data from synthetic reports (requires verification before becoming trusted). `FR-12`: Generate grounded summary (every factual claim links to a record; unknown stays unknown). |
| **Non-Goals** | PRD §02 | NFC hardware, national ID integration, real hospital onboarding, autonomous diagnosis, automatic test cancellation, billing, full offline exchange, imaging-file storage, production compliance certification. |
| **Architecture Split** | PRD §04 | React/Next.js frontend (Taiwo) → FastAPI REST backend (AY) + PostgreSQL/SQLite → Python intelligence service (Prestige). Backend is source of truth for permissions, records, and decisions. |
| **Core Matching Guardrails** | PRD §05 | Normalize via curated alias dictionary + selected standard codes; exact concept matches first; preserve specimen/method/panel differences; abstain on uncertainty; `review_required=true`; no clinical appropriateness from recency alone; synthetic data only; precision $\ge 0.90$, recall $\ge 0.80$, latency $< 2\text{ s}$ locally. |
| **Impact Guardrails** | PRD §06 | Only count unique planned orders explicitly marked *not performed* because prior evidence was accepted (`otherwise_planned=true`); exclude deferred or clinically required repeats; label proxy prices/estimates; report unavailable when credible coefficients are missing. |

### Open Decisions Requiring Joint Alignment (PRD §04, §08)

1. Exact JSON field names, enum values, and HTTP error codes (`401/403/404/409/422`) with AY's FastAPI backend.
2. Service-to-service authentication mechanism (proposed: short-lived HMAC/RSA-signed JWT bearer tokens with `iss`, `aud`, `exp`, `sub`, `patient_ref`, `facility_id`, `role`, `scope`, `grant_id`).
3. Standardized test catalog and Nigerian proxy price / resource coefficient assumptions (synthetic placeholder values must be explicitly flagged until validated).
4. Patient approval UX (patient portal vs. simulated OTP) and clinician review UI states with Taiwo.
5. Note on Problem Statement Evidence: PRD §01 explicitly states that the proposed "40% survey statistic" is **not** treated as established fact and must not be cited as verified Nigerian evidence.

---

## 3. Identified Conflicts & Design Resolutions

| Topic | PRD v1.0 | Detailed Engineering Spec | Resolution Adopted |
| :--- | :--- | :--- | :--- |
| **Endpoint Paths** | `POST /intelligence/match`, `POST /decisions`, `GET /impact` (backend-facing) | `/api/v1/documents/extract`, `/api/v1/terminology/normalize`, `/api/v1/diagnostics/match`, `/api/v1/patients/summary`, `/api/v1/impact/calculate`, `/api/v1/impact/aggregate` | Intelligence Service exposes `/api/v1/*` internal service endpoints documented for AY's backend to call behind `POST /intelligence/match`, `POST /decisions`, and `GET /impact` (plus a compatibility alias or clear mapping in the integration guide). |
| **OCR Engine** | P1 stretch only (`FR-11`), non-goal: imaging-file storage | Evaluate PyMuPDF, Tesseract, PaddleOCR, OpenCV | Use PyMuPDF for native PDF text/layout extraction and Pillow for image handling/preprocessing, with a pluggable OCR adapter interface (supporting Tesseract when installed and a deterministic structured-text/mock OCR fallback for environments without native Tesseract binary). |
| **LLM Integration** | P1 stretch (`FR-12`) | Provider-agnostic interface; deterministic fallback mandatory | Implement deterministic template-based evidence-grounded summary builder as primary reliable baseline (P1) plus provider-agnostic `ModelProvider` abstraction with strict citation verification and prompt-injection defense; zero hard dependency on external LLM APIs. |
| **Persistence** | Backend owns main DB | Do not create competing source of truth for patient records | Intelligence Service stores **no persistent PHI/patient records**. It maintains only in-memory/configured idempotent impact decision state (or backend-persisted event log via adapter) and versioned read-only reference registries (terminology, policies, coefficients). |

---

## 4. Technical & Clinical Risks Identified Pre-Implementation

1. **Scope / Integration Drift:** Without AY's live backend, schema mismatches could break integration. *Mitigation:* Freeze provisional Pydantic contracts + JSON schemas + mock backend client + consumer contract tests in Phase 1.
2. **Silent Clinical Mismatch:** Similar test names (e.g., *Fasting Blood Glucose* vs. *Random Blood Glucose*, *Serum Creatinine* vs. *Urine Creatinine*, *Total Bilirubin* vs. *Direct Bilirubin*, *HbA1c* vs. *Blood Glucose*) can cause false-positive matches. *Mitigation:* Specimen/component/analyte incompatibility rules override lexical/embedding similarity; hard-negative regression tests enforced as release gates.
3. **Authorization Bypass / Cross-Patient Leakage:** Caller-supplied `patient_ref` could be spoofed if unverified. *Mitigation:* Require verified service JWT claims (`patient_ref`, `grant_id`, `scope`, `exp`) and filter every candidate record strictly by token-authorized `patient_ref` and `facility_id` scope.
4. **Fabricated Environmental Savings:** Over-claiming sustainability gains or double-counting alerts. *Mitigation:* Idempotent event-ID tracking, strict eligibility gate (`otherwise_planned=true` and `outcome=REUSED_PRIOR_RESULT` and `repeat_order_cancelled=true`), and explicit `Observed` / `Estimated` / `Simulated` / `Unavailable` classifications.
5. **Prompt Injection via Clinical Documents:** Embedded instructions inside uploaded PDFs/reports. *Mitigation:* Treat extracted text strictly as untrusted data, strip/flag injection patterns, never execute tools from document content, validate all outputs with Pydantic schemas.
