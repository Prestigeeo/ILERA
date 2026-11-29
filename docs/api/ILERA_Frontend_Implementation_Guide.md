# ILERA Frontend Implementation Guide (for Taiwo + AI Agent)

**Project:** ILERA, "One patient. One card. Connected care." (10Alytics Hackathon 2026, Health track, SDG 12)
**Owner:** Taiwo (Frontend, interaction design, physical card design)
**Source of truth:** PRD v1.0 (28 Nov 2026) and the Frontend UI-State & Response Guide v1.0
**How to use this file:** Give it to your AI agent. Execute the steps **in order**. Do not start a step until the previous step's **Done when** checks pass. Commit after every step.

---

## 0. Rules the agent must follow at all times

1. **Backend is the source of truth.** The UI hides things for usability, but never relies on hiding for security. Every clinical call goes through AY's backend, which enforces roles server-side.
2. **The frontend never calls the Intelligence Service directly.** Only AY's backend endpoints: `POST /intelligence/match`, `POST /decisions`, `GET /impact`, `GET /patients/{id}/summary`.
3. **A QR scan identifies a patient. It never authorizes record access.** Access only comes from an approved, unexpired `AccessGrant`.
4. **Synthetic data only.** No real patient names, no real phone numbers, anywhere (code, fixtures, screenshots, logs).
5. **Never store clinical data in `localStorage`, `sessionStorage`, URLs, or console logs.** Keep it in memory (React Query cache) and clear it on logout, grant expiry and revoke.
6. **Never auto-select, auto-accept or auto-cancel a test.** Every outcome needs an explicit clinician click.
7. **Unverified results must never look like verified results.** Different badge, different colour, different icon, plus text.
8. **A matching score is not a medical confidence score.** Never label it "confidence", "accuracy" or "% safe". Label it "Match similarity".
9. **Clinically necessary repeats carry zero penalty.** No guilt copy, no red warnings for choosing repeat.
10. **No invented numbers.** If the API says a metric is `Unavailable`, show "Not estimated (no verified local coefficient)", never `0`.
11. **No treatment advice and no diagnosis text in the UI.**
12. Plain language, sentence case, active voice. Buttons say exactly what they do. Errors explain what happened and what to do next.
13. If a contract detail is missing or marked **ASSUMED**, build against a typed mock, write it in `docs/OPEN_QUESTIONS.md`, and keep going. Do not block.

---

## 1. Project bootstrap

**Stack (proposed, matches PRD §04):** Next.js 14+ (App Router) + TypeScript (strict) + Tailwind CSS.

Libraries:

| Purpose | Library |
| :--- | :--- |
| Server state / caching | `@tanstack/react-query` |
| Forms + validation | `react-hook-form`, `zod`, `@hookform/resolvers` |
| QR generation (card) | `qrcode.react` |
| QR scanning (camera) | `@yudiel/react-qr-scanner` (or `html5-qrcode`) |
| Charts | `recharts` |
| API mocking | `msw` |
| Unit/component tests | `vitest`, `@testing-library/react`, `@testing-library/user-event`, `jest-axe` |
| E2E | `@playwright/test` |
| Icons | `lucide-react` |

Tasks:
1. `npx create-next-app@latest ilera-web --ts --tailwind --app --eslint --src-dir`.
2. Install the libraries above.
3. Turn on `"strict": true`, `"noUncheckedIndexedAccess": true` in `tsconfig.json`.
4. Create this structure:

```
src/
  app/
    (auth)/login/page.tsx
    (staff)/layout.tsx              # app shell + role guard
    (staff)/dashboard/page.tsx      # impact
    (staff)/patients/new/page.tsx   # enrollment
    (staff)/check-in/page.tsx       # scan / manual ID
    (staff)/patients/[id]/page.tsx  # patient hub (tabs)
    (staff)/audit/page.tsx
    patient/approve/[requestId]/page.tsx   # patient approval screen
    card/[patientId]/print/page.tsx        # printable card
  components/
    ui/            # Button, Input, Badge, Banner, Dialog, Toast, Skeleton, Tabs
    card/          # HealthCard, CardPrintSheet
    scan/          # QrScanner, ManualIdForm
    access/        # GrantTimer, AccessRequestPanel, ApprovalForm
    results/       # ResultTable, ResultEntryForm, ProvenanceBadge
    matching/      # MatchPanel, CandidateCard, StatusBanner
    decision/      # DecisionForm
    impact/        # MetricCard, EvidenceBadge, ImpactDashboard
  lib/
    api/           # client.ts, endpoints.ts, errors.ts, schemas.ts
    auth/          # session.ts, roles.ts, guard.tsx
    format/        # date.ts, ids.ts
    mocks/         # handlers.ts, fixtures/
  types/           # domain.ts
docs/
  OPEN_QUESTIONS.md
  DEMO_SCRIPT.md
e2e/
```

5. `.env.local.example`: `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_USE_MOCKS=true`. Never commit real `.env`.
6. Add scripts: `dev`, `build`, `lint`, `typecheck`, `test`, `e2e`.
7. Add a CI-style check script: `npm run lint && npm run typecheck && npm run test`.

