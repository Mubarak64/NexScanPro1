# Security Architecture, Audit Checklist & Remaining Risks — NexScan Pro

No internet-facing web application can ever claim absolute immunity from attack. This document records the controls implemented in NexScan Pro, verified safeguards, and operational risks that still require your attention during production operation.

---

## 1. Implemented Security Controls

| Control Area | Implementation Details |
|---|---|
| **Server-Side Authentication** | Every privileged and payment API route requires a valid Firebase Auth ID token verified server-side via `firebase-admin` (`verifyIdToken`). |
| **Role-Based Access Control (RBAC)** | Customer, Staff, and Admin capabilities are separated across `src/server/app.ts` (`requireAdmin`, `requireStaffOrAdmin` with `emailVerified === true` checks) and `firestore.rules`. |
| **No Hardcoded Backdoors or Public Admin Credentials** | Admin privileges depend on verified Firebase Auth accounts (`admins` / `staff` documents) and secondary server-side scrypt PIN verification (`ADMIN_PASSCODE` env override or first-admin claim hash in `admin_security_config`). |
| **Brute-Force PIN Protection** | Failed Admin PIN checks lock out after 5 consecutive attempts for 15 minutes (`auth_attempts` table in PostgreSQL + in-memory guard) and log `ADMIN_PIN_FAILED` to `audit_logs`. |
| **HTTP Security Headers & Origin Guard** | Responses include `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Strict-Transport-Security` (HTTPS). Mutating API requests with foreign `Origin` headers are rejected with HTTP 403. |
| **Rate Limiting** | Endpoint-scoped rate limiters protect payment creation/verification, webhooks, WhatsApp/Email dispatch, PIN verification, backups, and ZIP exports against abuse. |
| **Payment & Webhook Integrity** | Razorpay order IDs are bound to caller UIDs (`razorpay_orders`). Payment signatures use timing-safe HMAC-SHA256 verification. Duplicate payment IDs and replay webhooks (`processed_webhooks`) are rejected. Live Razorpay keys (`rzp_live_*`) remain blocked (`403`) until verified TEST MODE testing is signed off. |
| **Input & URL Safety** | Attachments check size (<= 10 MB) and MIME prefixes; customer/admin deliverable and project URLs are validated for `http:`/`https:` schemes (`isSafeHttpUrl`) before rendering. |
| **Secret-Free ZIP Export** | `src/lib/zipExporter.ts` and `scripts/export-zip.ts` strictly exclude `.env*` secrets, `.git`, `node_modules`, `.pem`/`.key`/`.p12`, and service-account JSON files. |
| **Database Integrity & Audit Trail** | Parameterized Drizzle ORM queries prevent SQL injection; `audit_logs` and `credit_ledger` append immutable operational events; backup restores verify SHA-256 checksums before merging. |

---

## 2. Pre-Launch Security Checklist

- [ ] Set `SERVER_SIGNING_SECRET`, `ADMIN_PASSCODE`, `ALLOWED_ORIGINS`, and PostgreSQL SSL credentials in Netlify Environment Variables.
- [ ] Verify **Firebase Console -> Authentication -> Settings -> Authorized domains** contains only your active Netlify domain and custom domain.
- [ ] Keep Razorpay in **TEST MODE** (`rzp_test_...`) until end-to-end payment + webhook tests pass on your deployed domain.
- [ ] Configure Resend **SPF, DKIM, and DMARC** DNS records for your custom domain before sending live customer emails.
- [ ] Keep source repository private if storing custom branding assets or project files.

---

## 3. Remaining Operational Risks & Recommendations

1. **Client-Mediated Order / Membership Writes in Firestore**: Because Firebase Cloud Functions are not used on the Spark/free tier, authenticated customers still submit final `memberships`, `orders`, and `projects` writes through `firestore.rules` (which cross-check `hasVerifiedTxn`, `hasPendingManualTxn`, and exact quotation totals) rather than a single server-side payment webhook writer. Upgrading to full webhook-driven server fulfillment via Firebase Admin service account credentials eliminates any dependence on client completion calls after Razorpay checkout.
2. **In-Memory Rate Limiter Scope on Serverless Functions**: On Netlify Functions, each warm container maintains its own in-memory rate-limit counters (`rateLimitStore`). Distributed brute-force across multiple cold instances falls back to PostgreSQL (`auth_attempts`) for Admin PIN checks, while general endpoint rate limits can later be backed by Redis/Upstash if needed.
3. **Firebase Storage CORS & Rules**: Ensure Firebase Storage buckets enforce owner/size rules matching `firestore.rules` and remain configured for your custom domain origin.
4. **Live Key Switchover**: Switching from Razorpay Test Mode to Live Mode intentionally requires updating the server guard (`isRazorpayLiveKey` in `src/server/app.ts`) only after confirming verified payments, refunds, and webhook delivery on your live Netlify URL.
