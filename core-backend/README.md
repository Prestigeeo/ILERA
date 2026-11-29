# ILERA Core Backend

AY's identity, authorization and persistence workstream, started while AY is unavailable.
This directory is an independent FastAPI service in the existing repository. It does not
replace the intelligence service. Synthetic local demonstration only; real patient mode is rejected.

## Step 1 implemented

- Versioned SQLite migrations with foreign keys and transactional writes.
- Two synthetic facilities and five staff identities matching the frontend fixtures.
- Explicit, non-destructive account seeding; no auto-created accounts or built-in login password.
- Scrypt password hashes with per-account random salts.
- `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`, matching the frontend's `{staff}` response.
- Opaque HttpOnly, SameSite=Strict cookies; only token hashes stored; 15-minute absolute expiry.
- Persistent logout/revocation, session rotation, active-staff and approved-facility checks on every access.
- Durable per-client login throttling, trusted-origin browser writes, credentialed CORS and no-store responses.
- Minimal persistent login/logout audit events without passwords, session tokens or clinical payloads.
- Liveness/readiness endpoints, OpenAPI at `/openapi.json`, interactive API docs at `/docs`.

## Step 2 implemented

- `POST /patients`: validated enrollment, random `ILR-XXXX-XXXX` health IDs, likely-duplicate
  checks using normalized name + DOB or phone + DOB, explicit override reason and audit trail.
- `GET /patients/{id}`: demographics/card history, now protected by a live Demographics grant (step 3).
- `GET /patients/resolve?card_ref=...` or `?health_id=...`: authenticated minimal identity lookup.
- `POST /cards`: first issuance; retries return the same card.
- `POST /cards/{card_ref}/revoke`: immediate QR invalidation; reason persisted.
- `POST /cards/{card_ref}/reissue`: replace a revoked card while preserving patient identity.
- Schema migration v2 preserves v1 auth data; transactions and a unique partial index prevent
  multiple live cards, including simultaneous issuance/reissue requests.

QR payload is only a random opaque reference. It never contains demographics or grants.
Revoked QR references fail even after replacement. Manual health-ID lookup remains available
when a card is lost, and never grants access to records. `REISSUED` means the replacement is live;
the old card remains `REVOKED`.

Before first card issuance, the existing frontend contract uses `card_ref=""`, an empty history,
`card_status="ACTIVE"`, and enrollment time in `issued_at`; the empty reference is the authoritative
indicator that no card exists. No active card is stored until `POST /cards` succeeds.

Only clerks/admins can enroll or manage cards. Card administration remains limited to the enrolling
facility. Demographic sharing is separately protected by step 3 grants at every facility.
Cross-facility lookup is available to clerks/clinicians (and identity-management admins), not lab personnel.
Duplicate candidates expose only ID/name/DOB for manual review, not addresses/contact/clinical records.
Duplicate matching is a deterministic baseline, not comprehensive patient identity resolution.
Typographic name errors, differently formatted international phone numbers and changed DOB may evade it.
All entered data must be synthetic; configuration cannot detect whether a supplied name is real.

## Step 3 implemented

- `POST /access-requests`: scope/purpose validated against role; patient, staff, facility and role bound server-side.
- `GET /access-requests/{id}`: status for the same requesting staff/facility/role only.
- `POST /access-requests/{id}/approve`: six-digit simulated OTP required, duration 1–10 minutes.
- `POST /access-requests/{id}/deny`: reject a pending request; repeated denial is safe.
- `GET /patients/{id}/active-grant`: only the caller's unexpired approved grant, otherwise `null`.
- `POST /grants/{id}/revoke`: immediate invalidation; repeated revocation is safe.
- Migration v3 stores grants, approval timing, failures and lifecycle audit events.

Pending requests expire after five minutes. Five incorrect OTP attempts deny the request; failure
counts survive restart. Approval consumes the code, cannot be replayed to extend expiry, and is
serialized against revocation/denial. Creating a new request revokes older requests/grants for the
same actor and patient, preventing fallback to an earlier approval. Expiry is evaluated against the
server clock on every authorization check; expired stored rows need no scheduler to stop granting access.

| Role | Allowed scope | Required purpose |
| --- | --- | --- |
| Registration clerk | Demographics | Registration only |
| Clinician | Demographics and/or Diagnostic results | Diagnostic review |
| Lab personnel | Demographics and/or Diagnostic results | Result entry |
| Facility admin | No sharing grant | Administrative enrollment/card operations only |