**Done when:** `npm run dev` shows a blank app, `npm run typecheck` and `npm run lint` pass, folder structure exists.

---

## 2. Design system and tokens

Goal: a calm, trustworthy clinical tool with one memorable element: **the physical health card**. Everything else stays quiet and disciplined. Avoid generic SaaS defaults (identical rounded cards everywhere, gradient washes, all-caps eyebrow labels above every heading).

**Colour tokens** (define as CSS variables and in `tailwind.config`):

| Token | Hex | Use |
| :--- | :--- | :--- |
| `--ink` | `#0E2F2A` | Primary text, card face |
| `--chalk` | `#F4F7F5` | App background |
| `--surface` | `#FFFFFF` | Panels |
| `--line` | `#D5DFDA` | Borders, dividers |
| `--primary` | `#1F4FD8` | Primary actions, focus ring |
| `--verified` | `#1E7B4F` | Facility-verified results |
| `--review` | `#A66300` | Review required / amber banners |
| `--unverified` | `#6B3FA0` | Unverified source (must differ from verified and review) |
| `--danger` | `#B3261E` | Revoked, denied, errors |
| `--muted` | `#5B6B66` | Secondary text |

All text/background pairs must meet WCAG AA (4.5:1). Check with an automated contrast test.

**Typography:** `Bricolage Grotesque` (headings, card name) + `Figtree` (body, forms), loaded via `next/font`. Mono (`JetBrains Mono`) **only** for the health ID and result IDs so they are easy to read aloud and compare. Body line length under 75 characters. Base size 16px; clinical tables 15px minimum.

**Shape and spacing:** 4px spacing scale. Two radii only: 6px (inputs, buttons), 12px (panels). Differentiate hierarchy with spacing and weight, not shadow on everything.

**Motion:** none on page load. Use motion only to respond to actions (dialog open, toast, grant approved). Respect `prefers-reduced-motion`.

**Build these base components** in `components/ui/` with keyboard support, visible focus ring, and ARIA labels:

- `Button` (variants: primary, secondary, danger, ghost; `loading` state disables and shows spinner with `aria-busy`)
- `Input`, `Select`, `Textarea`, `Checkbox` (with label + error text wired by `aria-describedby`)
- `Badge` (tone: verified, review, unverified, danger, neutral. **Always icon + text, never colour alone**)
- `Banner` (tone: info, review, danger, unavailable; `role="status"` or `role="alert"` as appropriate)
- `Dialog`, `Toast`, `Skeleton`, `Tabs`, `EmptyState`

**Done when:** a `/dev/kitchen-sink` page (dev only) shows every component and variant, and axe reports zero violations on it.

---

## 3. Domain types, API client and mock layer

### 3.1 Types (`types/domain.ts`)

Mirror the PRD §04 data model.

```ts
export type Role = 'REGISTRATION_CLERK' | 'CLINICIAN' | 'LAB_PERSONNEL' | 'FACILITY_ADMIN';

export type CardStatus = 'ACTIVE' | 'REVOKED' | 'REISSUED';

export interface Patient {
  patient_id: string;          // unique health ID, shown in mono
  name: string;
  dob: string;                 // ISO date
  card_ref: string;            // opaque, NOT a token
  card_status: CardStatus;
  issued_at: string;
}

export interface Facility { facility_id: string; name: string; verification_status: 'VERIFIED' | 'UNVERIFIED'; }
export interface Staff { staff_id: string; name: string; role: Role; facility_id: string; }

export type GrantStatus = 'PENDING' | 'APPROVED' | 'DENIED' | 'EXPIRED' | 'REVOKED';
export type GrantScope = 'DEMOGRAPHICS' | 'DIAGNOSTIC_RESULTS';  // ASSUMED, confirm with AY

export interface AccessGrant {
  grant_id: string; patient_id: string; facility_id: string; actor_id: string;
  scope: GrantScope[]; purpose: string; expires_at: string | null; status: GrantStatus;
}

export interface DiagnosticResult {
  result_id: string; patient_id: string; test_code: string; display_name: string;
  date: string; value?: string; unit?: string; report?: string;
  source: string;                                   // facility name
  verification_status: 'VERIFIED' | 'UNVERIFIED';
}

export type MatchStatus =
  | 'POTENTIAL_HISTORICAL_MATCH' | 'REVIEW_REQUIRED' | 'UNVERIFIED_RECORD_AVAILABLE'
  | 'INSUFFICIENT_CONTEXT' | 'NO_MATCH_IN_AUTHORIZED_RECORDS' | 'SERVICE_UNAVAILABLE';

export interface MatchCandidate {                   // ASSUMED shape, confirm with Prestige/AY
  result_id: string; normalized_concept: string;
  match_type: 'EXACT_CONCEPT' | 'ALIAS' | 'SEMANTIC';
  similarity_score?: number;                        // label "Match similarity", never "confidence"
  reasons: string[]; limitations: string[];
  date: string; source: string; verification_status: 'VERIFIED' | 'UNVERIFIED';
  value?: string; unit?: string; review_required: true;
}

export interface MatchResponse { status: MatchStatus; candidates: MatchCandidate[]; message?: string; }

export type DecisionOutcome =
  | 'REUSED_PRIOR_RESULT' | 'REPEAT_CLINICALLY_NECESSARY' | 'DEFERRED' | 'REJECTED_PRIOR_RESULT';

export interface DecisionInput {
  order_id: string; result_id?: string; outcome: DecisionOutcome; reason?: string;
  otherwise_planned?: boolean; repeat_order_performed?: boolean;
}

export type EvidenceClass = 'Observed' | 'Estimated' | 'Simulated' | 'Unavailable';
export interface ImpactMetric { key: string; label: string; value: number | null; unit: string; classification: EvidenceClass; source?: string; }
export interface ImpactResponse { metrics: ImpactMetric[]; confirmed_avoided_tests: number; clinically_necessary_repeats: number; override_count: number; }
```

