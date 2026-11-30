# ILERA Web Frontend (`ilera-web`)

**One patient. One card. Connected care.**  
Frontend clinical workflow application for the 10Alytics Global Hackathon 2026 (Health Track · SDG 12).

Built with **Next.js 15 (App Router)**, **TypeScript (`strict` + `noUncheckedIndexedAccess`)**, **Tailwind CSS v4**, **TanStack React Query**, **React Hook Form + Zod**, **Recharts**, **qrcode.react**, **html5-qrcode**, and **MSW**.

> **Clinical & Data Boundary:** Synthetic demonstration build only. The frontend communicates exclusively with AY's core backend (`NEXT_PUBLIC_API_BASE_URL`), never directly with the Intelligence Service. Zero clinical records or auth tokens are persisted to `localStorage`, `sessionStorage`, URLs, or console logs.

---

## Quickstart

```bash
cd ilera-web
cp .env.local.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000`.

### Environment Variables (`.env.local.example`)

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:8000` | Base URL of AY's core FastAPI backend |
| `NEXT_PUBLIC_USE_MOCKS` | `true` | `true` enables MSW mocks; switch to `false` to talk directly to AY's live backend |
| `NEXT_PUBLIC_APPROVAL_METHOD` | `otp` | Patient approval UX mode (`otp` simulated 6-digit code or `portal`) |
| `NEXT_PUBLIC_DEMO_MODE` | `true` | Shows demo facility switcher & admin seed-reset action |

### Mock Mode vs. Live Supabase Backend

Switching from standalone MSW mocks to the live **Supabase-backed Next.js API** requires:

1. Running [`../supabase/migrations/20261130000001_initial_ilera_schema.sql`](../supabase/migrations/20261130000001_initial_ilera_schema.sql) in your Supabase SQL Editor.
2. Setting your Supabase credentials in `.env.local`:

```env
NEXT_PUBLIC_USE_MOCKS=false
NEXT_PUBLIC_API_BASE_URL=/api
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

3. Provisioning demo auth users & synthetic seed records and verifying end-to-end:

```bash
npm run supabase:seed
npm run dev
# In a second terminal:
npm run supabase:verify
```

Full setup details are documented in [`../docs/runbooks/supabase-setup.md`](../docs/runbooks/supabase-setup.md). Assumed endpoint details are tracked in [docs/OPEN_QUESTIONS.md](./docs/OPEN_QUESTIONS.md).

---

## Pre-Seeded Synthetic Demo Accounts

| Facility & Role | Email | Password |
| :--- | :--- | :--- |
| Hospital A · Registration Clerk | `clerk.a@ilera.demo` | `DemoPass2026!` |
| Hospital A · Lab Personnel | `lab.a@ilera.demo` | `DemoPass2026!` |
| Hospital B · Registration Clerk | `clerk.b@ilera.demo` | `DemoPass2026!` |
| Hospital B · Clinician | `clinician.b@ilera.demo` | `DemoPass2026!` |
| Hospital B · Facility Admin | `admin.b@ilera.demo` | `DemoPass2026!` |

---

## Commands

```bash
npm run dev        # Start local dev server (port 3000)
npm run build      # Production Next.js build
npm run lint       # ESLint (includes no-console rule)
npm run typecheck  # Strict TypeScript check
npm run test       # Vitest unit, component, axe a11y, and access-isolation tests
npm run check      # Full CI check: lint + typecheck + test
npm run e2e        # Playwright end-to-end demo & accessibility suite
```

---

## Deployment (Vercel / HTTPS)

1. Deploy `ilera-web/` to Vercel (or your HTTPS target) — **HTTPS is mandatory** for browser camera QR scanning (`navigator.mediaDevices.getUserMedia`).
2. Configure `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_USE_MOCKS`, `NEXT_PUBLIC_APPROVAL_METHOD`, and `NEXT_PUBLIC_DEMO_MODE` in your deployment environment (never commit `.env` files).
3. Security headers (`CSP`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(self)`) and `Cache-Control: no-store` on authenticated routes are configured in `next.config.ts`.

---

## Known Limitations

- **Synthetic data only:** All patients, facilities, fees, and lab results are synthetic hackathon fixtures; no real PHI may be entered.
- **FHIR-inspired, not certified:** Data contracts are FHIR-inspired and not production-certified.
- **No NFC hardware:** Uses ISO/IEC 7810 ID-1 (`85.6 × 54 mm`) printed cards with an opaque `card_ref` QR code only.
- **Simulated approval:** OTP/portal approval is simulated for hackathon demonstration.
- **No offline verification:** When offline, ILERA guides staff to continue with the manual clinical workflow and never claims offline record verification.

---

## Documentation

- [Open Questions & Assumed Contracts](./docs/OPEN_QUESTIONS.md)
- [Demo Script (PRD §07)](./docs/DEMO_SCRIPT.md)
- [Physical Card Verification Log](./docs/CARD_TEST.md)
- [Latency & Privacy Notes](./docs/NOTES.md)
