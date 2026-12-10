# RIDEASSIST — SECURITY & PRODUCTION READINESS AUDIT

**Audit Date:** 2026-12-10  
**Baseline Commit:** `f0619a5`  
**Security Posture Score:** **46 / 100**  
**Production Readiness Score:** **32 / 100**  
**Release Recommendation:** **DO NOT RELEASE (`DEVELOPMENT INCOMPLETE`)**

---

## 1. Executive Security & Readiness Summary

RideAssist incorporates several strong engineering practices rarely seen in early prototypes:
- Hardware-backed **AndroidKeyStore AES-256-GCM** encrypted token vault ([RideAssistSecureKeyManager.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistSecureKeyManager.kt)).
- **`scrypt`** admin password hashing with 16-byte random salt + `crypto.timingSafeEqual` ([crypto.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/utils/crypto.ts#L59-L77)).
- **Stateful JWT session verification** with immediate revocation on logout/suspension/deletion and refresh-token reuse detection ([middleware/auth.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/middleware/auth.ts#L44-L77), [authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L518-L533)).
- **100% parameterized SQL** queries (zero SQL injection vectors found).
- **HttpOnly `SameSite=Lax` refresh cookies** + memory-only access tokens in Admin Dashboard (zero JWTs in `localStorage`/`sessionStorage`; zero `dangerouslySetInnerHTML`).
- **Timing-safe HMAC-SHA256** verification on Razorpay payment & raw-body webhooks + server-to-server `payments.fetch()` verification.
- **Zero AccessibilityService abuse** and release-signing guard in Gradle.

**However, critical security and reliability flaws render the current build unsafe for production or public beta:**

| Severity | Count | Key Themes |
|---|---:|---|
| **CRITICAL** | **3** | Infinite local free-trial & unsigned native entitlement bypass; PostgreSQL RLS superuser bypass & zero real-DB RLS testing; Android API 24–25 crash (`java.time.Instant`) |
| **HIGH** | **7** | Android FGS crash paths (`stopSelf` before `startForeground`, background `startService`); OTP TOCTOU & stale-OTP reuse; payment/webhook/refund races & multi-partial refund bypass; admin brute-force lockout missing + email timing leak; admin self-deletion via driver endpoint; subscription paywall bypasses; production-exposed editable HTTP API URL |
| **MEDIUM** | **11** | In-memory rate limits only; ProGuard wildcard `-keep` disabling obfuscation; no TLS cert pinning; refresh-token concurrent race; `OTP_MODE=supabase` lockout bypass; phone enumeration; malformed UUID / `NaN` 500s; zero admin audit logs; `006` RLS role scope mismatch; admin OOM full-table scans; `devOtp` not `__DEV__`-gated |
| **LOW** | **9** | Missing graceful shutdown; `/health` ignores DB; migration runner overwrites admin platform edits; PII redaction gaps in logger; exported `BootReceiver` local DoS; hardcoded 30d refresh TTL; payment idempotency stale replay; CSRF header unverified on `/auth/refresh`; missing CSP meta tag |

---

## 2. Vulnerability Register (Evidence-Backed)

### CRITICAL Severity

#### [C-1] Infinite Client-Side Free Trial & Unsigned Native Entitlement Bypass
- **Location:** [useAppStore.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L162-L191), [L410-L416](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L410-L416), [RideAssistNative.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/android/RideAssistNative.ts#L156-L168), [RideAssistModule.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistModule.kt#L316-L332), [RideAssistConfigStore.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistConfigStore.kt#L144-L169).
- **Impact:** Complete monetization bypass. Every unauthenticated app launch generates a brand-new 24-hour `direct-trial` (`hasAccess: true`, `signature: 'direct_companion_session'`). Even after restoring login, `RideAssistNative.syncEntitlementLease()` strips the backend signature and `RideAssistModule.kt` blindly signs client-supplied `hasAccess` / unbounded `remainingSeconds` with the device's own Keystore HMAC.
- **Remediation:** Delete `buildDirectCompanionSubscription()`; require authenticated session; switch backend entitlement signing from symmetric HMAC to asymmetric Ed25519/ECDSA P-256 and verify the server signature in Kotlin using an embedded public key with strict grace-window caps.

#### [C-2] PostgreSQL RLS Silent Superuser Bypass & Zero Real-Database Verification
- **Location:** [database.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/config/database.ts#L61-L138), [env.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/config/env.ts#L140-L148), [002_rls_policies.sql](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/migrations/002_rls_policies.sql), [006_rls_driver_vehicles.sql](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/migrations/006_rls_driver_vehicles.sql).
- **Impact:** Default `DATABASE_URL` uses superuser `postgres`, which bypasses even `FORCE ROW LEVEL SECURITY` whenever `DB_ENFORCE_RLS=false` (default in dev, permitted in staging) or when queries execute without an `AsyncLocalStorage` context. Furthermore, `pg-mem` skips both `002` and `006`, so **zero RLS policies or triggers (`guard_users_privileged_columns`) have ever been verified in tests**.
- **Remediation:** Connect via a dedicated non-superuser `NOBYPASSRLS` Postgres role; require `DB_ENFORCE_RLS=true` in staging and production; always set anonymous role context when `ctx` is absent; run CI tests against real PostgreSQL 15+.

#### [C-3] Guaranteed Android 7.0–7.1 Crash on Ride Notification Receipt
- **Location:** [RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L100), [android/build.gradle](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/build.gradle#L4).
- **Impact:** Calls `java.time.Instant.ofEpochMilli(now)` (API 26+) while `minSdkVersion = 24` with no core library desugaring — crashes the notification service with `NoClassDefFoundError` on every Android 7.0/7.1 device.
- **Remediation:** Use `SimpleDateFormat` (UTC, `Locale.US`) or enable `coreLibraryDesugaringEnabled = true`.

---

### HIGH Severity

#### [H-1] Android 8–15+ Foreground Service Crash Paths
- **Location:** [RideAssistForegroundService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistForegroundService.kt#L94-L112), [RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L120-L129).
- **Impact:** Calling `stopSelf()` before `startForeground()` after `ContextCompat.startForegroundService()` triggers `ForegroundServiceDidNotStartInTimeException`; unguarded `startService(updateIntent)` from background listener throws `IllegalStateException` during teardown races.
- **Remediation:** Always call `startForegroundSafely()` before early-exit `stopSelf()`; replace background `startService()` updates with a safe in-process callback/broadcast.

#### [H-2] OTP Verification TOCTOU Race & Stale-OTP Reuse
- **Location:** [authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L255-L264), [L303-L373](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L303-L373).
- **Impact:** Parallel `/auth/verify-otp` requests race on `attempts` increment (bypassing 5-attempt lockout) and can consume the same OTP twice; requesting a new OTP does not invalidate older unconsumed OTPs, allowing older OTPs to reactivate after the newer one is consumed; locking one `purpose` does not block an unconsumed OTP for the other `purpose`.
- **Remediation:** Invalidate prior unconsumed OTPs on `requestOtp`, check phone-wide lockout in `verifyOtp`, and execute OTP verification inside a transaction with `SELECT ... FOR UPDATE`.

#### [H-3] Payment/Webhook/Refund Concurrency Races & Multi-Partial-Refund Revocation Bypass
- **Location:** [paymentService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/paymentService.ts#L314-L353), [L395-L452](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/paymentService.ts#L395-L452), [L514-L527](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/paymentService.ts#L514-L527), [L612-L653](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/paymentService.ts#L612-L653).
- **Impact:** Missing `SELECT ... FOR UPDATE` allows `/payments/verify` and `payment.captured` webhook to race; double-clicking admin refund can trigger duplicate Razorpay refunds; `refund.processed` webhook uses `Math.max(tx.refunded_amount_paise, refundAmt)` instead of summing distinct refunds, so two 50% partial refunds never trigger full-refund subscription revocation; webhook dedupe `SELECT`+`INSERT` raises 409 under concurrent delivery instead of 200 idempotent OK.
- **Remediation:** Row-lock `payment_transactions`, use `INSERT ... ON CONFLICT DO NOTHING` on `razorpay_webhook_events`, persist individual refund rows or fetch authoritative `amount_refunded` from Razorpay, and handle `payment.dispute.*`/`refund.failed` events.

#### [H-4] Missing Admin Login Lockout & Timing-Based Email Enumeration
- **Location:** [authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L585-L637).
- **Impact:** Distributed credential stuffing against admin accounts faces no per-account lockout (only IP-based in-memory 20/10m rate limit), and skipping `scrypt` for unknown emails leaks valid admin addresses via timing side-channel.
- **Remediation:** Add DB-persisted per-account failed-attempt lockout and constant-time dummy `scrypt` verification for unknown emails.

#### [H-5] Admin Self-Deletion via Unscoped Driver Account Deletion Endpoint
- **Location:** [authRoutes.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/routes/authRoutes.ts#L31), [authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L816-L831).
- **Impact:** Any authenticated `admin` or `super_admin` can call `DELETE /api/v1/auth/account` and soft-delete themselves (even the sole `super_admin`), bypassing `SELF_SUSPEND_FORBIDDEN`.
- **Remediation:** Add `requireRole('driver')` middleware to `DELETE /auth/account` and `AND role = 'driver'` in SQL.

#### [H-6] Backend Subscription Paywall Bypasses
- **Location:** [middleware/subscription.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/middleware/subscription.ts#L53-L67), [authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L770-L800).
- **Impact:** Expired/unsubscribed drivers can still mutate `fareComparisonMethod`, `notificationDelaySeconds`, `locationFilterEnabled`, `fromLocation`, `toLocation`, `filterConfigured` via `PATCH /rides/preferences` and toggle enabled platforms via `PUT /auth/profile`.
- **Remediation:** Gate all filter fields in `requireActiveSubscriptionForPremiumPreferences` and enforce active subscription before modifying `user_platform_preferences` in `upsertDriverProfile`.

#### [H-7] Production-Exposed Editable API Server URL in Mobile Settings
- **Location:** [SettingsScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/settings/SettingsScreen.tsx#L97-L123), [api.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/services/api.ts#L45-L66).
- **Impact:** Not gated by `__DEV__`; allows any user or social-engineering attacker on a release APK to redirect API traffic (including Bearer JWTs and OTPs) to an arbitrary `http://` or attacker-controlled server.
- **Remediation:** Hide endpoint override behind `__DEV__` and ignore AsyncStorage `API_BASE_URL` in release builds.

---

### MEDIUM Severity

1. **[M-1] In-Memory Rate Limiting Only** ([rateLimit.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/middleware/rateLimit.ts#L6-L47)): Resets on deploy/restart and fails across horizontal instances; `/rides/notifications`, `/support/tickets`, `/vehicles`, `/admin/*` lack dedicated route limits.
2. **[M-2] ProGuard Disables Obfuscation & Shrinking for All App Code** ([proguard-rules.pro](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/proguard-rules.pro#L7)): `-keep class com.rideassist.app.** { *; }` exposes full unobfuscated Kotlin business logic in release builds.
3. **[M-3] No TLS Certificate Pinning** ([network_security_config.xml](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/res/xml/network_security_config.xml)): Release build blocks cleartext but defines no `<pin-set>`.
4. **[M-4] Refresh Token Concurrent Rotation Race** ([authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L492-L563)): Missing `SELECT ... FOR UPDATE` lets simultaneous refresh calls spawn duplicate active sessions.
5. **[M-5] `OTP_MODE=supabase` Bypasses Local Lockout & Leaks Orphaned Rows** ([authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L255-L300)).
6. **[M-6] Unauthenticated Phone / Account-Role Enumeration** ([authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L203-L214), [L271](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L271)): `POST /auth/request-otp` discloses `isExistingDriver`, `ADMIN_OTP_FORBIDDEN`, and `ACCOUNT_SUSPENDED`.
7. **[M-7] Unhandled Invalid UUIDs (`22P02`) & `NaN` Pagination Cause HTTP 500s** ([errorHandler.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/middleware/errorHandler.ts#L32-L61), controllers).
8. **[M-8] Zero Admin Audit Trail** ([adminService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/adminService.ts)): Financial refunds, suspensions, subscription extensions, and admin-user creations are not recorded in an immutable audit log.
9. **[M-9] `006_rls_driver_vehicles.sql` Role Scope Mismatch** ([006_rls_driver_vehicles.sql](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/migrations/006_rls_driver_vehicles.sql#L10-L28)): Policies target `TO rideassist_app` only and omit `rideassist_is_admin()` on INSERT.
10. **[M-10] Admin Unbounded Full-Table Scans (OOM / DoS Risk)** ([adminService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/adminService.ts#L31-L351), [L575-L655](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/adminService.ts#L575-L655)).
11. **[M-11] `devOtp` Auto-Fill/Display Not Gated by `__DEV__`** ([OtpVerificationScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/auth/OtpVerificationScreen.tsx#L18-L83)) & Keystore `signPayload()` Uncaught Exception Risk ([RideAssistSecureKeyManager.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistSecureKeyManager.kt#L62-L67)).

---

### LOW Severity

1. **[L-1] Missing Graceful Shutdown (`SIGTERM`/`SIGINT`)** ([backend/src/index.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/index.ts)).
2. **[L-2] `/health` Endpoint Does Not Verify Database Connectivity** ([backend/src/app.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/app.ts#L63-L71)).
3. **[L-3] Migration Runner Re-Executes All SQL Files & Overwrites Admin Platform Edits** ([database.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/config/database.ts#L119-L159), [003_seed_data.sql](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/migrations/003_seed_data.sql#L58-L64)).
4. **[L-4] Logger Redaction Misses PII & Secondary Secret Keys** (`phoneNumber`, `email`, `ipAddress`, `cookie`, `apikey`, `authkey`) ([logger.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/utils/logger.ts#L1-L37)).
5. **[L-5] `RideAssistBootReceiver` Exported Without Sender Permission** ([AndroidManifest.xml](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/AndroidManifest.xml#L93-L101)) — local third-party app can reset assistant flags.
6. **[L-6] Hardcoded 30-Day Refresh Session TTL Ignores `env.JWT_REFRESH_TTL`** ([authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts#L27), [cookies.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/utils/cookies.ts#L5)).
7. **[L-7] Payment Idempotency Key Returns Stale Failed/Captured or Wrong-Plan Orders** ([paymentService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/paymentService.ts#L70-L104)).
8. **[L-8] Unchecked `X-Requested-With` / `Origin` on `POST /auth/refresh`** ([authController.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/controllers/authController.ts#L54-L82)) — same-site sibling subdomain rotation DoS.
9. **[L-9] Missing CSP Header/Meta in Admin Dashboard `index.html` & Exposed `VITE_API_BASE_URL` in Settings Footer** ([index.html](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/admin-dashboard/index.html), [SettingsPage.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/admin-dashboard/src/pages/SettingsPage.tsx#L259)).

---

## 3. Dependency & Supply-Chain Snapshot

| Subsystem | Key Dependencies Audited | Notes |
|---|---|---|
| **Mobile (`package.json`)** | `react-native@0.76.6`, `react@18.3.1`, `@react-navigation/*@6.x`, `zustand@^5.0.3`, `async-storage@2.1.0`, `react-native-svg@15.9.0` | Minimal, clean dependency tree; **missing** `react-native-config` (despite `.env.example`), **missing** `@react-native-firebase/messaging` (despite `fcm_token` schema). Run `npm audit` in CI before release. |
| **Android (`build.gradle`)** | `com.razorpay:checkout:1.6.40`, `compileSdk 35`, `targetSdk 35`, `minSdk 24`, Kotlin `1.9.24`, Gradle `8.10.2` | Clean; `minSdk 24` incompatible with `java.time.Instant` without `coreLibraryDesugaringEnabled`. |
| **Backend (`backend/package.json`)** | `express@4.21.2`, `pg@8.13.3`, `helmet@8.0.0`, `jsonwebtoken@9.0.2`, `razorpay@2.9.8`, `zod@4.6.7`, `@supabase/supabase-js@2.49.1` | Clean, modern versions; **missing** `rate-limit-redis` / `ioredis` for distributed rate limiting; **missing** `firebase-admin` for FCM. |
| **Admin (`admin-dashboard/package.json`)** | `react@18.3.1`, `vite@6.2.6`, `axios@1.8.4`, `recharts@2.15.3`, `react-router-dom@7.18.7`, `zod@4.3.6`, `tailwindcss@3.4.17` | Clean; note `zod` v4 emits minor Rollup `@__PURE__` warnings during Vite production build. |

---

## 4. Production Readiness Checklist (Go / No-Go Gate)

| Readiness Gate | Status | Evidence / Blocker |
|---|---|---|
| **Authentication & Session Integrity** | **FAIL** | Login/OTP bypassed (`initialRouteName="MainTabs"`); 6 auth screens unreachable; logout/delete unwired. |
| **Revenue & Entitlement Integrity** | **FAIL** | Infinite local 24h free trial on every restart; native ignores backend lease signature; paywall gaps. |
| **Database & RLS Isolation** | **FAIL** | Never run against real PostgreSQL/Supabase; RLS skipped in tests; superuser bypass risk when `DB_ENFORCE_RLS=false`. |
| **Payment Gateway (Razorpay)** | **FAIL** | Official SDKs wired, but zero live sandbox/prod verification; concurrency & partial-refund bugs unfixed. |
| **SMS OTP Delivery** | **FAIL** | Only `OTP_MODE=dev` tested; no live MSG91/Twilio DLT template verified. |
| **Core Partner Ride Detection (6 Apps)** | **FAIL** | Porter missing; 0/5 platforms have `notification_format_verified = TRUE`; reversed-route matching bug; no route extraction. |
| **Android Stability & Compatibility** | **FAIL** | API 24–25 `Instant` crash; FGS early `stopSelf` crash; background `startService` race; overlay Turn-OFF kill bug; GPS permission race. |
| **Android Release Signing & Play Policy** | **PARTIAL** | Release signing guard & zero-Accessibility compliance are strong; upload keystore not provisioned; ProGuard obfuscation disabled; prominent disclosure for `NotificationListenerService` needs Play Console review. |
| **Admin Operations & Observability** | **PARTIAL** | Real API wiring & RBAC solid; missing audit logs, graceful shutdown, DB healthcheck, Redis rate limits, APM/error tracking (Sentry), and SQL-level analytics scalability. |
| **Automated & Real-Device Testing** | **FAIL** | 57/57 unit/hermetic tests pass, but 0 real DB, 0 live Razorpay, 0 live SMS, 0 mobile render/API, 0 Android service tests, and v1.2.0 APK untested on physical device. |

**Final Production Readiness Verdict: `DEVELOPMENT INCOMPLETE` — Not ready for real-world driver beta or production release until all P0 items (P0-1 through P0-6) and core P1 items (P1-1 through P1-5) are resolved and verified on live infrastructure and physical Android handsets.**