The reusable `require_patient_access` guard checks role permission separately from grant scope.
A lab result-entry grant is not permission to view clinical history; step 4 must apply the specific
read/write role rules. All full demographic GETs now require a Demographics grant, including reads
at the enrolling facility. Enrollment responses still return the newly created identity, and enrollment
facility clerks/admins can administer cards. A demographic grant does not authorize card management.
For full patient-hub use, include Demographics; a clinical-only grant does not permit the demographic GET.

### Explicit simulated-approval boundary

This is not patient authentication, SMS delivery, or verified consent. The synthetic-only backend
returns the simulated code to the authenticated requester, so the same signed-in browser can open
the approval screen and role-play the patient. Knowing the request ID or card reference alone never
permits anonymous approval. Unauthenticated callers and other staff/facilities cannot inspect,
approve, deny or revoke it. An independent patient portal and patient-controlled revocation require
a separate authenticated patient channel and remain outside this demo implementation.

Codes are stored only as synthetic demonstration values, omitted from terminal-state responses,
cleared on approval/denial/revocation and excluded from audit events. Real-patient mode stays rejected.

The frontend approval button now submits the simulated code. The patient hub shows the access
request form on a demographic 403, keys grants by staff, and removes demographic caches when a grant
ends. These browser changes have not been built or exercised locally because frontend dependencies
are absent. Admin reprinting via the full demographic endpoint is intentionally unavailable; use an
authorized registration clerk with a Demographics grant for the current print flow.

## Step 4 implemented

- `POST /encounters`: clerks/clinicians with live Demographics grants can register a visit.
  Facility, creator, authorizing grant and timestamp are assigned by the server. Optional paired
  registration duration/mode fields are persisted as client-reported demo timings, not validated measurements.
- `POST /results`: lab personnel with a Diagnostic Results / Result entry grant submit structured results.
  `encounter_id` is required and must belong to the same patient and submitting facility. The database
  also enforces that association with a composite foreign key. No implicit 'latest encounter' selection.
- `GET /patients/{id}/summary`: demographic fields only when the grant includes Demographics;
  diagnostic history only for clinicians with Diagnostic Results scope. Clerks and lab personnel get
  `results: []` and an explicit scope limitation, never historical laboratory values.
- `GET /results/{id}`: clinician-only individual result retrieval with current patient authorization.
- Migration v4 persists encounters, results, source snapshots, author/grant references and write-retry records.

Result provenance includes the original facility name/ID, submitting lab staff, timestamp, encounter,
and opaque provenance reference. Source snapshots survive facility renaming. No result update/delete
endpoint is provided yet; a future amendment workflow must preserve the original record. `attested=true`
maps to `VERIFIED` for the existing frontend contract, with `verification_method=STAFF_ATTESTATION_SYNTHETIC`.
This means a simulated staff attestation, not independent report authentication or clinical validation.
Unattested submissions remain `UNVERIFIED`. Submitted codes/units are preserved; terminology validation
and matching belong to the intelligence integration. No diagnosis or clinical interpretation is generated.

Encounter/result POSTs accept an optional `Idempotency-Key` (1–128 characters). The same actor/key/body
returns the stored response after a fresh authorization check; a changed body conflicts with 409.
Keys persist across restart and concurrent requests are serialized. Without a key, each accepted POST
creates a new record. The frontend forms now retain a key while retrying unchanged submissions; this
in-memory protection does not survive a browser reload. A new timing run intentionally starts a new visit.

The frontend result form now requires the encounter ID copied from the registration confirmation.
Results from Hospital A can be reviewed at Hospital B after that clinician obtains a separate grant.
The summary returns at most 100 results and explicitly reports truncation; full pagination is deferred.
This is a structured record summary, not the optional grounded narrative feature.

## Step 5 implemented

- `POST /orders`: clinician-only, requires a live Diagnostic Results / Diagnostic review grant
  and an encounter at the clinician's facility for the same patient. Persists a `PROPOSED` order;
  optional `Idempotency-Key` prevents repeat creation across retries/restarts.
- `POST /intelligence/match`: accepts an order ID and patient ID. Existing frontend test fields
  are allowed only if they agree with the stored order. Caller-supplied historical records are rejected.
- The backend selects the patient's stored results, passes only matching-relevant fields, and mints
  a service JWT limited to this patient/grant/clinician/facility and the `intelligence:match` scope.
  Token lifetime is at most 60 seconds and never exceeds the patient's grant expiry.
