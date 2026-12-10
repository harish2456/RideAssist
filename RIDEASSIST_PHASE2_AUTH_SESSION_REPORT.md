# RIDEASSIST — PHASE 2 AUTHENTICATION & SESSION HARDENING REPORT

**Date:** 2026-12-10  
**Scope:** Workstreams 4, 5, and 6 (Production OTP Reliability, Session Revocation, Account Soft-Delete & Re-Registration, Sensitive-Data Redaction)

---

## 1. Original Issues & Root Causes

### Issue A: `OTP_MODE=supabase` Did Not Track Failed Verification Lockouts Locally
- **Original issue:** While `OTP_MODE=custom` atomically incremented `attempts` and set `locked_until` on failed OTP verification, `OTP_MODE=supabase` threw `INVALID_OTP` immediately without updating local attempt/lockout counters.

### Issue B: Missing Dedicated `POST /api/v1/auth/logout-all` Endpoint
- **Original issue:** Multi-device revocation was only reachable via a boolean field in `POST /api/v1/auth/logout`; no dedicated `POST /api/v1/auth/logout-all` endpoint existed for immediate all-session revocation returning `revokedCount`.

### Issue C: Soft-Deleted Account Still Retained Active Subscription & Vehicle Status Flags
- **Original issue:** `deleteDriverAccount()` revoked all `user_sessions` and scrubbed `users`/`driver_profiles` PII, but left prior `user_subscriptions` rows in `active`/`trial` status and `driver_vehicles` rows in `active` status.

### Issue D: Structured Logger Redaction Gaps for PII & Infrastructure URLs
- **Original issue:** `backend/src/utils/logger.ts` redacted tokens, passwords, OTPs, and Razorpay secrets, but did not redact `phone`/`phoneNumber`, `email`, `ipAddress`, `cookie`, `apiKey`, `signature`, `redis_url`, `database_url`, or `entitlement_signing_private_key`.

---

## 2. Files Modified

- `backend/src/services/authService.ts`
- `backend/src/controllers/authController.ts`
- `backend/src/routes/authRoutes.ts`
- `backend/src/utils/logger.ts`
- `src/services/api.ts`
- `backend/tests/phase2.hardening.test.ts` (new)

---

## 3. Fixes Implemented

1. **OTP Brute-Force Hardening (`OTP_MODE=supabase` & `OTP_MODE=custom`):**
   - Phone-wide lockout runs before any OTP check in both modes.
   - In `OTP_MODE=supabase`, failed verifications now increment local `otp_verifications.attempts` and enforce `OTP_LOCKOUT_SECONDS` upon reaching `max_attempts`, matching `OTP_MODE=custom`.
   - Production OTP shortcuts remain strictly blocked outside development/test modes; production OTP values are never logged or returned in API responses.
2. **All-Device Session Revocation (`POST /api/v1/auth/logout-all`):**
   - Added `logoutAllSessions(userId)` + authenticated `POST /api/v1/auth/logout-all` (plus `rideAssistApi.logoutAll()`), atomically revoking all active sessions for the authenticated user and clearing admin refresh cookies.
   - Preserved refresh-token rotation and replay detection (replaying a rotated token revokes all sessions for the user).
3. **Soft-Delete & Re-Registration Lifecycle Integrity (`deleteDriverAccount`):**
   - Soft-deletes `users` (`deleted_at = NOW()`, `is_active = FALSE`, scrubs `phone_number`, `email`, `fcm_token`) and scrubs `driver_profiles`.
   - Revokes all `user_sessions` immediately (both access and refresh tokens rejected with 401).
   - Explicitly cancels any `trial`/`active` `user_subscriptions` (`status = 'cancelled'`, `revoked_reason = 'Account deleted by driver'`) and deactivates `driver_vehicles` (`status = 'inactive'`, `is_primary = FALSE`).
   - Preserves `payment_transactions`, `payment_refunds`, `payment_audit_logs`, and `trial_redemptions` for legal/financial audit and free-trial anti-abuse.
   - Re-registering with the same phone number creates a clean new `user_id` with `trialGranted = false`, `hasAccess = false`, and empty `vehicles` (zero unintended data or entitlement inheritance).
4. **Expanded Structured Logger PII & Secret Redaction (`logger.ts`):**
   - Exported `redactSensitiveMeta()` and expanded `SENSITIVE_KEYS` to recursively redact `phone`, `phonenumber`, `phone_number`, `email`, `ipaddress`, `ip_address`, `cookie`, `apikey`, `api_key`, `authkey`, `x-api-key`, `redis_url`, `database_url`, `entitlement_signing_private_key`, and `signature`.

---

## 4. Verification Evidence & Status

| Check | Status | Evidence |
|---|---|---|
| Single-use OTP, resend invalidation, concurrent TOCTOU lock, lockout, purpose binding | **PASS** | `phase1.auth.test.ts` (11/11), `p0.securityRemediation.test.ts` (5/5) |
| `POST /api/v1/auth/logout-all` revokes multiple device access & refresh tokens | **PASS** | `phase2.hardening.test.ts` (`revokedCount >= 2`, all tokens 401) |
| Account deletion revokes tokens/subscriptions/vehicles, preserves payments, blocks trial & data inheritance on re-registration | **PASS** | `phase2.hardening.test.ts` + `phase1.auth.test.ts` |
| Refresh-token rotation, replay detection, admin constant-time lockout, RBAC | **PASS** | `phase6.e2e.security.perf.test.ts` (7/7), `phase5.admin.test.ts` (5/5) |
| Structured logger PII & credential redaction (`redactSensitiveMeta`) | **PASS** | `phase2.hardening.test.ts` (flat & nested keys verified) |
| Live SMS OTP delivery (MSG91 / Twilio / Supabase Phone Auth) | **BLOCKED** | No live SMS provider API credentials configured in local environment |

---

## 5. Security Implications

- Account deletion preserves legally required payment/refund audit trails while guaranteeing zero token reuse, zero cross-identity vehicle leakage, and zero free-trial reset abuse.
- No production secrets, OTP values, phone numbers, emails, or database/Redis URLs are emitted to structured logs.
