# ILERA Deployment Guide (Vercel + Render Free Tier)

This guide deploys **ILERA** at **\$0/month** (no credit card required) using:
* **Vercel** for the Next.js frontend (`ilera-web`) with a first-party `/api/backend/*` proxy so `SameSite=Strict` staff and patient cookies work across all browsers.
* **Render Free Tier** for the two Python FastAPI backend containers (`ilera-core` + `ilera-intelligence`) via [render.yaml](./render.yaml).

> **Free-tier notes:** Render Free services spin down after 15 minutes of inactivity (~30–50s wake-up on the first request), and local SQLite resets back to the freshly seeded hospital staff accounts (`OAUTHC` & `Seventh-day Adventist Hospital`) whenever the container restarts. To persist patient data across restarts later, either upgrade `ilera-core` to Starter + Persistent Disk or connect Supabase Postgres.

---

## Step 1 — Push Repository to GitHub
```bash
cd /Users/prestige/Workspace/ILERA/ilera-intelligence
git push origin main
```

---

## Step 2 — Deploy Backends on Render (Free Tier)
1. Generate one shared 64-char JWT secret locally (use the **exact same value** for both services):
   ```bash
   openssl rand -hex 32
   ```
2. Go to [dashboard.render.com](https://dashboard.render.com) → **New +** → **Blueprint** → select **`Prestigeeo/ILERA`**.
3. Render detects `render.yaml` and creates two **Free** web services:
   * **`ilera-intelligence`**
   * **`ilera-core`**
4. Fill in the prompted environment variables:
   * **`ILERA_JWT_SECRET`** (`ilera-intelligence`): paste your generated secret
   * **`ILERA_CORE_INTELLIGENCE_JWT_SECRET`** (`ilera-core`): paste the **exact same** secret
   * **`ILERA_CORE_DEMO_PASSWORD`** (`ilera-core`): 12+ char staff password (e.g. `IleraProdPass2026!`)
   * **`ILERA_CORE_INTELLIGENCE_BASE_URL`** (`ilera-core`): temporarily `https://ilera-intelligence.onrender.com` (check the exact URL once `ilera-intelligence` finishes deploying)
   * **`ILERA_CORE_ALLOWED_ORIGINS`** (`ilera-core`): temporarily `["http://localhost:3000"]`
5. Once both services turn **Live**:
   * Check **`ilera-intelligence`**'s actual URL (e.g., `https://ilera-intelligence-xxxx.onrender.com`). If it differs from what you entered, update **`ILERA_CORE_INTELLIGENCE_BASE_URL`** on `ilera-core`.
   * Copy **`ilera-core`**'s URL (e.g., `https://ilera-core-xxxx.onrender.com`, no trailing slash).

---

## Step 3 — Deploy Frontend on Vercel (`ilera-web`)
1. Go to [vercel.com/new](https://vercel.com/new) and import **`Prestigeeo/ILERA`**.
2. Under **Root Directory**, click **Edit** and select:
   ```
   ilera-web
   ```
3. Under **Environment Variables**, add:
   | Name | Value |
   | :--- | :--- |
   | `ILERA_BACKEND_ORIGIN` | `https://<your-ilera-core>.onrender.com` *(no trailing slash)* |
   | `NEXT_PUBLIC_API_BASE_URL` | `/api/backend` |
   | `NEXT_PUBLIC_USE_MOCKS` | `false` |
   | `NEXT_PUBLIC_DEMO_MODE` | `false` |
   | `NEXT_PUBLIC_APPROVAL_METHOD` | `otp` |
4. Click **Deploy** and copy your live Vercel URL (e.g., `https://ilera-xxxx.vercel.app`).

---

## Step 4 — Lock Backend Origin to Your Vercel URL
1. Go back to **Render** → **`ilera-core`** → **Environment**.
2. Update **`ILERA_CORE_ALLOWED_ORIGINS`** to your live Vercel URL (JSON array format, no trailing slash):
   ```json
   ["https://<your-vercel-domain>.vercel.app"]
   ```
3. Click **Save Changes** — Render will redeploy `ilera-core` automatically.

---

## Step 5 — Smoke Test Production
1. Visit `https://<your-app>.vercel.app/login`.
2. Sign in as **`clerk.a@ilera.demo`** (OAUTHC) with your `ILERA_CORE_DEMO_PASSWORD` → enroll a patient (with Face Capture + Biometrics) → issue their Health Card → log a visit.
3. Open a second tab to `https://<your-app>.vercel.app/patient/login` → sign in as the patient → confirm hospital access requests & private 6-digit approval codes appear only on the patient's portal.
4. Sign in as **`lab.a@ilera.demo`** → upload a PDF/image lab report.
5. Sign in as **`clinician.b@ilera.demo`** (Seventh-day Adventist Hospital) → approve access → view **Visits**, **Lab results** (open PDF inline), and **Request test** (duplicate match).
6. Sign in as **`admin.b@ilera.demo`** → verify **Facility Operations Dashboard** and **Audit trail**.