### 3.2 Zod schemas
In `lib/api/schemas.ts`, write a Zod schema for **every** response above and **parse every response**. If parsing fails, show a safe error ("Unexpected response from server") and log only the endpoint name, never the payload.

### 3.3 API client (`lib/api/client.ts`)
- Base URL from env. `credentials: 'include'` if AY uses cookie sessions, otherwise attach the bearer token from in-memory session (**never** localStorage).
- Add `Idempotency-Key` header (UUID) on `POST /decisions`. Generate once per form instance and reuse on retry so double-clicks never double-count.
- Central error mapper in `lib/api/errors.ts`:

| Status | UI behaviour |
| :--- | :--- |
| 401 | Clear session, redirect to `/login` with "Your session ended. Sign in again." |
| 403 | Show "You do not have access to this. Ask the patient to approve access, or contact your facility admin." Do not reveal whether data exists. |
| 404 | "We could not find that record." |
| 409 | Conflict (duplicate enrollment, already-decided order). Show specific guidance and the manual review path. |
| 422 | Map field errors onto the form fields. |
| 5xx / network | Switch to the `SERVICE_UNAVAILABLE` / "unavailable" state (see Step 12 and Step 16). |

### 3.4 Endpoint wrappers (`lib/api/endpoints.ts`)
One typed function per endpoint. Items from the PRD are certain; the rest are **ASSUMED** and must go in `docs/OPEN_QUESTIONS.md`.

| Function | Endpoint | Status |
| :--- | :--- | :--- |
| `enrollPatient` | `POST /patients` | PRD |
| `issueCard` | `POST /cards` | PRD |
| `createAccessRequest` | `POST /access-requests` | PRD |
| `approveAccessRequest` | `POST /access-requests/{id}/approve` | PRD (the PRD text shows `accessrequests`; confirm the exact path with AY) |
| `getPatientSummary` | `GET /patients/{id}/summary` | PRD |
| `createEncounter` | `POST /encounters` | PRD |
| `submitResult` | `POST /results` | PRD |
| `createOrder` | `POST /orders` | PRD |
| `matchDiagnostics` | `POST /intelligence/match` | PRD (the guide table says `/diagnostics/match`. **Use `/intelligence/match` and confirm with AY**) |
| `submitDecision` | `POST /decisions` | PRD |
| `getImpact` | `GET /impact` | PRD |
| `login`, `logout`, `me` | `/auth/*` | ASSUMED |
| `lookupByCardRef`, `lookupByHealthId` | `GET /patients/resolve?card_ref=` / `?health_id=` | ASSUMED |
| `denyAccessRequest`, `revokeGrant` | `POST /access-requests/{id}/deny`, `/grants/{id}/revoke` | ASSUMED |
| `revokeCard`, `reissueCard` | `POST /cards/{id}/revoke`, `/reissue` | ASSUMED |
| `getAuditTrail` | `GET /audit` | ASSUMED |

### 3.5 Mock layer (MSW)
- Write handlers for every function above, returning fixtures that cover **every** `MatchStatus`, every error code, a revoked card, an expired grant, a duplicate-enrollment 409, and an `Unavailable` metric.
- Mock authorization logic realistically: clerks get 403 on result endpoints; no approved grant gives 403; expired grant gives 403.
- `NEXT_PUBLIC_USE_MOCKS=true` starts MSW. Switching to `false` must be the **only** change needed to hit AY's real backend.

**Done when:** the whole app can be exercised on mocks, `typecheck` passes, and a unit test confirms each Zod schema accepts its fixture and rejects a malformed one.

---

## 4. Authentication, roles and app shell (FR-03)

1. **Login page** (`/login`): email/username + password, inline error "Check your email or password." No hint which was wrong. Autofocus first field, show/hide password toggle.
2. Session in memory via a React context + `me` call on load. No tokens in `localStorage`.
3. `lib/auth/roles.ts`: a **role matrix** used only for UI affordances:

