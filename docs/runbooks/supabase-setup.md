# ILERA Supabase Setup & End-to-End Verification Runbook

This guide walks through connecting **ILERA (`ilera-web`)** to your live **Supabase** project (PostgreSQL + Auth + Storage + Row-Level Security).

---

## 1. Create or Select Your Supabase Project

1. Sign in to [supabase.com](https://supabase.com) and create a new project (or open an existing one).
2. Go to **Project Settings → API** and copy:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **anon / public key**
   - **service_role / secret key** (server-only — never expose in `NEXT_PUBLIC_*` variables!)

---

## 2. Apply the Database Schema & RLS Policies

Open **Supabase Dashboard → SQL Editor → New query**, paste the full contents of:

- `supabase/migrations/20261130000001_initial_ilera_schema.sql`

and click **Run**.

This creates:
- All 12 core tables (`facilities`, `staff_profiles`, `patients`, `card_history`, `access_grants`, `encounters`, `registration_benchmarks`, `diagnostic_results`, `test_orders`, `clinician_decisions`, `audit_events`, `document_extractions`)
- Indexes and unique constraints (including `idempotency_key` & `order_id` uniqueness on `clinician_decisions`)
- Strict **Row-Level Security (RLS)** policies blocking `anon` access and isolating `REGISTRATION_CLERK` from clinical data
- Private Storage bucket `clinical-documents` (10 MB limit)

---

## 3. Configure `ilera-web/.env.local`

Copy `ilera-web/.env.local.example` to `ilera-web/.env.local` and fill in your credentials:

```env
NEXT_PUBLIC_API_BASE_URL=/api
NEXT_PUBLIC_USE_MOCKS=false
NEXT_PUBLIC_APPROVAL_METHOD=otp
NEXT_PUBLIC_DEMO_MODE=true

NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SUPABASE_SERVICE_ROLE_KEY

# Optional: connect to the Python Intelligence Service (port 8001)
ILERA_INTELLIGENCE_BASE_URL=
ILERA_JWT_SECRET=dev-only-synthetic-secret-change-in-staging-32bytes
```

---

## 4. Seed Demo Auth Users & Synthetic Clinical Data

From `ilera-web/`:

```bash
npm run supabase:seed
```

This idempotently provisions all 5 demo staff users in **Supabase Auth (`auth.users`)**, links them to `staff_profiles`, seeds synthetic facilities/patients/cards/results/audit events/benchmarks, and ensures the `clinical-documents` storage bucket exists.

---

## 5. Run & Verify End-to-End

Start the Next.js server:

```bash
cd ilera-web
npm run dev
```

In a second terminal, run the live end-to-end verification suite:

```bash
cd ilera-web
npm run supabase:verify
```

This verifies:
1. Postgres RLS denies unauthenticated `anon` reads on `diagnostic_results`
2. `/api/health` reports `supabase: "connected"`
3. `clerk.b@ilera.demo` signs in via Supabase Auth and is blocked (`403`) from `/api/impact` and `/api/audit`
4. `clinician.b@ilera.demo` resolves `crd_syn_active_001` (minimum identity only) and is blocked (`403`) from clinical summary before patient approval
5. Consent access request + 6-digit OTP approval unlocks `/api/patients/ILR-4829-K2M1/summary`
6. Diagnostic order + `/api/intelligence/match` + idempotent `/api/decisions` (`201` first call, `200` replay with same `Idempotency-Key`)
7. Live `/api/impact` and `/api/audit` reflect the persisted records
8. `admin.b@ilera.demo` resets synthetic demo data via `/api/demo/reset`

---

## 6. Optional: Connecting the Python Intelligence Service

To also route `/api/intelligence/match`, `/api/patients/[id]/summary`, and `/api/documents/extract` through the Python FastAPI microservice:

1. Start the Python service on port `8001` (`make run` from repo root).
2. Set `ILERA_INTELLIGENCE_BASE_URL=http://localhost:8001` and matching `ILERA_JWT_SECRET` in `ilera-web/.env.local`.
3. Restart `npm run dev`. If the Python service is ever stopped or unreachable, the Next.js API automatically falls back to deterministic matching and summaries.
