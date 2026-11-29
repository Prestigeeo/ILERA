# AY backend work plan and handover

Source: ILERA PRD v1.0, pages 2–7, reviewed 29 November 2026; existing frontend
`ilera-web/src/lib/api/endpoints.ts`, `schemas.ts`, `types/domain.ts`; intelligence integration draft.
The PRD describes proposed team choices. This implementation uses local-demo defaults,
not an assertion that AY has approved the contracts.

| Step | AY responsibility / PRD | Acceptance evidence | Status |
| --- | --- | --- | --- |
| 1 | API foundation, database, facility/staff authentication (FR-03) | Login/me/logout work; inactive staff/unverified facilities denied; sessions survive restart and revoke immediately; passwords hashed | Implemented; automated tests in tests/test_auth.py |
| 2 | Patient enrollment, duplicate review, unique health IDs, cards (FR-01/02) | Enrollment persists; likely duplicates require explicit review; opaque card resolves minimal identity; revoked QR fails; reissue preserves patient/history | Implemented; automated tests in tests/test_identity.py |
| 3 | Access requests, patient approval/denial, grants (FR-04) | Bind patient/facility/staff/role/scope/purpose/expiry; simulated OTP explicitly labeled; denial, expiry and revocation enforced on current demographic reads; reusable guard for future clinical routes | Implemented for synthetic demo; tests/test_grants.py; independent patient authentication and browser validation remain |
| 4 | Encounters, results, authorized clinical history (FR-05/06/07) | Clerk may create authorized encounters but never read results; lab submission retains source/author/timestamps; cross-patient references rejected | Implemented; tests/test_clinical.py; frontend form updates remain browser-unverified |
| 5 | Test orders and intelligence bridge (FR-08) | Backend selects authorized records, mints scoped service JWT, maps response to frontend schema; outage returns safe unavailable state | Implemented; tests/test_orders.py includes actual sibling-service contract test; deployed/browser integration pending |
| 6 | Clinician decisions, order disposition, durable impact accounting (FR-09) | Persist before reporting; unique order/idempotency keys; retries/restarts/reversals cannot inflate counts; necessary repeats add no savings | Implemented; tests/test_decisions.py; correction/reversal UI and browser checks pending |
| 7 | Facility-scoped audit/impact APIs, integration and deployment (FR-10) | Facility isolation; complete two-facility journey and denial/revocation/repeat paths; frontend checks; Docker, locks, CI and HTTPS smoke tests | Next; facility-scoped impact API is already implemented in step 6 |
| 8 | Document verification and grounded summary integration (FR-11/12) | Extraction remains unverified until authorized verification; claims link to permitted records | Stretch after P0 |

## Endpoint sequence

1. `/auth/login`, `/auth/me`, `/auth/logout`, `/health/live`, `/health/ready`.
2. `POST /patients`, `GET /patients/resolve`, `POST /cards`, card revoke/reissue routes.
3. Access request create/read/approve/deny, grant lookup/revoke (align exact paths with frontend).
4. `POST /encounters`, `POST /results`, `GET /patients/{id}/summary`.
5. `POST /orders`, `POST /intelligence/match`, optional internal authorized-record endpoint.
6. `POST /decisions`, durable decision corrections and impact event mapping.
7. `GET /impact`, `GET /audit`, guarded explicit demo reset and deployment checks.

## Decisions and unresolved contracts

- Keep core backend under this Git repository at `core-backend/`, separate from the intelligence package.
- Use SQLite locally, as explicitly permitted by the PRD; one authoritative database for core records.
- Match existing frontend uppercase roles and public schemas; translate to intelligence lowercase roles internally.
- Auth uses opaque server-side sessions instead of browser JWTs, making logout and staff suspension immediate.
- Staff/facility management has no public provisioning endpoint yet. The explicit seed CLI provisions only fictional demo accounts.
- Approval uses a clearly simulated workflow for the demo; genuine patient identity verification is deferred.
- Result and order submission require encounter_id; both forms collect the ID from check-in. Backend and database enforce patient/facility agreement.
- Grants never transfer between clerk and clinician: step 3 binds approval to the requesting staff member, facility and role. Every actor needs a separate approval.
- Core persisted active decisions and versioned coefficient snapshots now drive impact totals; the intelligence service's in-memory impact ledger is not used for durable accounting.
- Do not change frontend mock mode globally until the integrated backend flow passes.
- Step 3 requires Demographics grants for full patient GETs even at the enrolling facility. Card administration stays restricted to enrolling-facility clerks/admins. Scans return minimal identity and never create a grant.
- Simulated approval uses the same signed-in staff browser and an explicitly simulated OTP. There is no independent patient authentication or SMS integration; do not describe this as real consent verification.
- Encounter/result routes check grants inside their transactions. History response fields are filtered by current scope and role; lab/clerk summaries never include past results. Future order/decision routes must preserve these checks.
- Result verification means explicit synthetic staff attestation, not independent authenticity. Source/author/timestamps are server assigned, immutable through current API, and persisted for the intelligence bridge.
- The matching bridge uses submission time for the service's required issue timestamp because original report issue time is not captured. Each candidate carries this limitation and displays collection date; extend the source schema before clinical deployment.
- Step 5 grants authorize only the requesting clinician's order at their facility. HTTP calls use bounded scoped JWTs; session/grant/order state is rechecked before returning candidates. No autonomous order cancellation occurs.
- Registration timing is client-reported. Do not present stored timing fields alone as a controlled baseline evaluation.
- Step 6 requires verified authorized matching evidence plus explicit planned/not-performed confirmations for counted reuse. Decisions and corrections retain original history; reversals reopen the order for review and require rematching before renewed reuse.
- All demo impact is Simulated; missing or partially covered metrics are Unavailable. Environmental estimates additionally require standalone-collection confirmation. Package versioned reference JSON artifacts with the backend in step 7.
- Card replacement requires revocation first, preserves the patient ID, and is retry-safe. No physical QR printing/scanning has been verified against the live backend yet.
- Clinical policy decisions, national interoperability, billing and production certification are outside this MVP.

## Shared work rather than AY-only work

API/schema alignment, synthetic fixtures, security review, final deployment, demonstration,
physical-card testing, pitch and submission remain team responsibilities. Matching algorithms,
terminology and scientific evaluations stay in Prestige's intelligence workstream; UI/card artwork stay with Taiwo.