| Capability | Clerk | Clinician | Lab | Admin |
| :--- | :--- | :--- | :--- | :--- |
| Enroll patient, issue/revoke card | Yes | No | No | Yes |
| Scan / check-in, create encounter | Yes | Yes | No | No |
| Request access | Yes | Yes | Yes | No |
| View clinical history, order tests, match, decide | **No** | Yes | No | No |
| Submit results | No | No | Yes | No |
| Impact dashboard / audit | No | Yes (read) | No | Yes |

   Mirror this with AY and put the agreed version in the file. Backend is still the enforcer.
4. `RoleGuard` component: if the role is not permitted, render a clear "Not available for your role" panel, never a blank page and never partial clinical data.
5. **App shell:** left nav (or bottom nav on mobile) showing only permitted items; header shows staff name, role, **facility name**, and a logout button. Show a persistent but unobtrusive "Demo environment, synthetic data only" notice.
6. **Demo facility switcher:** dev/demo-only control that logs in as Hospital A lab/clerk or Hospital B clerk/clinician quickly (pre-seeded demo accounts). Hide when `NODE_ENV=production` unless `NEXT_PUBLIC_DEMO_MODE=true`.
7. Auto-logout after 15 minutes idle with a warning dialog at 14. On logout: clear React Query cache and all in-memory state.

**Done when:** each role sees only its nav items, direct URL access to a forbidden route shows the "Not available" panel, logout clears all cached data (test by inspecting the React Query cache).

---

## 5. Patient enrollment (FR-01)

Route: `/patients/new` (clerk/admin, Hospital A in the demo).

1. Form fields (synthetic): full name, date of birth, sex, phone (synthetic), address/area, optional next of kin. Photo is **optional and subject to team review**; leave a disabled placeholder with a code comment, do not build it by default.
2. Zod validation with inline messages. DOB cannot be in the future.
3. On submit, call `enrollPatient`.
   - **201:** show success panel with the new **Health ID** (mono, large, copy button) and primary action "Issue card".
   - **409 potential duplicate:** show review panel: "This patient may already be enrolled." List the possible matches (name, DOB, masked ID). Actions: "Open existing patient" or "Enroll as new patient after review" (explicit confirm + reason field). Never silently create or silently block.
4. "Issue card" calls `issueCard`, receives `card_ref` + QR payload, then routes to the card preview (Step 6).
5. Disable the submit button while loading; prevent double submit.

**Done when:** happy path, duplicate path (409) and validation errors all work on mocks and are covered by component tests.

---

## 6. Physical card design and print (FR-02, card requirements)

This is the hero of the product. Spend design effort here.

**Hard requirements (from PRD):**
- Size **85.6 × 54 mm** (ISO ID-1), printed patient name, unique Health ID, issuer name, scannable **opaque QR reference**.
- **No clinical data, credentials or reusable access token in the QR.** QR encodes only the opaque `card_ref` (or an ILERA URL containing only it).
- Optional photo: omit unless the team approves.

Tasks:
1. `components/card/HealthCard.tsx`: renders the card at true mm dimensions using CSS (`width: 85.6mm; height: 54mm`), with front and back variants.
   - **Front:** ILERA wordmark, tagline "One patient. One card. Connected care.", patient name, Health ID (mono), issuer facility, issue date.
   - **Back:** QR (error correction level **M or higher**, minimum ~22 mm square with quiet zone), "Scan identifies the patient. Records need patient approval.", and a manual-entry fallback line with the Health ID, plus "If found, return to [issuer]" (generic, no personal address).
2. Visual direction: deep `--ink` card face, a single bold typographic treatment for the wordmark, generous margins, high-contrast QR on a white block. Make it look like something you would be proud to hold. Test that it still reads in greyscale.
3. `card/[patientId]/print/page.tsx` with `@media print`:
   - `@page { size: A4; margin: 10mm }`, card sheet places front and back at exact mm size, with crop marks.
   - Hide nav, buttons and shell when printing. `print-color-adjust: exact`.
   - "Print card" and "Download as PDF" (browser print dialog is sufficient) buttons.
4. **Physical test (mandatory):** print on paper at 100% scale, measure with a ruler (must be 85.6 × 54 mm), and scan with a phone **and** with the app scanner from about 20–30 cm. Record the result in `docs/CARD_TEST.md`.
5. Preview the card in the enrollment success screen and the patient hub.

**Done when:** printed card measures correctly, scans reliably in both the app and a phone camera, and QR payload inspection shows only the opaque reference.

---

## 7. Scan / check-in (FR-02, FR-05 entry)

Route: `/check-in` (clerk, clinician).

1. `QrScanner` component using the camera.
   - Request camera permission only on click ("Start scanning"). Handle denied/unavailable camera with a clear message and automatically offer manual entry.
   - Stop the camera stream on unmount and after a successful scan.
   - Debounce repeat reads of the same code (about 2 s).
