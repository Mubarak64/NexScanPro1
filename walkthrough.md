# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Live Payment Key Guard | `src/server/app.ts` | 492 | Razorpay order creation and verification needed enforced test-mode isolation (`rzp_test_*`). | High | Fixed | Enforced `isRazorpayTestKey` and `isRazorpayLiveKey` checks in `src/lib/serverSecurity.ts`, returning HTTP 403 for live/invalid keys. |
| Ephemeral In-Memory Business Records | `src/db/repository.ts` | 84 | Order ownership bindings, processed webhook IDs, and Admin PIN hashes previously lived only in process memory and were lost across restarts or serverless invocations. | High | Fixed | Added persistent PostgreSQL tables (`razorpay_orders`, `processed_webhooks`, `admin_security_config`, `database_backups`, plus 23 domain tables) and Drizzle migrations. |
| Unlimited Admin PIN Guessing | `src/server/app.ts` | 850 | Secondary Admin PIN checks had only IP rate limiting without persistent per-account brute-force lockouts. | High | Fixed | Added 5-attempt lockout for 15 minutes persisted in `auth_attempts` plus failed-attempt logging to `audit_logs`. |
| Missing Cross-Origin Mutation Guard & Security Headers | `src/server/app.ts` | 102, 344 | Express lacked browser security headers (`nosniff`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`) and origin validation on mutating API routes. | Medium | Fixed | Added security headers middleware (while preserving iframe preview compatibility) and `verifyOriginMiddleware` returning HTTP 403 for foreign `Origin` headers. |
| Missing Tamper Detection on DB Restore | `src/db/repository.ts` | 1241 | Database backup restoration required integrity verification and non-destructive merge safeguards. | Medium | Fixed | Added canonical SHA-256 checksum validation (`checksumSha256`), `confirmMerge: true` requirement, transactional merge upserts, and audit logging. |
| Secret Leakage Risk in Source Exports | `src/lib/zipExporter.ts` | 14 | Exporting deployment archives manually risked including `.env`, keys, service-account JSONs, or local artifacts. | High | Fixed | Added strict directory/file exclusion filters blocking `.env*` (except `.env.example`), `.pem`, `.key`, `.p12`, `*service*account*.json`, `.git`, and build/export folders. |
| Duplicate Payment & Credit Replay | `src/lib/store.ts` | 485 | Reused Razorpay payment IDs or repeated order submissions could bypass verification or hit missing composite indexes on `credit_ledger` / `orders`. | High | Fixed | Added `assertNoDuplicateRazorpayPayment`, single-field user queries, atomic `tx.get(ledgerRef)` checks, and credit `expiryDate` enforcement. |
| Unverified Membership / Order / Project Bypass | `firestore.rules` | 495 | Client rules previously allowed users to create `active` memberships or `Confirmed` orders/projects without checking matching `transactions` records or full quotations. | High | Fixed | Added `hasVerifiedTxn`, `hasPendingManualTxn`, `isActiveAccount`, and exact project quotation checks in `firestore.rules`. |
| Untrusted Deliverable & Attachment URLs | `src/components/CustomerPortal.tsx` | 81 | Customer-facing file and deliverable links needed explicit URL scheme verification before rendering. | Medium | Fixed | Enforced `isSafeHttpUrl` checks requiring `https://` or `http://` schemes before rendering links or clickable previews. |
| Webhook Replay & Timing Safety | `src/server/app.ts` | 357 | Razorpay webhook processing and Admin PIN hashing needed timing-safe raw-body HMAC checks and durable duplicate event protection. | Medium | Fixed | Verified raw-body HMAC signatures timing-safely and stored processed webhook IDs in PostgreSQL `processed_webhooks`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `src/server/app.ts` | `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `RESEND_API_KEY`, `SQL_PASSWORD`, and `ADMIN_PASSCODE` are loaded exclusively from `process.env` on the server and excluded from browser bundles and exported ZIP archives. |
| Authentication & Role Checks | `src/server/app.ts` | Protected backend endpoints verify Firebase ID tokens (`verifyIdToken`) and enforce `emailVerified` + active `admins`/`staff` records; customer sync (`POST /api/db/sync-record`) filters records strictly to `uid`. |
| Database Access Control | `firestore.rules`, `src/db/repository.ts` | Firestore rules enforce owner/staff isolation, schema allowlists, and immutable audit/credit ledgers; PostgreSQL queries use parameterized Drizzle ORM bindings. |
| Dependency Security | `package.json` | Audited installed dependencies via `bun audit`. |

## PoC Verification

### 1. Live Razorpay Key Blocking (Test Mode Only)

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Payment Mode Enforcement |
| Impact | High |
| Affected File | `src/server/app.ts:492` |
| Test Scenario | Supply a live key prefix (`rzp_live_1234567890abcd`) vs a test key (`rzp_test_...`) when calling `/api/razorpay/create-order` or `/api/razorpay/verify-payment`. |

#### How It Was Fixed
Added `isRazorpayLiveKey` and `isRazorpayTestKey` validation before calling Razorpay or returning `keyId` to the browser checkout modal.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Server loads `RAZORPAY_KEY_ID` on `/api/razorpay/create-order` and `/api/razorpay/verify-payment` | Enters key validation check |
| 2 | Reaches `isRazorpayLiveKey(keyId) || !isRazorpayTestKey(keyId)` | Rejects live keys and non-test keys |
| 3 | Returns HTTP 403 (`LIVE Razorpay keys are blocked. Only Razorpay TEST MODE keys (rzp_test_...) are permitted.`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Live Razorpay keys cannot initialize or verify payments on the backend, and `/api/integrations/status` reports `testModeOnly: true`.

### 2. Unauthenticated Access to Payment, DB Sync, Backup & ZIP Endpoints

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Caller Authentication Check |
| Impact | High |
| Affected File | `src/server/app.ts:144` |
| Test Scenario | Direct HTTP requests without an `Authorization: Bearer <token>` header to `/api/razorpay/create-order`, `/api/razorpay/verify-payment`, `/api/notifications/dispatch`, `/api/db/sync-record`, `/api/admin/db/stats`, `/api/admin/db/backup`, `/api/admin/db/restore`, and `/api/admin/export-zip`. |

#### How It Was Fixed
Applied `requireAuth` (Firebase ID token verification) across all protected payment, notification, and database sync endpoints, plus `requireStaffOrAdmin` / `requireAdmin` role enforcement for privileged routes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated request arrives at protected endpoint | Middleware `requireAuth` executes |
| 2 | Missing `Bearer` header detected in `requireAuth` | Request halted before handler logic |
| 3 | Responds with HTTP 401 (`Missing Authorization Bearer token.`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Protected routes reject unauthenticated callers with HTTP 401.

### 3. Cross-Origin Mutation Blocking & Secret-Free ZIP Export

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin Request Forgery & Archive Secret Exposure |
| Impact | High |
| Affected File | `src/server/app.ts:102`, `src/lib/zipExporter.ts:14` |
| Test Scenario | Send a POST request with a foreign `Origin: https://evil.example` header to `/api/db/sync-record`, and inspect exported `nexscan-pro-production.zip` contents for `.env` or secret key files. |

#### How It Was Fixed
Added `verifyOriginMiddleware` rejecting mismatched `Origin` headers on mutating endpoints (except Razorpay server-to-server webhook delivery) and enforced explicit archive exclusion filters in `zipExporter.ts`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Browser POST from `https://evil.example` arrives at `/api/db/sync-record` | `verifyOriginMiddleware` checks `Origin` host against allowed app hosts |
| 2 | Origin host is absent from `getAllowedHosts(req)` | Request halted with HTTP 403 |
| 3 | ZIP generator walks workspace directory checking `EXCLUDED_DIRS` and `EXCLUDED_FILE_PATTERNS` | Excludes `.env*`, `.git`, `.pem`, `.key`, `.p12`, and service-account files |

#### Conclusion
**Fix Verified** - Foreign-origin mutations are blocked with HTTP 403 and generated ZIP exports exclude secrets and credentials.
