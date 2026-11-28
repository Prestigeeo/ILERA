# ILERA Intelligence Service — System Architecture

## 1. Architectural Overview

The ILERA Intelligence Service (`ilera-intelligence`) is a stateless, modular, API-first Python microservice designed to provide clinical standardization, explainable historical diagnostic matching, deterministic sustainability impact accounting, secure medical document extraction, and evidence-grounded patient summaries.

### Core Architectural Principles

1. **Backend-Owned Source of Truth:** AY's core backend owns patient identities, QR card issuance/revocation, staff authentication, patient consent grants, authoritative diagnostic records, and clinician review decisions. The Intelligence Service never maintains a competing patient database.
2. **Authorization & Scope Enforcement at Both Layers:** Even when called internally by AY's backend, the Intelligence Service validates a signed service-to-service JWT containing verified `facility_id`, `actor_id`, `role`, `patient_ref`, `grant_id`, `scope`, and `exp`. Records outside the authorized `patient_ref` or permitted `scope` are hard-filtered before any matching or summarization runs.
3. **Deterministic Core First, Optional AI Enhancement:** Terminology normalization, compatibility filtering, impact mathematics, and structured summaries operate deterministically with zero external LLM dependency. Optional semantic similarity (TF-IDF / embedding cosine) and optional grounded narrative summarization are strictly additive and benchmarked against deterministic baselines.
4. **Human-in-the-Loop Clinical Safety:** The system only surfaces candidate historical results (`POTENTIAL_HISTORICAL_MATCH`, `REVIEW_REQUIRED`, `UNVERIFIED_RECORD_AVAILABLE`, `INSUFFICIENT_CONTEXT`, `NO_MATCH_IN_AUTHORIZED_RECORDS`). It never cancels orders, diagnoses patients, or declares a repeat test unnecessary.

---

## 2. System & Data-Flow Diagram

```mermaid
flowchart LR
    T["Taiwo: Frontend UI (Card Scan / Clinician / Impact)"] -->|"HTTPS + User Auth"| AY["AY: Core Backend (Auth, Grants, Records, Decisions)"]
    AY -->|"Signed Service JWT + Authorized Payload"| API["Prestige: Intelligence API (FastAPI /api/v1)"]

    subgraph "ILERA Intelligence Service"
        API --> SEC["Auth & Scope Guard (JWT, Role, Grant Check)"]
        SEC --> MODB["Module B: Terminology & Unit Normalizer (LOINC/UCUM)"]
        SEC --> MODC["Module C: Diagnostic History Matcher & Policy Engine"]
        SEC --> MODE["Module E: Sustainability Impact Engine (Idempotent)"]
        SEC --> MODA["Module A: Document Extraction & Provenance (P1)"]
        SEC --> MODD["Module D: Evidence-Grounded Summary Builder (P1)"]

        MODC --> MODB
        MODA --> MODB
        MODD --> PROV["Evidence & Claim Verifier"]
    end

    REG["Versioned Reference Registries (Terminology, Policies, Impact Coefficients)"] --> MODB
    REG --> MODC
    REG --> MODE
```

---

## 3. Module Responsibilities

| Module | Package | Responsibility | Persistence |
| :--- | :--- | :--- | :--- |
| **Core & Security** | `core/` | Config, structured PHI-safe logging, JWT & scope verification, safe exception mapping | None |
| **API Layer** | `api/` | Versioned `/api/v1/*` routes, `/health/live`, `/health/ready`, `/metrics`, correlation ID & size-limit middleware | None |
| **Module A (P1)** | `document_intelligence/` | MIME/size/bomb checks, prompt-injection scan, PyMuPDF text/table parsing, Pillow image preprocessing + pluggable OCR, field extraction + provenance | Ephemeral in-memory processing only |
| **Module B (P0)** | `terminology/` | Text/Unicode normalization, curated alias resolution, RapidFuzz lexical matching, LOINC/UCUM lookup, dimensional unit conversion, ambiguity detection | Read-only versioned JSON/YAML catalog |
| **Module C (P0)** | `retrieval/` & `diagnostic_intelligence/` | Patient/scope hard-filtering, exact + alias + lexical + optional TF-IDF semantic retrieval, analyte/specimen/method compatibility checks, versioned policy engine, transparent ranking & explanations | Read-only versioned policy catalog |
| **Module D (P1)** | `patient_summary/` | Deterministic IPS-inspired structured summary, evidence bundle builder, optional provider-agnostic LLM narrative, strict citation & claim validator, deterministic fallback | None |
| **Module E (P0)** | `impact/` | Idempotent decision event ingestion (`otherwise_planned=true` gate), reversals, versioned coefficient registry, Naira proxy savings & LCA resource estimates, explicit confidence classification | Configurable idempotency store (in-memory for standalone demo; pluggable for backend persistence) |

---

## 4. Provisional Deployment Topology

- **Local / Hackathon Demo:** Docker Compose running `ilera-intelligence` on port `8001` alongside AY's backend (`8000`) and Taiwo's frontend (`3000`). Uses CPU-only Python 3.12+ slim container, non-root user, read-only reference registries, and synthetic-data-only mode enabled by default (`ILERA_SYNTHETIC_ONLY=true`).
- **Real Clinical Staging (Future):** Requires TLS termination, KMS-backed JWT key rotation, approved Nigerian hosting/NDPA compliance sign-off, clinical policy sign-off, and PostgreSQL-backed idempotency/audit persistence owned by AY's backend.