- The service response is checked for request/patient/encounter context, review-required status,
  allowed classifications, known candidate IDs/evidence and duplicate candidates. Values, dates,
  source and verification status displayed in candidates come from the authoritative core records.
- Staff session, facility approval, active grant identity and order state are checked again after
  the HTTP call. Revocation can proceed during matching because no database transaction spans the network call.
- Missing credentials, HTTP errors/timeouts and invalid responses return `SERVICE_UNAVAILABLE`
  with no candidates. The proposed order is retained; matching never cancels or confirms an order.

Configure `ILERA_CORE_INTELLIGENCE_JWT_SECRET` and the intelligence service's `ILERA_JWT_SECRET`
to the same securely supplied value (at least 32 characters). No fallback shared secret is used.
Core defaults to `http://127.0.0.1:8001`, a 1.5-second HTTP timeout, no redirects/retries, a pooled
client and a 2 MB response cap. The JWT issuer/audience defaults match the intelligence service.
Use HTTPS or a protected internal network for any deployed service-to-service traffic.

The matching limit is 500 historical results. Larger histories or stored field values exceeding
the intelligence contract return an explicit manual-review limitation rather than silently truncating
medical values. The current data model stores collection date and submission time, not original
report issue time. The bridge uses submission time for the service's required issue timestamp and
adds an explicit limitation to each displayed candidate. The UI shows the stored collection date;
recency must not be treated as clinical suitability.

The order form now requires the local encounter ID and keeps a retry key for unchanged inputs.
Repeated matching of the same form uses the same proposed order. Proposed orders are not confirmed
test execution; the UI no longer claims an unsaved order was submitted when backend creation fails.
Browser/physical workflow validation is still pending.

## Step 6 implemented

- `POST /decisions`: clinician-only, requires current Diagnostic Results authorization, ownership
  of the order at the clinician's facility, an explicit outcome/reason, and `Idempotency-Key`.
- `GET /decisions/{id}` and `GET /orders/{id}/decisions`: authorized decision/history retrieval.
- `POST /decisions/{id}/correct`: atomically supersedes the active decision with a new revision.
  Body: `{ "reason": "Correction explanation", "decision": { ...complete decision input... } }`.
- `POST /decisions/{id}/reverse`: deactivates the original decision, removes its impact contribution,
  reopens the proposed order and clears prior matching evidence. Body: `{ "reason": "Reversal explanation" }`.
- Corrections/reversals require their own `Idempotency-Key` and current clinician authorization.
- `GET /impact`: aggregate active decisions for the authenticated clinician/admin's facility only.
  Caller-supplied facility query parameters do not change authorization. Clerks/lab staff are denied.

Migration v6 stores matching evidence, decision revisions, change events and immutable calculation
snapshots. A partial unique index allows only one active decision per order. Decision creation,
order state, coefficient snapshot, audit event and idempotency record commit together. Corrections
and reversals serialize against other changes; validation failures roll back the entire change.
Original decision fields remain stored, with only their active flag changed. There is no delete API.

Confirmed avoided tests require `REUSED_PRIOR_RESULT`, a verified result from this patient,
a persisted authorized candidate from the matching workflow, `otherwise_planned=true`, and
`repeat_order_performed=false`. Rejection requires a result reference; repeat/defer may omit it.
Unverified/cross-patient/unmatched results cannot count as confirmed reuse. Matching is evidence
for clinician review, never an autonomous decision. A new decision after reversal requires a new
idempotency key; reuse additionally requires matching again. Corrections can reuse preserved
matching evidence, but still require current access to the same patient and result.

The repeat-required outcome expresses clinical intent, not proof a test was performed. The frontend
no longer infers `repeat_order_performed=true` from that selection. No decision dispatches or cancels
a hospital test order; `DECIDED` is ILERA's documented review state.

### Durable impact methodology

The core service reads the existing terminology/impact reference JSON at startup. Configure
`ILERA_CORE_REFERENCE_DATA_DIR` if the artifacts are elsewhere. This is a runtime artifact dependency
to package in step 7; the core does not import the intelligence engine or depend on its in-memory ledger.
For each decision it stores coefficient version, artifact SHA-256, selected coefficient, exact Decimal
calculation values, assumptions and lifecycle caveats. Totals use those snapshots and exclude inactive
decisions. A later registry edit does not retroactively change saved estimates; a correction creates a
new snapshot. New coefficient sources have not been independently validated in this step.

