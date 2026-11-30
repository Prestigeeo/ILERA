# ILERA Deployment Guide (Vercel + Render)

This guide deploys **ILERA** using:
* **Vercel** for the Next.js frontend (`ilera-web`) with a first-party `/api/backend/*` proxy so `SameSite=Strict` staff and patient cookies work across all browsers.
* **Render** for the two Python FastAPI backend containers (`ilera-core` + `ilera-intelligence`) via the included [render.yaml](./render.yaml) Blueprint.

---

## Step 1 — Push Repository to GitHub
Your git repository lives inside `ilera-intelligence/` (connected to `https://github.com/Prestigeeo/ILERA.git`):
```bash
cd /Users/prestige/Workspace/ILERA/ilera-intelligence
git push origin main
```

---

## Step 2 — Deploy Backends on Render (`render.yaml`)
1. Go to [dashboard.render.com](https://dashboard.render.com) → **New +** → **Blueprint**.
2. Connect your `Prestigeeo/ILERA` GitHub repository — Render will automatically detect `render.yaml` and create two services:
   * **`ilera-intelligence`** (Private Service, internal URL `http://ilera-intelligence:8001`)
   * **`ilera-core`** (Public Web Service with a 1 GB persistent disk at `/app/var`)
3. When prompted for secret environment variables, set:
   * **`ILERA_JWT_SECRET`** (on `ilera-intelligence`) & **`ILERA_CORE_INTELLIGENCE_JWT_SECRET`** (on `ilera-core`): **Use the exact same random 32+ character string for both!**
     *(Generate one locally with: `openssl rand -hex 32`)*
   * **`ILERA_CORE_DEMO_PASSWORD`** (on `ilera-core`): Initial password for seeded staff accounts (12+ chars, e.g. `IleraProdPass2026!`)
   * **`ILERA_CORE_ALLOWED_ORIGINS`** (on `ilera-core`): Temporarily `["http://localhost:3000"]` (you'll update this to your Vercel URL in Step 4).
4. Wait for both services to turn **Live** and copy your `ilera-core` URL (e.g., `https://ilera-core.onrender.com`).

*(Note: If you want to deploy on Render's free tier without a private service or persistent disk, deploy `ilera-intelligence` as a regular Web Service and set `ILERA_CORE_INTELLIGENCE_BASE_URL` to its public `https://...onrender.com` URL. Just keep in mind Render's free tier wipes local SQLite files on redeploy/sleep — Starter plan with a persistent disk is strongly recommended for SQLite.)*

---

## Step 3 — Deploy Frontend on Vercel (`ilera-web`)
1. Go to [vercel.com/new](https://vercel.com/new) and import `Prestigeeo/ILERA`.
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
4. Click **Deploy** and copy your live Vercel URL (e.g., `https://ilera-health.vercel.app`).

---

## Step 4 — Lock Backend Origin to Your Vercel URL
1. Go back to **Render** → **`ilera-core`** → **Environment**.
2. Update **`ILERA_CORE_ALLOWED_ORIGINS`** to your live Vercel URL (JSON array format, no trailing slash):
   ```json
   ["https://ilera-health.vercel.app"]
   ```
   *(If you later attach a custom domain like `https://app.ilerahealth.org`, add it to this array too: `["https://ilera-health.vercel.app","https://app.ilerahealth.org"]`.)*
3. Click **Save Changes** — Render will redeploy `ilera-core` automatically.

---

## Step 5 — Smoke Test Production
1. Visit `https://<your-app>.vercel.app/login`.
2. Sign in as **`clerk.a@ilera.demo`** (OAUTHC) with your `ILERA_CORE_DEMO_PASSWORD` → enroll a patient (with Face Capture + Biometrics) → issue their Health Card → log a visit.
3. Open a second tab to `https://<your-app>.vercel.app/patient/login` → sign in as the patient → confirm hospital access requests & private 6-digit approval codes appear only on the patient's portal.
4. Sign in as **`lab.a@ilera.demo`** → upload a PDF/image lab report.
5. Sign in as **`clinician.b@ilera.demo`** (Seventh-day Adventist Hospital) → approve access → view **Visits**, **Lab results** (open PDF inline), and **Request test** (duplicate match).
6. Sign in as **`admin.b@ilera.demo`** → verify **Facility Operations Dashboard** and **Audit trail**.
