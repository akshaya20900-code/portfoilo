# FITKAMALSEN — Personal Trainer Portfolio & Admin Dashboard

A standalone Vercel project with:
- **Public Website (`index.html`)**: Preserves the split-shutter intro animation, Lenis + GSAP ScrollTrigger transitions, Before/After comparison slider, and live `/api/config` synchronization (zero redeployment needed when the trainer updates photos or text).
- **Private Admin Dashboard (`/admin` → `admin.html`)**: Authenticated trainer portal to upload/replace/delete Hero, About, and Transformation photos, edit content/services/contact details, and view daily + total visitor analytics.
- **Vercel Blob**: Stores all uploaded photos and `fitkamalsen/site-config.json`.
- **Upstash Redis**: Atomic daily and total visitor counters (`POST /api/track`, `GET /api/analytics`).
- **Resend**: Sends email notifications on contact form submission (`POST /api/contact`).

---

## Environment Variables (Add in Vercel Project Settings)

Copy `.env.example` for local development, or add these in **Vercel → Project → Settings → Environment Variables**:

| Variable | Required | Description |
|---|---|---|
| `ADMIN_PHONE` | Yes | Trainer login mobile number or username (e.g. `6303361596`) |
| `ADMIN_PASSWORD` | Yes (or `ADMIN_PASSWORD_HASH`) | Trainer login password |
| `ADMIN_PASSWORD_HASH` | Recommended | Scrypt hash (`salt:hex`) instead of plain `ADMIN_PASSWORD` |
| `AUTH_SECRET` | Yes | Random 32+ char hex string for signing `HttpOnly` session cookies |
| `BLOB_READ_WRITE_TOKEN` | Yes (prod) | Auto-added when you connect a **Vercel Blob** store |
| `UPSTASH_REDIS_REST_URL` | For live analytics | Auto-added via **Vercel Marketplace → Upstash Redis** |
| `UPSTASH_REDIS_REST_TOKEN` | For live analytics | Auto-added via **Vercel Marketplace → Upstash Redis** |
| `RESEND_API_KEY` | For email alerts | From your Resend account (`re_...`) |
| `RESEND_FROM_EMAIL` | Optional | Verified sender or `FITKAMALSEN <onboarding@resend.dev>` |

---

## Deployment Steps (GitHub → Vercel)

1. Push this folder to a **new separate GitHub repository** (do not touch your Impact Fitness repo).
2. Import the new repo as a **new Vercel project**.
3. In Vercel Dashboard → **Storage**, create and connect a **Vercel Blob** store (`BLOB_READ_WRITE_TOKEN` is injected automatically).
4. In Vercel Dashboard → **Integrations / Marketplace**, add **Upstash Redis** (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are injected automatically).
5. Add `ADMIN_PHONE`, `ADMIN_PASSWORD`, `AUTH_SECRET`, and (when ready) `RESEND_API_KEY` in **Settings → Environment Variables**, then redeploy once.
6. Open `https://your-domain.vercel.app/admin` to log in and manage photos, text, and analytics.
