# ILERA Frontend Engineering & Latency Notes (`docs/NOTES.md`)

## Local Verification Environment

- **OS:** Windows (Node.js `v22.12.0`, npm `10.9.0`)
- **Framework:** Next.js 15 (App Router), React 19, TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), Tailwind CSS v4
- **Mode:** `NEXT_PUBLIC_USE_MOCKS=true` (MSW browser & node handlers)

## Observed Diagnostic Match Latency

- **PRD Target:** `< 2,000 ms` locally for `POST /intelligence/match`
- **Observed (MSW mock mode):** ~`120 ms` simulated network delay (well below the 2,000 ms soft-timeout warning threshold).
- **Observed (Intelligence Service benchmark from `evaluation/reports/evaluation_report.md`):** `0.036 ms`–`0.053 ms` p95 compute time on synthetic held-out set (`n=40`).
- **Soft-timeout UX:** If `POST /intelligence/match` exceeds `2,000 ms`, `MatchPanel` displays *"This is taking longer than expected"* without blocking the clinician from proceeding with manual test ordering.

## Privacy & Security Verification Notes

- Zero clinical records or auth tokens stored in `localStorage` or `sessionStorage`.
- All clinical responses live solely in React Query's in-memory cache and are cleared via `queryClient.clear()` on logout, 15-minute idle timeout, grant expiry, and grant revocation.
- ESLint enforces `no-console: "error"` across `src/` to prevent accidental logging of clinical payloads.
- `next.config.ts` sets `Cache-Control: no-store, max-age=0` on authenticated routes plus CSP, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Permissions-Policy: camera=(self)`.
