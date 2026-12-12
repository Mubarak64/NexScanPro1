# Netlify Deployment & Custom Domain Guide — NexScan Pro (Mubarak Digital Club)

This project is preconfigured for **Netlify** static hosting (`dist/`) + **Netlify Functions** (`/.netlify/functions/api` mapped from `/api/*`) via `netlify.toml`.

---

## 1. Obtain Clean Production Files

- Option A (from Mobile/Browser): Log in to **Admin Workspace -> Backups & Deploy -> Download Production ZIP** to download `nexscan-pro-production.zip`.
- Option B (CLI): Run `npm run export:zip` to create `./exports/nexscan-pro-production.zip`.

Unzip the archive and push it to a **private** Git repository (GitHub/GitLab/Bitbucket), or deploy directly with Netlify CLI. The export automatically excludes `.env*` secrets, `node_modules`, `dist`, `.git`, private keys, and credentials.

---

## 2. Provision an External PostgreSQL Database for Netlify

Cloud SQL Unix sockets (`/app/cloudsql/...`) only exist inside Google Cloud containers. For Netlify Functions, connect any managed PostgreSQL provider with SSL enabled (e.g., **Neon**, **Supabase**, **AWS RDS**, or Cloud SQL with Public IP + SSL):

Set these discrete variables in **Netlify Site Settings -> Environment Variables**:
- `SQL_HOST` — PostgreSQL hostname (e.g., `ep-cool-db.ap-south-1.aws.neon.tech`)
- `SQL_PORT` — `5432`
- `SQL_USER` — Database username
- `SQL_PASSWORD` — Database password
- `SQL_DB_NAME` — Database name
- `SQL_SSL` — `true`

Then apply the versioned schema once from your machine:
```bash
npm install
SQL_HOST=... SQL_PORT=5432 SQL_USER=... SQL_PASSWORD=... SQL_DB_NAME=... SQL_SSL=true npm run db:migrate
```
*(Never commit `.env` after migrating.)*

---

## 3. Netlify Environment Variable Checklist

Configure these in **Netlify -> Site configuration -> Environment variables**:

| Variable | Required | Notes |
|---|---|---|
| `SQL_HOST` | Yes (for permanent DB) | External Postgres host |
| `SQL_PORT` | Yes (for TCP Postgres) | Usually `5432` |
| `SQL_USER` | Yes | Postgres user |
| `SQL_PASSWORD` | Yes | Postgres password |
| `SQL_DB_NAME` | Yes | Postgres database name |
| `SQL_SSL` | Yes on Netlify | Set to `true` for TLS connections |
| `RAZORPAY_KEY_ID` | For checkout | Start with `rzp_test_...` while testing (live keys blocked by code guard until explicitly enabled) |
| `RAZORPAY_KEY_SECRET` | For checkout | Server-side only; never use `VITE_` prefix |
| `RAZORPAY_WEBHOOK_SECRET` | For webhooks | Matches secret set in Razorpay Dashboard |
| `WHATSAPP_ACCESS_TOKEN` | Optional | Meta Graph API v21.0 system user token |
| `WHATSAPP_PHONE_NUMBER_ID` | Optional | WhatsApp Cloud API phone number ID |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | Optional | Meta WABA ID |
| `RESEND_API_KEY` | Optional | Resend API key for emails & receipts |
| `EMAIL_FROM` | Optional | Verified sender (e.g., `Mubarak Digital Club <support@yourdomain.com>`) |
| `ADMIN_PASSCODE` | Recommended | Secondary Admin PIN override (otherwise stored via scrypt hash in PostgreSQL) |
| `SERVER_SIGNING_SECRET` | Recommended | Random 32+ hex string so payment tokens remain consistent across Netlify Function cold starts |
| `ALLOWED_ORIGINS` | Recommended | Custom domain(s) (e.g., `https://yourdomain.com,https://www.yourdomain.com`) |

Build settings (automatically read from `netlify.toml`):
- **Build command**: `npm run build`
- **Publish directory**: `dist`
- **Functions directory**: `netlify/functions`

---

## 4. Connect Your Custom Domain & Post-Domain Checklist

1. **Netlify DNS / Custom Domain**:
   - Open **Netlify -> Domain management -> Add a domain** and enter your domain (e.g., `mubarakdigitalclub.com`).
   - Point your domain registrar's `A` / `CNAME` / Netlify nameservers as instructed by Netlify.
   - Wait for **Let's Encrypt HTTPS/TLS** certificate provisioning in Netlify Domain management -> HTTPS.
2. **Firebase Authentication Authorized Domains (CRITICAL)**:
   - Open **Firebase Console -> Authentication -> Settings -> Authorized domains**.
   - Click **Add domain** and add BOTH:
     - Your `*.netlify.app` subdomain
     - Your custom domain (`yourdomain.com` and `www.yourdomain.com`)
   - *Without this step, Google Sign-In and email-verification redirects will be blocked on the custom domain.*
3. **Update Razorpay Webhook URL**:
   - Copy the webhook URL shown inside **Admin Workspace -> Backups & Deploy** (`https://yourdomain.com/api/razorpay/webhook`).
   - Paste it into **Razorpay Dashboard -> Account & Settings -> Webhooks** with active events: `payment.captured`, `payment.failed`, `refund.processed`.
4. **Resend Domain Verification (Email Deliverability)**:
   - Add and verify your custom domain's **SPF, DKIM, and DMARC** DNS records inside Resend, then update `EMAIL_FROM` to `support@yourdomain.com`.
5. **Initial Data Sync**:
   - Sign in on your custom domain as Super Admin, open **Admin Workspace -> Backups & Deploy**, and click **Sync Firestore to PostgreSQL** so existing Firestore records are mirrored into your Netlify PostgreSQL database without overwriting data.
