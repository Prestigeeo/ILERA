# ILERA Frontend Open Questions & Assumed Contracts

**Owner:** Taiwo (Frontend)  
**Sync Partners:** AY (Core Backend), Prestige (Intelligence Service)  
**Baseline:** PRD v1.0 & Frontend Implementation Guide v1.0

All items marked **ASSUMED** in `src/lib/api/endpoints.ts` and `src/types/domain.ts` are implemented against typed MSW mocks so frontend progress is never blocked. Confirm and freeze these with AY and Prestige before switching `NEXT_PUBLIC_USE_MOCKS=false`.

| # | Topic | Current Frontend Assumption | Needs Confirmation From |
| :--- | :--- | :--- | :--- |
| 1 | Match endpoint path | `POST /intelligence/match` (PRD §04). UI-State Guide table mentions `/diagnostics/match` (Prestige's internal route). | AY |
| 2 | Approve access request path | `POST /access-requests/{id}/approve` (PRD text has a typo `accessrequests`). | AY |
| 3 | Patient approval mechanism | Abstracted behind `NEXT_PUBLIC_APPROVAL_METHOD=otp\|portal` (default `otp`, clearly labelled as simulated). | AY & Taiwo |
| 4 | Auth mechanism & demo accounts | Cookie session (`credentials: 'include'`) with optional in-memory bearer token fallback via `/auth/login`, `/auth/logout`, `/auth/me`. Pre-seeded synthetic Hospital A & Hospital B accounts. | AY |
| 5 | Grant scope values & duration | `['DEMOGRAPHICS', 'DIAGNOSTIC_RESULTS']`; default duration 10 minutes (`expires_at` + server time). | AY |
| 6 | Final `MatchCandidate` shape | `{ result_id, normalized_concept, match_type, similarity_score?, reasons, limitations, date, source, verification_status, value?, unit?, review_required: true }`. Note: Prestige's internal schema uses `record_id`, `normalized_test_name`, `matching_score` — confirm whether AY adapts it to this shape. | AY & Prestige |
| 7 | Supporting endpoints | `GET /patients/resolve?card_ref=\|health_id=`, `POST /access-requests/{id}/deny`, `POST /grants/{id}/revoke`, `POST /cards/{id}/revoke`, `POST /cards/{id}/reissue`, `GET /audit`, `POST /demo/reset`. | AY |
| 8 | Registration time metric | Measured in the UI (scan start → encounter created) and optionally sent as `registration_duration_seconds` + `registration_mode` (`card_assisted` \| `manual_reentry`) on `POST /encounters`. | AY |
| 9 | Test catalog, units & impact sources | Seeded from Prestige's 16-assay curated LOINC/UCUM catalog (`data/reference/terminology_catalog.json`) and McAlister et al. (2020) LCA + synthetic NGN proxy prices. | AY & Prestige |
| 10 | Optional card photograph | Disabled placeholder left in enrollment form (`PatientsNewPage`) and omitted from printed card pending team sign-off. | All |
| 11 | Deployment target & submission deadline | Vercel (HTTPS required for camera QR scanning); confirm final URL, CORS origin on AY's backend, and freeze deadline. | All |
| 12 | P1 Grounded Summary & Extraction endpoints | `GET /patients/{id}/summary` returns `results` plus optional grounded `summary_items` (each with `evidence_refs`) and `missing_information`. | AY & Prestige |