- Patient expenditure uses the existing synthetic NGN proxy fees, keyed by the stored order's code.
- Carbon/consumable/waste/electricity estimates require the optional clinician confirmation
  `standalone_collection_avoided=true` plus an available coefficient. Shared/unknown collection
  scenarios remain unavailable. The UI includes this optional confirmation.
- All available outcomes/estimates are labeled `Simulated`, never measured real-world savings.
- Missing factors or confirmations produce `Unavailable`. If any avoided event lacks coverage,
  the aggregate metric is unavailable with coverage `known/total`; it never silently totals a subset.
- Consumable counts are modeled test-specific collection sets, not individual items or measured waste.
- Registration time and capacity proxies remain unavailable without a controlled baseline/time factor.
- Only gross modeled savings are reported; card manufacture and digital infrastructure are excluded.

Duplicate decision keys replay the saved decision's current active/inactive state. Different bodies
under the same key conflict. A second key for an already decided order returns `ALREADY_DECIDED` and
the existing authorized decision, matching the frontend's conflict contract. Revoking sharing stops
new writes and protected reads; it does not erase previously authorized workflow facts from aggregate
facility totals. Decision correction/reversal, not consent revocation, changes those facts.

The frontend can save decisions and request impact using its existing flow. Typed correction/reversal
API helpers are provided, but history/correction/reversal screens and browser validation remain step 7.

## Verification

106 backend tests cover auth, identity/cards, grants, clinical records, matching, decisions and impact.
Tests cover persistence, migration,
denial, expiry boundaries, scope/role/patient/facility isolation, OTP failure lockout, revocation,
concurrent approval, prevention of old-grant reuse, the two-facility result journey, provenance,
unverified labels, clinical read isolation, encounter linkage, durable write retries, service outages,
response rejection, in-flight access revocation, durable decision retries, concurrent corrections/reversals,
failed-correction rollback, original-history preservation, coefficient snapshot stability and partial coverage.
The bridge contract test invokes the actual sibling
intelligence FastAPI service, including JWT verification and the matching engine, through an in-process
HTTP transport. This is not a deployed-network test. Ruff lint and formatting checks pass.
Frontend browser integration, physical scanning and real patient consent are not claimed verified.

## Run from this directory

The existing intelligence environment can run this service without dependency installation:

```sh
export PYTHONPATH=src
# Enter a synthetic demo password (12–256 characters); it is not echoed or stored in shell history.
read -s 'ILERA_CORE_DEMO_PASSWORD?Synthetic demo password: '
export ILERA_CORE_DEMO_PASSWORD
../.venv/bin/python -m ilera_core.seed
unset ILERA_CORE_DEMO_PASSWORD
../.venv/bin/uvicorn ilera_core.main:app --host 127.0.0.1 --port 8000
```

The password prompt above uses zsh, the workspace's shell. Accounts:
`clerk.a@ilera.demo`, `lab.a@ilera.demo`, `clerk.b@ilera.demo`,
`clinician.b@ilera.demo`, `admin.b@ilera.demo`.
Seeding again preserves existing passwords, facility status and staff records.

For an independent environment, create `.venv` and install `.[dev]` from this directory.
The actual-service contract test additionally requires the sibling intelligence package dependencies;
the existing parent `.venv` already supplies them. Pytest adds the sibling source directory for this test;
the core production service itself imports no intelligence engine modules.
Dependency locking and deployment packaging remain in step 7.

```sh
../.venv/bin/python -m pytest -q
../.venv/bin/ruff check src tests
../.venv/bin/ruff format --check src tests
```

## Integration boundaries

Browser sessions use cookies, not intelligence JWTs. The frontend already sends
`credentials: include`. Use the same hostname (`localhost`) for frontend and API during local testing.
The login response intentionally omits the frontend's optional bearer token.
Authentication, identity/card, grant and encounter/result/history routes work today: keep the full
frontend demonstration in mock mode until full browser integration, audit API and deployment checks pass.

The deployment must use HTTPS and `ILERA_CORE_COOKIE_SECURE=true`; SameSite=Strict expects
a same-site frontend/API deployment. Cross-site cookie deployment is not implemented.
Do not trust forwarded client IP headers: proxy-aware throttling is deferred to deployment configuration.
The limit is per directly connected client (including successful logins), so a shared proxy needs explicit design.
Sessions expire after 15 minutes even if the user remains active; refresh is not yet supported.

SQLite is the PRD-permitted local demo choice. PostgreSQL migration, production governance,
facility administration, full browser integration, deployment and production validation are still pending.
Authentication alone does not authorize patient access. See [the work plan](BACKEND_PLAN.md).