2. `ManualIdForm`: Health ID input (mono), format validation, "Look up patient". This is the official fallback.
3. After a scan/lookup, call `lookupByCardRef` / `lookupByHealthId`, then branch:
   - **ACTIVE:** show **minimum identity only** (name, age band, Health ID, photo if approved). Primary action "Request access".
   - **REVOKED:** red banner "This card has been revoked and cannot be used. Ask the patient for a replacement card or use manual ID check." No further actions except "Verify identity manually".
   - **Not found (404):** "Card not recognised. Try manual ID entry."
4. Explicitly show text on the result panel: "Identity found. Record access still needs the patient's approval."
5. A scan must **not** prefetch the clinical summary. Only demographics allowed by the minimal lookup response.

**Done when:** scan, manual entry, revoked card and unknown card all behave as above on mocks, and no clinical call fires before an approved grant (assert in a test).

---

## 8. Access request and patient approval (FR-04)

### 8.1 Staff side: request access
Component `AccessRequestPanel` on the patient hub:
1. Form: **purpose** (select: "Diagnostic review", "Registration only", "Result entry"), **scope** (demographics / diagnostic results), prefilled from staff role and facility (read-only).
2. Submit calls `createAccessRequest`, then show state `PENDING` with "Waiting for patient approval" and polling (every 3 s, back off to 10 s, stop after 5 min with "Request timed out. Send a new request.").
3. State handling:
   - `APPROVED`: show success, start the **GrantTimer**.
   - `DENIED`: "The patient did not approve access." Clinical tabs remain locked. Show "Send new request" only after a 10 s cooldown.
   - `EXPIRED` / `REVOKED`: immediately lock clinical data, purge from cache, show "Access ended. Request access again."

### 8.2 `GrantTimer`
- Shows facility, scope, purpose and a countdown to `expires_at` (proposed 10 min). Use server time offset to avoid client clock drift.
- At 60 s remaining, show an amber note. At 0, force lock and purge cached clinical queries. Do not rely only on the timer: also treat any 403 as "access ended".
- "End access now" button (calls `revokeGrant` if available).

