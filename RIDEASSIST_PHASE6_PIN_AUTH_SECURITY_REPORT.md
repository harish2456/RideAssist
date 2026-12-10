# RIDEASSIST — PHASE 6 PIN AUTH SECURITY REPORT

**Status:** `PASS` (With Targeted Account-Deletion Scrubbing Fix Applied & Verified)  
**Scope:** Commit `984f31d` + Migration `017_pin_auth.sql` + `backend/src/services/authService.ts`

---

## 1. Security Audit Findings

| Control | Implementation & Verification | Status |
| --- | --- | --- |
| PIN Storage & Hashing | `hashPassword(pin)` uses `crypto.scrypt` with unique 16-byte random salt (`salt$derivedKey`); zero plaintext PINs stored | **PASS** |
| Server-Side Verification & Timing | `verifyPassword()` uses `crypto.timingSafeEqual`; unknown accounts execute `getDummyPasswordHash()` scrypt verification | **PASS** |
| Rate Limiting & Lockout (4-Digit Entropy Mitigation) | `authRateLimiter` on `/register` and `/login` + per-account `pin_failed_attempts` (`5` wrong attempts -> `15`-minute `PIN_ACCOUNT_LOCKED` `429`) serialized via `withKeyLock('pin:' + phoneNumber)` | **PASS** |
| Admin / Driver Isolation | Admin accounts rejected with `403 ADMIN_PIN_FORBIDDEN` on `/login` and `/register` | **PASS** |
| Session & Refresh Security | `user_sessions` stores HMAC-SHA256 refresh hashes; `logout` / `logout-all` revoke active sessions | **PASS** |
| **Defect Fixed in Phase 6:** Account Deletion PIN Cleanup | `deleteDriverAccount()` previously cleared `phone_number`, `email`, and `fcm_token`, but left `pin_hash` intact. Fixed in `authService.ts` to set `pin_hash = NULL, pin_failed_attempts = 0, pin_locked_until = NULL`, and verified in `phase1.auth.test.ts` | **PASS (Fixed)** |
| Residual Entropy Risk Disclosure | A 4-digit PIN (`10^4` space) relies heavily on `authRateLimiter` + Redis multi-instance rate limiting in production; Redis (`REDIS_URL`) is therefore mandatory in staging/production | **DOCUMENTED** |
