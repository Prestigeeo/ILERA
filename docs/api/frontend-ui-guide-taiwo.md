# Frontend UI-State & Response Guide — Taiwo (Frontend)

**Status:** Provisional Guide v1.0 (Aligned with PRD §02, §05, §07 & Spec §17)

> [!WARNING]
> **Direct Access Boundary:** Taiwo's frontend must communicate with AY's backend (`POST /intelligence/match`, `POST /decisions`, `GET /impact`, `GET /patients/{id}/summary`), which handles patient consent, authentication, and relays authorized payloads to the Intelligence Service.

## 1. Diagnostic Matching UI States (`POST /diagnostics/match`)

| `status` Field | Meaning | Required UI Presentation |
| :--- | :--- | :--- |
| `POTENTIAL_HISTORICAL_MATCH` | One or more verified, clinically compatible prior results found | Show candidate cards with **source facility**, **collection/issue date**, **result + unit**, **reasons**, **limitations**, and action buttons (`Accept Prior Result`, `Order Repeat - Clinically Necessary`, `Defer`). Never auto-select or auto-cancel! |
| `REVIEW_REQUIRED` | Candidate found, but partial match, missing indication, or older/unverified caveats exist | Highlight amber review banner; display `limitations` prominently alongside candidate provenance. |
| `UNVERIFIED_RECORD_AVAILABLE` | Only unverified (e.g., patient-uploaded / newly extracted) records match | Display distinct **"Unverified Source — Confirm Before Clinical Use"** badge. Must never look identical to facility-verified results. |
| `INSUFFICIENT_CONTEXT` | Proposed test name is ambiguous or lacks specimen/indication needed for safe matching | Display abstention notice asking clinician to clarify test/specimen; allow normal test ordering without friction. |
| `NO_MATCH_IN_AUTHORIZED_RECORDS` | No compatible prior results in patient's authorized history | Show clean empty state: *"No matching prior results found in authorized records. Proceed with clinical order."* |
| `SERVICE_UNAVAILABLE` | Connectivity or backend failure | Show fallback banner: *"Intelligence matching unavailable — proceed with manual clinical workflow."* |

## 2. Clinician Decision Form Requirements (PRD FR-09)

To ensure accurate SDG 12 accounting without pressuring clinicians:
- **Outcome options:** `REUSED_PRIOR_RESULT`, `REPEAT_CLINICALLY_NECESSARY`, `DEFERRED`, `REJECTED_PRIOR_RESULT`.
- **Required field when `REUSED_PRIOR_RESULT`:** Checkbox/boolean `"Confirm this repeat test would otherwise have been ordered"` (`otherwise_planned`) and `"New order not performed"` (`repeat_order_performed: false`).
- **Clinically necessary repeats:** Provide quick, low-friction reasons (e.g., `New or worsening symptoms`, `Clinical monitoring / trend check`, `Prior result insufficient or unverified`). Display reassurance that clinically required repeats carry **zero penalty**.

## 3. Impact Dashboard Display Rules (PRD §06)

- Always show **Evidence Classification badges** (`Observed`, `Estimated`, `Simulated`, `Unavailable`).
- If a metric returns `classification: "Unavailable"`, display `"Not estimated (no verified local coefficient)"` rather than `0`.
- Show **Clinically Necessary Repeats** alongside **Confirmed Avoided Tests** so reviewers see clinical safety is never compromised.
