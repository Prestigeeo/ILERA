# ILERA Frontend Demo Script (PRD §07)

**Environment:** Synthetic demo mode (`NEXT_PUBLIC_USE_MOCKS=true` or AY's live backend with `NEXT_PUBLIC_USE_MOCKS=false`).  
**Pre-demo check:** Run **Reset demo data** (Admin role) so counts, audit logs, and test patients start cleanly.  
**Demo video cap:** Keep compressed recording under **10 MB**.

---

## Pre-Seeded Demo Accounts (100% Synthetic)

| Role | Facility | Email | Password |
| :--- | :--- | :--- | :--- |
| Registration Clerk | Hospital A — Ikeja Community Health Center (Synthetic) | `clerk.a@ilera.demo` | `DemoPass2026!` |
| Lab Personnel | Hospital A — Ikeja Community Health Center (Synthetic) | `lab.a@ilera.demo` | `DemoPass2026!` |
| Registration Clerk | Hospital B — Lagos Island General Annex (Synthetic) | `clerk.b@ilera.demo` | `DemoPass2026!` |
| Clinician | Hospital B — Lagos Island General Annex (Synthetic) | `clinician.b@ilera.demo` | `DemoPass2026!` |
| Facility Admin | Hospital B — Lagos Island General Annex (Synthetic) | `admin.b@ilera.demo` | `DemoPass2026!` |

---

## Step-by-Step Rehearsal Order

1. **Hospital A (Registration Clerk):** Sign in (or use the Demo Facility Switcher). Open **Enroll patient** (`/patients/new`), register a synthetic patient (e.g., *Tunde Adeyemi (Synthetic)*), review the generated monospace Health ID, click **Issue card**, and open **Print card** (`/card/[patientId]/print`) to demonstrate the exact 85.6 × 54 mm ISO ID-1 front/back layout.
2. **Hospital A (Lab Personnel):** Switch to Hospital A Lab. Open the patient hub, request **Result entry** access, approve on `/patient/approve/[requestId]`, then submit a **Full Blood Count (LOINC 58410-2)** result (`13.4 g/dL`, verified by Hospital A, attested).
3. **Hospital B (Registration Clerk):** Switch to Hospital B Clerk. Open **Check-in** (`/check-in`), scan the physical card (or enter the Health ID). Point out that only **minimum identity** is displayed and the notice confirms *"Identity found. Record access still needs the patient's approval."*
4. **Access Denied Check:** Request access for Hospital B Clerk; open the patient approval link on a mobile viewport (360 px) and click **Deny**. Confirm clinical data remains locked and the 10-second request cooldown activates.
5. **Scoped Approval & Fast Encounter:** Send a new Demographics access request; approve for 10 minutes. Notice the **GrantTimer** counting down. Create an encounter **without re-entering demographics** and note the card-assisted registration timer versus manual re-entry baseline. Confirm the **History** tab is absent for the clerk role.
6. **Hospital B (Clinician):** Switch to Hospital B Clinician. Open the patient hub, obtain a 10-minute **Diagnostic results** grant, review the **History** tab with Hospital A's green **Verified** provenance badge, then order **Complete Blood Count (CBC)** (alias of Hospital A's FBC).
7. **Diagnostic Match & Confirmed Reuse:** Show the `POTENTIAL_HISTORICAL_MATCH` candidate card with source facility, issue date, value/unit, reasons, limitations, and *"Match similarity"* tooltip. Click **Accept prior result**, tick **Confirm this repeat test would otherwise have been ordered**, confirm **New order not performed**, and save. Show `/dashboard` updating **once** (`+1` confirmed avoided test).
8. **Clinically Necessary Repeat:** Order **Malaria Parasite Microscopy** (or another test with an active match) and select **Order repeat: clinically necessary** with reason *"New or worsening symptoms"*. Highlight the zero-penalty message and confirm `/dashboard` increments **Clinically necessary repeats** with **zero savings added**.
9. **Audit Trail & `Unavailable` Metric:** Open `/dashboard` to show Evidence Badges (`Observed`, `Estimated`, `Simulated`, `Unavailable` rendered as *"Not estimated (no verified local coefficient)"*, never `0`) and safety counts side-by-side with savings. Open `/audit` to confirm scan, request, deny, approve, encounter, view, and decision entries with masked patient IDs and zero clinical values.
10. **Optional — Card Revoke & Reissue:** Switch to Clerk/Admin, open the patient hub, click **Report card lost** → confirm revoke. Scan the old card at `/check-in` to verify the red **Revoked** rejection banner. Click **Issue replacement card** to confirm the **same Health ID** is preserved with a new opaque `card_ref` QR code.
