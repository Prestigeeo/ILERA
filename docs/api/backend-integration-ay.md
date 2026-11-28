# Backend Integration Contract Draft — AY (Core Backend)

**Status:** Provisional Contract v1.0 (Aligned with PRD §04 & Intelligence Spec §16–17)  
**Service Base URL (Local Demo):** `http://localhost:8001`  
**Auth Scheme:** `Authorization: Bearer <service-jwt>` (signed HS256/RS256 short-lived JWT issued by AY's backend)

## 1. Required JWT Claims (Issued by AY Backend)

```json
{
  "iss": "ilera-core-backend",
  "aud": "ilera-intelligence",
  "sub": "staff_doc_012",
  "actor_id": "staff_doc_012",
  "role": "clinician",
  "facility_id": "facility_b",
  "patient_ref": "pat_syn_001",
  "grant_id": "grant_9001",
  "scope": ["clinical:read", "intelligence:match", "summary:read"],
  "purpose": "treatment",
  "iat": 1795881000,
  "exp": 1795881600
}
```

- **Role Matrix:**
  - `clinician`: Allowed on `/diagnostics/match`, `/patients/summary`, `/terminology/normalize`, `/documents/extract`, `/impact/calculate`, `/impact/aggregate`.
  - `lab_staff`: Allowed on `/terminology/normalize`, `/documents/extract`. Blocked (`403`) on `/patients/summary` unless explicitly granted clinical read scope.
  - `facility_admin`: Allowed on `/impact/aggregate`, `/health/*`. Blocked (`403`) on patient-level clinical payloads.
  - `registration_clerk`: Explicitly blocked (`403`) from all clinical intelligence endpoints (per PRD FR-07).

## 2. Endpoint Mapping Between PRD §04 and Intelligence API v1

| AY Backend Public Route (PRD §04) | Intelligence Service Internal Route | Purpose |
| :--- | :--- | :--- |
| `POST /intelligence/match` | `POST /api/v1/diagnostics/match` | Normalize proposed test + rank authorized historical records + return explainable candidates |
| (Support endpoint) | `POST /api/v1/terminology/normalize` | Normalize test names & units against curated LOINC/UCUM catalog |
| `POST /decisions` | `POST /api/v1/impact/calculate` | Record idempotent clinician review decision & calculate single-event impact |
| `GET /impact` | `GET /api/v1/impact/aggregate` (and `POST /api/v1/impact/aggregate`) | Aggregate observed & estimated savings by facility/period |
| `GET /patients/{id}/summary` | `POST /api/v1/patients/summary` | Generate evidence-grounded patient summary from authorized records |
| (P1 Report Upload) | `POST /api/v1/documents/extract` | Extract structured lab fields + provenance (`verification_status=unverified`) |

## 3. Standard Error Response Envelope

All `4xx`/`5xx` errors return predictable structured JSON with correlation ID and zero stack traces or PHI:

```json
{
  "error": {
    "code": "PATIENT_SCOPE_MISMATCH",
    "message": "Request patient_ref does not match authorized grant token.",
    "correlation_id": "corr_8f21a904",
    "retryable": false
  }
}
```

| HTTP Status | Error Code(s) | Meaning |
| :--- | :--- | :--- |
| `401` | `AUTH_MISSING`, `TOKEN_INVALID`, `TOKEN_EXPIRED` | Missing, malformed, untrusted, or expired service token |
| `403` | `ROLE_FORBIDDEN`, `INSUFFICIENT_SCOPE`, `PATIENT_SCOPE_MISMATCH` | Clerk accessing clinical data, missing scope, or cross-patient attempt |
| `409` | `DUPLICATE_DECISION_CONFLICT` | Conflicting payload sent for an already-committed `decision_event_id` |
| `413` | `PAYLOAD_TOO_LARGE` | Request or uploaded file exceeds size limit |
| `422` | `VALIDATION_ERROR`, `UNSUPPORTED_MEDIA_TYPE`, `DOCUMENT_CORRUPTED` | Schema failure or unreadable/encrypted document |
| `503` | `MODEL_PROVIDER_UNAVAILABLE` | External optional LLM unavailable (deterministic endpoints remain healthy) |
