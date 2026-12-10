# RIDEASSIST — PHASE 7 PIN SECURITY REPORT

**Status:** `PASS` (Verified in Source, Neon PostgreSQL 18.7 & Automated Tests)

---

## 1. Controls Verified

- **Hashing & Salts:** `crypto.scrypt` with unique 16-byte random salt per PIN (`hashPassword` / `verifyPassword` using `crypto.timingSafeEqual`).
- **Brute-Force Protection:** `authRateLimiter` on `POST /api/v1/auth/register` and `POST /api/v1/auth/login` + per-account `pin_failed_attempts` (`5` failed attempts -> `15`-minute `429 PIN_ACCOUNT_LOCKED`), serialized by `withKeyLock('pin:' + phoneNumber)`.
- **Unknown-Account Protection:** Constant-time `getDummyPasswordHash()` scrypt verification on missing accounts before returning `401 INVALID_CREDENTIALS`.
- **Session Lifecycle & Account Deletion:** `logout` / `logout-all` revoke active sessions; `deleteDriverAccount()` scrubs `pin_hash = NULL`, `pin_failed_attempts = 0`, `pin_locked_until = NULL`, `phone_number`, `email`, `fcm_token`, route areas, decision events, and delivery logs (regression-tested in `phase1.auth.test.ts`).
- **Zero Plaintext PINs:** PINs are never logged or stored in plaintext.
