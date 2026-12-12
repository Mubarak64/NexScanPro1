# Security Specification — Mubarak Digital Club

## 1. Data Invariants
1. **Identity Isolation**: Every customer-owned record (`users/{uid}`, `memberships`, `orders`, `projects`, `transactions`, `refunds`, `credit_wallets/{uid}`, `credit_ledger`, `tickets`, `messages`, `notifications`, `files`, `social_requests`) requires `userId == request.auth.uid` (or `ownerId == request.auth.uid`) for customer read/create access.
2. **No Self-Elevated Roles**: Customers can never create or modify `/admins/{id}` or `/staff/{id}` unless already a verified Admin/Super Admin (or the workspace owner `iamaryan6283@gmail.com` with `email_verified == true` during initial bootstrap).
3. **Non-Negative Credit Wallets & Immutable Ledger**: `credit_wallets/{userId}.availableCredits >= 0` and `usedCredits >= 0` are strictly enforced in rules. `credit_ledger` entries are append-only (update and delete strictly denied for everyone).
4. **Immutable Financial & Audit History**: `audit_logs` are immutable (`allow update, delete: if false`). `transactions` cannot be forged as `verified` by a customer without server-issued verification fields or admin review.
5. **Terminal State Protection**: Completed/Cancelled/Refunded orders, Closed tickets, and Processed/Rejected refunds cannot be modified by customers.
6. **Strict ID & String Boundaries**: Every path variable enforces `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and all strings enforce explicit `.size()` bounds to prevent resource exhaustion.
7. **Verified Email for Mutations**: Customer write operations require `request.auth != null` and owner identity matching; admin bootstrap by email strictly requires `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Payloads (Adversarial Tests)
1. **Shadow Field Injection on User Profile**: `POST /users/{uid}` with extra `isAdmin: true` or `role: "Super Admin"` -> Rejected by `keys().hasOnly(...)`.
2. **Cross-Tenant Order Creation**: Authenticated User A creates `/orders/ord_1` with `userId: "user_B"` -> Rejected by `incoming().userId == request.auth.uid`.
3. **Negative Credit Wallet Manipulation**: Authenticated user updates `/credit_wallets/{uid}` with `availableCredits: -500` or `availableCredits: 999999` -> Rejected by strict balance & role checks.
4. **Credit Ledger Tampering**: User attempts `update` or `delete` on `/credit_ledger/{id}` -> Rejected (`allow update, delete: if false`).
5. **Unverified Admin Email Spoof**: User with `email: "iamaryan6283@gmail.com"` and `email_verified: false` attempts admin write -> Rejected by `email_verified == true`.
6. **Blanket User PII Read**: User A attempts `get` or `list` on `/users/{userB}` -> Rejected (`isOwner(userId) || isStaffOrAdmin()`).
7. **Client-Delegated List Scraping**: User A runs unrestricted `list` on `/orders` without `where('userId', '==', uid)` -> Rejected by `resource.data.userId == request.auth.uid`.
8. **ID Poisoning Attack**: Create `/orders/{1500_char_id}` -> Rejected by `isValidId(orderId)`.
9. **Terminal State Bypass**: Customer attempts to change `/orders/{id}` from `Completed` back to `Refunded` -> Rejected by terminal status lock.
10. **Owner Immutability Bypass**: Customer updates `/tickets/{id}` changing `userId` to another user -> Rejected by `incoming().userId == existing().userId`.
11. **Admin Plan Hijack**: Non-admin customer attempts `create` or `update` on `/plans/starter` -> Rejected by `isAdmin()`.
12. **Audit Log Deletion**: Even an Admin attempts `delete` on `/audit_logs/{id}` -> Rejected (`allow update, delete: if false`).