### 8.3 Patient side: approve/deny
Route `/patient/approve/[requestId]` (open on the patient's phone for the demo; **mechanism is an open team decision: patient portal or simulated OTP**). Build an abstraction `ApprovalMethod` with two implementations and switch by env var `NEXT_PUBLIC_APPROVAL_METHOD=otp|portal`:
- **Simulated OTP:** staff screen shows "Ask the patient for the 6-digit code". Patient screen displays the code. Staff enters it. Label it clearly as simulated in the UI.
- **Portal:** patient signs in (synthetic) and sees the request.
Approval screen shows in plain language: **who** (facility + staff role), **what** (scope), **why** (purpose), **for how long** (expiry). Buttons: "Approve for 10 minutes" and "Deny". Large touch targets, works at 360 px width.

**Done when:** deny, approve, expiry and revoke each lock/unlock the UI correctly, and an E2E test proves clinical history is unreachable before approval and after expiry.

---

## 9. Encounter creation at Hospital B (FR-05)

Role: registration clerk.

1. After an approved **demographics** grant, show demographics pre-filled and read-only (name, DOB, sex, phone). The clerk only enters encounter-specific fields: visit type, department, presenting complaint (short free text).
2. Button "Create encounter" calls `createEncounter`; on success show new **Encounter ID** and "No full registration needed".
3. Start a visible timer on check-in for the **Registration time** metric: record start (scan) and end (encounter created) timestamps in the UI and send them if AY supports it (**ASSUMED**, add to OPEN_QUESTIONS). Also build a simple "Manual re-entry" timing mode for the baseline measurement, using the same fields, so both timings are comparable (PRD §06).
4. Clerks must **never** see clinical results here. The Results tab is absent for their role.

**Done when:** a clerk can go from scan to encounter in under a minute on mocks without retyping demographics, and clinical tabs are not rendered for the clerk role.

---

## 10. Lab result entry (FR-06)

Role: lab personnel (Hospital A in the demo).

1. Patient context must come from an approved grant with a result-entry purpose. Reuse the access flow.
2. `ResultEntryForm`: test (searchable select from the agreed test catalog, shows display name + code), collection date (not future), value, unit (select), report/notes (optional), **source** (auto-filled with the facility, read-only), and an **attestation checkbox**: "I attest this result comes from [facility] laboratory records."
3. Submit calls `submitResult`. On success: toast "Result saved" and show it in the results table with its provenance (source, timestamp, verified status).
4. Provenance is **immutable in the UI**: no edit of source/timestamp after save.
5. Never log result values to the console or error reports.

**Done when:** a lab user can add a result with source + date; invalid dates and missing attestation are blocked; the entered result later shows in Hospital B's clinician view.

---

## 11. Clinician history review (FR-07)

Route: `/patients/[id]` tab "History" (clinician only, requires approved grant).

1. Call `getPatientSummary` only when a valid grant exists. Show skeletons while loading.
2. `ResultTable` columns: test name, result + unit, collection date, source facility, verification badge. Sort by date (newest first), filter by test name. Row expansion shows full provenance.
3. Every result shows `ProvenanceBadge`:
   - Verified: green, check icon, "Verified by [facility]".
   - Unverified: purple, alert icon, "Unverified source. Confirm before clinical use."
4. Empty history: "No results in the records you have access to."
5. Keep a `GrantTimer` visible at the top. On expiry, replace the table with the locked state and purge the cache.
6. Add a "Download/print history" button **only if** the team agrees; default is to omit it (less data leakage).

**Done when:** clinician sees permitted results with provenance, clerk cannot reach this tab, and expiry locks it.

---

## 12. Test ordering and diagnostic matching UI (FR-08)

Component `MatchPanel` inside the clinician workflow.

1. **Order form:** requested test (catalog select), optional **indication** (free text; show hint "Adding an indication improves matching"), then "Request test". Call `createOrder` to get an `order_id`.
2. Immediately call `matchDiagnostics` (`POST /intelligence/match`) with the `order_id`. Show a skeleton "Checking authorized history…" and a 2 s soft timeout notice ("This is taking longer than expected") without blocking ordering.
3. Render by `status`. **Implement every state; each needs a component test.**

| `status` | Required UI |
| :--- | :--- |
| `POTENTIAL_HISTORICAL_MATCH` | Candidate cards with **source facility, collection/issue date, result + unit, reasons, limitations**, plus buttons `Accept prior result`, `Order repeat: clinically necessary`, `Defer`. **Never** preselect, never auto-cancel. |
| `REVIEW_REQUIRED` | Amber banner at the top. `limitations` shown **prominently** above the fold with the candidate, not in a tooltip. |
| `UNVERIFIED_RECORD_AVAILABLE` | Purple **"Unverified Source: Confirm Before Clinical Use"** badge on the candidate. Visually distinct from verified. |
| `INSUFFICIENT_CONTEXT` | Abstention notice: "We need more detail to check history safely. Clarify the test or specimen." Ordering stays available with no friction. |
| `NO_MATCH_IN_AUTHORIZED_RECORDS` | Clean empty state: "No matching prior results found in authorized records. Proceed with clinical order." |
| `SERVICE_UNAVAILABLE` | Banner: "Intelligence matching unavailable. Proceed with manual clinical workflow." Ordering still works. Do not claim offline verification. |

4. `CandidateCard` content: normalized concept, match type in plain words ("Same test, different name"), result value/unit, date, **source**, verification badge, **reasons** list, **limitations** list, and **"Match similarity"** (only if a score is provided) with a tooltip: "How closely the test names match. This is not a measure of clinical suitability."
5. Show a fixed line: "Review the prior result. Repeat testing may be appropriate for new symptoms, monitoring or insufficient evidence." (This is a guardrail, not advice.)
6. Unrelated tests must never appear. If `candidates` is empty with a non-empty status, treat as `NO_MATCH` visually and log a dev warning.
7. Do not show recency alone as a reason to reuse. If the candidate is old, show "Older result" as a limitation chip.

**Done when:** all six states render correctly from mocks, buttons never auto-fire, unverified results look unmistakably different, and ordering works in every state including `SERVICE_UNAVAILABLE`.

---

## 13. Clinician decision form (FR-09)

Component `DecisionForm`, opened from a candidate action or the order.

1. Outcomes (radio group, none preselected): `REUSED_PRIOR_RESULT`, `REPEAT_CLINICALLY_NECESSARY`, `DEFERRED`, `REJECTED_PRIOR_RESULT`.
2. **If `REUSED_PRIOR_RESULT`:**
   - Required checkbox: **"Confirm this repeat test would otherwise have been ordered"** (`otherwise_planned`). Only when ticked can the result count as avoided.
   - Required: **"New order not performed"** (`repeat_order_performed: false`).
   - Attach the selected `result_id`.
3. **If `REPEAT_CLINICALLY_NECESSARY`:** quick reasons (single tap): "New or worsening symptoms", "Clinical monitoring / trend check", "Prior result insufficient or unverified", "Other" (free text required). Show reassurance: "Clinically required repeats carry no penalty."
4. **If `DEFERRED` or `REJECTED_PRIOR_RESULT`:** short required reason.
5. Send the `Idempotency-Key` (Step 3.3). Disable the button after click; on network retry, reuse the key. A 409 "already decided" shows the existing decision rather than an error.
6. After success: toast "Decision saved", lock the form (read-only summary), and invalidate the `impact` query so the dashboard updates **once**.
7. No dark patterns: "Accept prior result" and "Order repeat" have equal visual weight. No savings figures are shown in the decision form.

**Done when:** each outcome saves, required fields are enforced, double-click produces one decision, and the impact query updates exactly once per decision.

---

## 14. Impact dashboard and audit trail (FR-10, PRD §06)

### 14.1 Impact dashboard (`/dashboard`)
1. Call `getImpact`. Render `MetricCard`s for: registration time (median, manual vs card-assisted), avoided repeat tests, patient savings, consumables avoided, waste/electricity, capacity proxy.
2. Every card shows an **EvidenceBadge**: `Observed`, `Estimated`, `Simulated`, `Unavailable`, each with icon + text.
3. If `classification === 'Unavailable'` (or `value === null`): show **"Not estimated (no verified local coefficient)"**. **Never `0`.**
4. If savings use proxy prices, show label "Estimated" plus a "How this is calculated" drawer listing the source and assumptions returned by the API.
5. Always show **Confirmed avoided tests** side-by-side with **Clinically necessary repeats** and **Clinician override count**, so safety is visible.
6. Footer statement (always visible): "Figures come from simulated or controlled workflow measurements. They are not real-world hospital savings."
7. Charts (Recharts): a simple bar for registration time (manual vs card-assisted) and a stacked bar of decision outcomes. Each chart needs a text/table alternative.
8. Refresh after decisions (query invalidation) plus a manual "Refresh" button. Show "Last updated" time.

### 14.2 Audit trail (`/audit`, admin/clinician read)
- Table: timestamp, actor, facility, action, target (patient ID masked). **No result contents.** Filters by date, actor, action. Empty state and loading skeleton included.
- Verify that scan, request, approve, deny, view, decision and revoke all appear in the demo run.

**Done when:** dashboard numbers change correctly after the demo decisions, `Unavailable` renders as specified, and repeat-required decisions add no savings.

---

## 15. Card revoke and reissue (FR-02)

1. On the patient hub (clerk/admin): "Report card lost" opens a confirm dialog explaining that the old card stops working immediately and history is preserved.
2. Calls `revokeCard`, then the UI shows the card as revoked (red badge). Next scan of that card shows the revoked state (Step 7).
3. "Issue replacement card" calls `reissueCard`, shows the **same Health ID**, a new `card_ref` and new QR, and links to print.
4. Show "Card history" (issued/revoked/reissued dates) on the patient hub.

**Done when:** revoked card scan is rejected, reissue keeps the Health ID, and old QR no longer resolves to an active card.

---

## 16. Cross-cutting quality: errors, offline, privacy, accessibility, responsiveness

**Errors and unavailability**
- Global React error boundary with a calm message and "Reload". Never display stack traces or raw payloads.
- Network detection (`navigator.onLine` plus failed requests): show a top banner "Connection lost. You can continue with the manual clinical workflow. ILERA cannot verify records offline." Never claim offline verification.
- Retry with exponential backoff for GET requests only. Never auto-retry POSTs except decisions with the same idempotency key.

**Privacy**
- No PII in URLs (use opaque IDs only), analytics or console logs. Remove `console.log` of API data in CI (ESLint `no-console` rule).
- Mask Health ID/patient names in the audit table by default.
- `Cache-Control: no-store` on authenticated pages (Next.js headers config). Clear caches on logout, expiry and revoke.
- Disable browser autofill for patient fields (`autocomplete="off"`).
- Security headers in `next.config.js` (CSP, `X-Frame-Options`, `Referrer-Policy: no-referrer`).

**Accessibility (target WCAG 2.1 AA)**
- Full keyboard path for every flow; visible focus; logical heading order.
- Status changes announced with `aria-live` (grant approved/expired, match result, decision saved).
- Colour is never the only signal (icon + text on all badges).
- Minimum 44 px touch targets; forms usable with screen magnification.
- Respect `prefers-reduced-motion`. Run `jest-axe` on every page component.

**Responsive**
- Design mobile-first (360 px) for patient approval and scan screens, tablet for clinician review, desktop for dashboard. Test at 360, 768, 1280 px.

**Performance**
- Lazy-load the scanner and chart libraries. Target LCP under 2.5 s on a mid-range phone for the check-in page.

**Done when:** axe has zero serious violations across pages, offline banner appears when the network is cut, and no PII appears in URLs or the console in a manual run-through.

---

## 17. Testing

1. **Unit/component (Vitest):**
   - Zod schemas, error mapper, role matrix, countdown logic.
   - Every `MatchStatus` render, every decision outcome and validation rule, dashboard `Unavailable` rendering, evidence badges, revoked-card rendering.
2. **Access-isolation tests (scripted, PRD "zero unauthorized disclosures"):**
   - Clerk cannot see clinical tabs or hit clinical routes.
   - No grant, denied grant and expired grant give zero clinical data rendered.
   - Cache is empty after logout/expiry/revoke.
   - A scan alone triggers no clinical request.
3. **E2E (Playwright)** against mocks first, then the real backend: implement the full demo journey (Step 19) plus the negative paths (deny, expiry, revoked card, repeat-required, service unavailable, duplicate enrollment).
4. **Accessibility E2E:** axe scan at each major screen inside Playwright.
5. **Latency note:** record observed time for the match response in the local demo environment in `docs/NOTES.md` (PRD target: under 2 s; report the environment).

**Done when:** `npm run test` and `npm run e2e` are green, and the access-isolation suite passes.

---

## 18. Integration with AY (backend) and Prestige (intelligence)

1. In the first sync (PRD hours 0–2) agree and freeze: JSON schemas, error responses (401/403/404/409/422), role matrix, seed records, and the **ASSUMED** items listed in `docs/OPEN_QUESTIONS.md`. Send AY the file.
2. Share your Zod schemas and MSW fixtures with AY and Prestige as the contract tests.
3. When AY's endpoints are live: set `NEXT_PUBLIC_USE_MOCKS=false`, run the E2E suite, and fix contract mismatches by updating schemas and fixtures **together**.
4. Confirm seeded demo data (two facilities, synthetic patients, an alias case like "Full Blood Count" vs "CBC/FBC", an unrelated test, an unverified result, and a clinically necessary repeat case).
5. Add a `Reset demo data` action (admin, demo mode only) calling AY's seed-reset endpoint (**ASSUMED**) so you can rerun the demo cleanly.

**Done when:** the full journey runs end to end against the real backend with mocks off.

---

## 19. Demo flow and script (`docs/DEMO_SCRIPT.md`)

Rehearse and keep this exact order (PRD §07):

1. **Hospital A (clerk):** enroll a synthetic patient, issue and print the card.
2. **Hospital A (lab):** add a result with source and timestamp (alias test, e.g. FBC).
3. **Hospital B (clerk):** scan the physical card. Show identity only.
4. Request access, **patient denies**: show clinical data stays locked.
5. Request again, **patient approves** (scoped, 10 min). Create encounter without re-entering demographics.
6. **Hospital B (clinician):** request a test; show the matching candidate with source, date, reasons and limitations.
7. **Accept prior result** with "would otherwise have been ordered" confirmed. Dashboard updates once.
8. Second case: **clinically necessary repeat**. Dashboard shows no savings added.
9. Show audit trail and the `Unavailable` metric rendering.
10. Optional: revoke the card, show the scan rejected, reissue with the same ID.

Prepare a fallback: a recorded run and a seed-reset path. Demo video cap is 10 MB (per supplied brief), so plan a short, compressed recording.

---

## 20. Deployment and handover

1. Deploy to Vercel (or the agreed target). Set env vars (no secrets in the repo). HTTPS only.
2. Put camera scanning behind HTTPS (required by browsers).
3. Write the frontend section of the README: setup, env vars, mock vs real mode, test commands, demo accounts (synthetic), known limitations (FHIR-inspired not certified, no NFC, simulated approval if OTP, synthetic data only).
4. Screenshots and a short walkthrough for slides: card, scan, approval, match states, decision, dashboard.
5. Freeze the build before the final hours and tag a release.

---

## Final Definition of Done (frontend)

Tick every box before telling the team the frontend is ready:

- [ ] All Steps 1 to 20 completed and committed
- [ ] Enrollment, duplicate review, card issue, revoke and reissue work
- [ ] Printed card is 85.6 × 54 mm and scans; QR holds only the opaque reference
- [ ] Scan never grants access; revoked card is rejected
- [ ] Deny, approve, expiry and revoke all lock/unlock clinical data correctly
- [ ] Clerk cannot view any clinical data; roles match the agreed matrix
- [ ] All six match states render; unverified is visibly distinct; nothing is auto-selected
- [ ] Decision form enforces `otherwise_planned` and `repeat_order_performed: false` for reuse
- [ ] Clinically necessary repeats add no savings and show no penalty copy
- [ ] Dashboard shows evidence badges; `Unavailable` never shows `0`; safety numbers shown next to savings
- [ ] Audit trail shows actor, facility, action, timestamp and no result contents
- [ ] Offline/service-unavailable states show manual workflow and no false offline claims
- [ ] No clinical data in browser storage, URLs or console; caches cleared on logout/expiry/revoke
- [ ] axe: no serious violations; works at 360 px
- [ ] Unit, access-isolation and E2E tests pass on mocks and on the real backend
- [ ] README, demo script and `OPEN_QUESTIONS.md` updated
- [ ] All three members approved the submission

---

## Appendix A: Items to confirm with the team (put these in `docs/OPEN_QUESTIONS.md`)

1. Match endpoint path: PRD says `POST /intelligence/match`; the UI-state guide table says `POST /diagnostics/match`. This guide uses `/intelligence/match`. Confirm with AY.
2. Exact path for approve: `/access-requests/{id}/approve` vs `/accessrequests/{id}/approve` (typo in the PRD).
3. Patient approval mechanism: patient portal or simulated OTP.
4. Auth mechanism (cookie session vs bearer token) and demo accounts.
5. Exact grant scope values and the grant duration (proposed 10 minutes).
6. Final `MatchCandidate` fields (reasons, limitations, similarity score naming).
7. Patient lookup endpoints, card revoke/reissue endpoints, audit endpoint, seed-reset endpoint.
8. Whether registration timing is stored by the backend or measured in the UI.
9. Test catalog, units, and price/resource-factor sources (drives the impact dashboard).
10. Whether to include the optional card photograph.
11. Final frontend/database deployment target and the actual submission deadline.

## Appendix B: Stretch (P1), only after every P0 step passes

- **FR-11:** synthetic report upload and extraction review screen. Extracted fields show as **Unverified** until a human verifies each field.
- **FR-12:** grounded summary where every claim links to a record and unknown stays "Unknown". Omit entirely if validation is incomplete.
