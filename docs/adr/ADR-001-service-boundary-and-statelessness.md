# ADR-001: Service Boundary, Statelessness, and Authorization Enforcement

**Status:** Proposed (Pending joint sign-off with AY & Taiwo)  
**Date:** 2026-11-28  
**Owner:** Prestige (AI & Intelligence Engineering)

## Context

ILERA divides work across Frontend (Taiwo), Backend (AY), and AI/Intelligence (Prestige). AY's backend is the authoritative system of record for patients, cards, facilities, staff, consent grants, clinical records, and review decisions. Under NDPA 2023 (Section 30 & 65), health data is sensitive personal data requiring strict access control and data minimization.

## Decision

1. **Stateless Intelligence Processing:** The Intelligence Service will not persist patient clinical records, uploaded documents, or patient demographics to its own database. Request payloads carry only the authorized records needed for the immediate operation (or a backend-issued reference fetched via an authenticated, patient-scoped backend client).
2. **Independent Scope Verification:** Every clinical endpoint requires a signed service-to-service JWT (`Authorization: Bearer <token>`) containing `iss`, `aud`, `exp`, `actor_id`, `role`, `facility_id`, `patient_ref`, `grant_id`, and `scope`. Request-body `patient_ref` must match the token's `patient_ref`, and `registration_clerk` roles are explicitly blocked from clinical matching, extraction, and summary endpoints (`403 Forbidden`).
3. **Impact Idempotency Boundary:** Module E maintains an idempotent decision ledger keyed by `decision_event_id` behind a repository interface (`InMemoryImpactStore` for standalone/demo mode, easily backed by backend persistence or SQLite/Postgres if agreed with AY).

## Consequences

- Zero risk of the Intelligence Service becoming a stale or unauthorized shadow EHR.
- Consent revocation or grant expiration at AY's backend immediately blocks subsequent intelligence calls (and in-flight token expiry is enforced locally).
- Slightly larger request payloads when AY passes authorized historical records inline, which keeps latency predictable (`< 2 s`) and eliminates extra network round-trips for P0 matching.
