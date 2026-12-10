# RIDEASSIST — MISSING FEATURES & PRIORITIZED IMPROVEMENT ROADMAP

**Audit Date:** 2026-12-10  
**Baseline Commit:** `f0619a5`  
**Note:** Per audit instructions, **zero code changes have been started**. This roadmap is ready for review and explicit user approval before any implementation begins.

---

## Priority Classification Legend

- **P0 — Critical Functionality, Crash & Security Blockers:** Must be fixed before **any** real-world driver beta or production release.
- **P1 — Essential Core Application Features:** Required for the core RideAssist experience to work end-to-end across all 6 platforms and live payments.
- **P2 — Important Usability, Reliability & Operational Improvements:** Needed for scale, observability, admin completeness, and smooth daily driving UX.
- **P3 — Optional Enhancements & Future Strategic Features:** Voice TTS, ONDC BPP integration, Places autocomplete, FCM push alerts, advanced analytics.

---

## P0 — CRITICAL FUNCTIONALITY AND SECURITY BLOCKERS

### P0-1: Restore Authentication Gate & Eliminate Infinite Local Free-Trial Bypass
- **Priority:** `P0`
- **Problem:** The mobile app opens directly into `MainTabs` bypassing Login/Register/OTP, leaves 6 auth/onboarding screens completely unreachable, traps users in unauthenticated `DEFAULT_DIRECT_USER` mode (breaking Subscribe, Cancel, Edit Profile, Payment/Subscription History, Analytics with `401`), AND mints a fresh 24-hour `direct-trial` on every app restart (`hasAccess: true`).
- **Existing Implementation:** [AppNavigator.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/navigation/AppNavigator.tsx#L134) (`initialRouteName="MainTabs"`), [SplashScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/onboarding/SplashScreen.tsx#L22-L28), [useAppStore.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L69-L82), [L162-L191](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L162-L191), [L348-L428](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L348-L428), [L1121-L1136](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L1121-L1136).
- **Required Change:**
  1. Restore `initialRouteName="Splash"` and gate `MainTabs` strictly behind an authenticated session (`user !== null && hasAuthToken()`).
  2. Route unauthenticated users through `Onboarding` (first launch) → `Welcome` → `Login` / `Register` → `OtpVerification` → `DriverProfileSetup` (if `!profileCompleted`) → `MainTabs`.
  3. Delete `DEFAULT_DIRECT_USER` and `buildDirectCompanionSubscription()` completely (never mint local free trials).
  4. Wire `logout()` and `deleteAccount()` buttons in `ProfileScreen`/`SettingsScreen` with confirmation dialogs and navigation reset to `Welcome`/`Login`.
- **Relevant Files:** `src/navigation/AppNavigator.tsx`, `src/screens/onboarding/SplashScreen.tsx`, `src/store/useAppStore.ts`, `src/screens/profile/ProfileScreen.tsx`, `src/screens/settings/SettingsScreen.tsx`.
- **Backend Changes:** None (auth endpoints already exist; verify `POST /auth/request-otp`, `POST /auth/verify-otp`).
- **Database Changes:** None.
- **Android Native Changes:** Clear native entitlement lease on logout/session expiry.
- **Testing Requirements:** Jest navigation flow tests verifying unauthenticated users land on Login/Welcome, cannot activate assistant without verified session, and logout clears Keystore vault + resets navigation.
- **Dependencies:** Working backend API URL + SMS OTP provider (`P1-3`).

---

### P0-2: Cryptographic Server-Signed Entitlement Verification in Android Native (Asymmetric Ed25519 / RS256)
- **Priority:** `P0`
- **Problem:** `RideAssistModule.syncEntitlementLease()` accepts raw JS booleans/numbers (`hasAccess`, `remainingSeconds`, `maxOfflineGraceSeconds`), discards the server `signature`, and self-signs them locally with the device Keystore HMAC. Any client tamper or MITM grants permanent free native assistant access.
- **Existing Implementation:** [subscriptionService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/subscriptionService.ts#L47-L110) (symmetric HMAC), [RideAssistNative.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/android/RideAssistNative.ts#L156-L168), [RideAssistModule.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistModule.kt#L316-L332), [RideAssistConfigStore.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistConfigStore.kt#L144-L238).
- **Required Change:**
  1. Sign entitlement leases on the backend with an **asymmetric private key** (Ed25519 or ECDSA P-256) including `version`, `userId`, `subscriptionId`, `planCode`, `status`, `hasAccess`, `issuedAtMs`, `expiresAtMs`, `remainingSeconds`, `maxOfflineGraceSeconds`.
  2. Embed ONLY the **public verification key** in Kotlin (`RideAssistSecureKeyManager.kt`).
  3. Pass the full signed lease JSON + server signature from JS to `RideAssistModule.syncEntitlementLease()`, verify the asymmetric server signature in Kotlin BEFORE persisting, enforce strict upper bounds on `maxOfflineGraceSeconds` (e.g., `<= 7200s`), and reject invalid/unsigned leases.
  4. Wrap `RideAssistSecureKeyManager.signPayload()` in `try/catch` to prevent Keystore crashes.
- **Relevant Files:** `backend/src/services/subscriptionService.ts`, `backend/src/config/env.ts`, `src/android/RideAssistNative.ts`, `android/app/src/main/java/com/rideassist/app/RideAssistModule.kt`, `RideAssistConfigStore.kt`, `RideAssistSecureKeyManager.kt`.
- **Backend Changes:** Add `ENTITLEMENT_SIGNING_PRIVATE_KEY` (ECDSA/Ed25519) in `env.ts`; update `signEntitlementLease()` and `verifySignedEntitlementLease()`.
- **Database Changes:** None.
- **Android Native Changes:** Verify asymmetric server signature in Kotlin before storing monotonic lease snapshot.
- **Testing Requirements:** Backend Vitest + Kotlin JUnit tests verifying valid server-signed lease passes, forged/unsigned/tampered/over-grace lease is rejected.
- **Dependencies:** `P0-1`.

---

### P0-3: Fix Critical Android Native Crash Paths (API 24–25 `Instant`, FGS Early `stopSelf`, Background `startService`)
- **Priority:** `P0`
- **Problem:** Three guaranteed/race runtime crash bugs exist in Kotlin:
  1. `RideNotificationListenerService.kt:100` calls `java.time.Instant.ofEpochMilli(now)` (API 26+) on `minSdkVersion = 24` without desugaring → `NoClassDefFoundError` crash on Android 7.0/7.1.
  2. `RideAssistForegroundService.kt:97-110` returns `stopSelf()` BEFORE calling `startForeground()` after `ContextCompat.startForegroundService()` → `ForegroundServiceDidNotStartInTimeException` on Android 8–15+.
  3. `RideNotificationListenerService.kt:128` calls `startService(updateIntent)` from background without `try/catch` gated only on static `isRunning` → `IllegalStateException` race on Android 8+.
- **Existing Implementation:** [RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L100), [L120-L129](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L120-L129), [RideAssistForegroundService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistForegroundService.kt#L94-L113).
- **Required Change:**
  1. Replace `java.time.Instant.ofEpochMilli(now).toString()` with `SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)` with UTC timezone (or enable `coreLibraryDesugaringEnabled = true` in `android/app/build.gradle`).
  2. Always invoke `startForegroundSafely()` immediately on entry to `onStartCommand()` (when started via `startForegroundService`) before checking permission/entitlement and calling `stopForeground(STOP_FOREGROUND_REMOVE); stopSelf()`.
  3. Replace background `startService(updateIntent)` in `RideNotificationListenerService` with an in-process safe listener callback / `LocalBroadcast` / bounded `WeakReference` to the active `RideAssistForegroundService` instance wrapped in `try/catch`.
- **Relevant Files:** `RideNotificationListenerService.kt`, `RideAssistForegroundService.kt`, `android/app/build.gradle`.
- **Backend / Database Changes:** None.
- **Android Native Changes:** Listed above.
- **Testing Requirements:** Kotlin unit tests + Android Robolectric/emulator tests on API 24, API 34, and API 35/36 exercising notification receipt and revoked-permission overlay start.
- **Dependencies:** None.

---

### P0-4: Fix Reversed-Route Matching Bug & Implement Real Structured Pickup/Destination Extraction
- **Priority:** `P0`
- **Problem:** `RideNotificationListenerService.kt:78-79` hardcodes `pickupInfo = null, dropInfo = null`. Across Kotlin, JS, and Backend, `evaluateRouteMatch()` never splits `rawText` on `to`/`→`/`->` and searches the entire raw text for both `from` and `to`, causing **reversed trips** (`"Electronic City to Majestic"`) to falsely match `From: Majestic → To: Electronic City`. Also `< 3`-char token stripping turns `"MG Road"` into `"road"`.
- **Existing Implementation:** [RideAssistFareParser.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistFareParser.kt#L99-L158), [RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L74-L118), [src/utils/fareFilter.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/utils/fareFilter.ts#L62-L98), [backend/src/utils/fareFilter.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/utils/fareFilter.ts#L243-L312).
- **Required Change:**
  1. Implement `extractRouteInfo(title, text)` in Kotlin & Backend parsing labeled formats (`Pickup: ... / Drop: ...`, `From: ... To: ...`), delimiter splits (`→`, `->`, `\bto\b`), and multi-line layouts into structured `(pickupInfo, dropInfo)`.
  2. Update `evaluateRouteMatch()` in all 3 layers to match `fromLocation` strictly against the pickup segment (pre-delimiter) and `toLocation` strictly against the destination segment (post-delimiter).
  3. Preserve 2-char alphanumeric tokens (`MG`, `JP`, `BTM`, `HSR`, `K R`) while filtering stop-words (`to`, `in`, `at`, `of`, `on`).
  4. Pass extracted `pickupInfo` and `dropInfo` into `RideAssistEventBus`, `RideAssistAlertNotifier`, and `RideAssistForegroundService`.
- **Relevant Files:** `RideAssistFareParser.kt`, `RideNotificationListenerService.kt`, `src/utils/fareFilter.ts`, `backend/src/utils/fareFilter.ts`.
- **Backend / Database Changes:** Update `backend/src/utils/fareFilter.ts`; no schema change required (`pickup_info`, `drop_info` columns already exist).
- **Android Native Changes:** Add `extractRouteInfo()` and fix `evaluateRouteMatch()`.
- **Testing Requirements:** Unit tests in Kotlin, Jest, and Vitest explicitly asserting `"Electronic City to Majestic"` returns `mismatch` for `From: Majestic → To: Electronic City`, `"MG Road"` does not match `"Airport Road"`, and structured pickup/drop extraction works across all delimiter patterns.
- **Dependencies:** None (later refined with live notification fixtures in `P1-1`).

---

### P0-5: Fix Backend Security Vulnerabilities (OTP Race, Payment/Refund Races, Admin Lockout, Self-Delete, Paywall Gaps)
- **Priority:** `P0`
- **Problem:** Six high-severity backend vulnerabilities exist:
  1. OTP TOCTOU race & stale-OTP reuse (`authService.ts:255-264, 303-373`).
  2. Payment verify vs webhook race + duplicate admin refund race + multi-partial refund webhook `Math.max` bug (`paymentService.ts:314-353, 395-452, 514-527, 612-653`).
  3. No per-account lockout & timing enumeration on `POST /auth/admin-login` (`authService.ts:585-637`).
  4. `DELETE /auth/account` allows `admin`/`super_admin` self-deletion (`authRoutes.ts:31`).
  5. Paywall bypasses: expired users can modify `fareComparisonMethod`/`delay`/`location` on `PATCH /rides/preferences` and toggle platforms via `PUT /auth/profile` (`subscription.ts:59-62`, `authService.ts:770-800`).
  6. Refresh token concurrent rotation race (`authService.ts:492-563`).
- **Existing Implementation:** [authService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/authService.ts), [paymentService.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/paymentService.ts), [subscription.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/middleware/subscription.ts), [authRoutes.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/routes/authRoutes.ts).
- **Required Change:**
  1. On `requestOtp`: mark previous unconsumed OTPs for `(phone_number, purpose)` consumed; on `verifyOtp`: check phone-wide lockout and run inside transaction with `SELECT ... FOR UPDATE`.
  2. Add `SELECT ... FOR UPDATE` on `payment_transactions` in `verifyAndCapturePayment`, `initiateAdminRefund`, and `handleRazorpayWebhook`; use `INSERT INTO razorpay_webhook_events ... ON CONFLICT (event_id) DO NOTHING RETURNING id`; track individual refund IDs/summed refunded amounts (or fetch authoritative `amount_refunded` from Razorpay) so multi-partial refunds reaching 100% revoke subscriptions; check `status === 'created'` & `plan_code` in idempotency replay.
  3. Add DB-backed failed-login counter & lockout window for admin accounts + constant-time dummy `scrypt` check for non-existent emails.
  4. Restrict `DELETE /auth/account` with `requireRole('driver')` and `AND role = 'driver'`.
  5. Gate `fareComparisonMethod`, `notificationDelaySeconds`, `locationFilterEnabled`, `fromLocation`, `toLocation`, `filterConfigured` in `requireActiveSubscriptionForPremiumPreferences`; check active subscription before updating `user_platform_preferences` in `upsertDriverProfile`.
  6. Add `SELECT ... FOR UPDATE` on `user_sessions` in `refreshSession`.
- **Relevant Files:** `backend/src/services/authService.ts`, `paymentService.ts`, `backend/src/middleware/subscription.ts`, `backend/src/routes/authRoutes.ts`, new migration `007_security_hardening.sql`.
- **Backend Changes:** Listed above.
- **Database Changes:** Additive migration `007`: `admin_failed_login_attempts`, `admin_locked_until` on `users`; `payment_refunds` table (unique `razorpay_refund_id`) for accurate multi-partial refund summation.
- **Android Native Changes:** None.
- **Testing Requirements:** Concurrency tests (parallel `Promise.all` OTP verify, refresh rotation, payment verify + webhook), multi-partial refund revocation test, admin lockout test, admin self-delete 403 test, paywall bypass 403 tests.
- **Dependencies:** Real PostgreSQL test runner (`P0-6`) for `SELECT ... FOR UPDATE` verification.

---

### P0-6: Real PostgreSQL / Supabase RLS Hardening, Migration Idempotency & Live DB Verification
- **Priority:** `P0`
- **Problem:** All 40 backend tests run solely on `pg-mem`, skipping `002_rls_policies.sql`, `006_rls_driver_vehicles.sql`, and all PL/pgSQL triggers. `DB_ENFORCE_RLS` defaults `false` in dev and is allowed `false` in staging (allowing superuser `postgres` to bypass `FORCE ROW LEVEL SECURITY`). `006_rls_driver_vehicles.sql` scopes policies `TO rideassist_app` only and omits `rideassist_is_admin()` on INSERT. `runMigrations()` re-executes all SQL files on every run, overwriting admin platform customizations in `003_seed_data.sql`.
- **Existing Implementation:** [database.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/config/database.ts#L61-L159), [env.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/config/env.ts#L140-L151), [002_rls_policies.sql](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/migrations/002_rls_policies.sql), [006_rls_driver_vehicles.sql](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/migrations/006_rls_driver_vehicles.sql).
- **Required Change:**
  1. Require `DB_ENFORCE_RLS=true` in `staging` as well as `production`; connect using a dedicated non-superuser `NOBYPASSRLS` Postgres login role (`rideassist_api`).
  2. Enforce `SET LOCAL ROLE` even on public/anonymous queries (setting `app.current_user_role = 'anonymous'`).
  3. Update `runMigrations()` to skip versions already recorded in `schema_migrations`!
  4. Align `006_rls_driver_vehicles.sql` policy target role with `002` and add `rideassist_is_admin()` to INSERT policy; add partial unique index for single `is_primary = TRUE` per driver.
  5. Stand up a real PostgreSQL 15+ / Supabase CI test job executing all migrations (`001`–`007`) and verifying cross-driver RLS isolation & `guard_users_privileged_columns()` trigger.
- **Relevant Files:** `backend/src/config/database.ts`, `backend/src/config/env.ts`, `backend/migrations/006_rls_driver_vehicles.sql` (via new migration `007`).
- **Backend Changes:** Skip-applied migration tracking; anonymous RLS context enforcement; map PG `22P02` to HTTP 400 in `errorHandler.ts`.
- **Database Changes:** Dedicated non-superuser role + `007` RLS alignment & primary-vehicle unique index.
- **Android Native Changes:** None.
- **Testing Requirements:** Real PostgreSQL integration test proving Driver A cannot SELECT/UPDATE/DELETE Driver B's rows under `rideassist_app` role even if a SQL `WHERE` clause is omitted.
- **Dependencies:** Provisioned PostgreSQL 15+ / Supabase instance.

---

## P1 — ESSENTIAL FEATURES REQUIRED FOR THE CORE APPLICATION

### P1-1: Add Porter Partner & Capture/Verify Live Notification Formats Across All 6 Platforms
- **Priority:** `P1`
- **Problem:** Porter (`com.theporter.android.driverapp`) is completely missing across all 4 subsystems; `com.rapido.captain` is missing from JS/default enabled packages; `RideNotificationListenerService` ignores `EXTRA_SUB_TEXT`/`EXTRA_TEXT_LINES`/`tickerText`; `notification_format_verified = FALSE` on all 5 platforms; fare regexes have false positives (`"Festive offer 50% off"` → ₹50, `"Total 5 trips"` → ₹5, `"Fare -50"` → ₹50) and Kotlin/Backend promo-filter drift.
- **Existing Implementation:** [003_seed_data.sql](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/migrations/003_seed_data.sql#L3-L64), [AndroidManifest.xml](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/AndroidManifest.xml#L31-L36), [RideAssistFareParser.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistFareParser.kt#L19-L86), [RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L43-L64), [config.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/constants/config.ts#L38-L69).
- **Required Change:**
  1. Add **Porter Partner** (`slug: 'porter'`, `name: 'Porter Partner'`, `androidPackageName: 'com.theporter.android.driverapp'`) via additive migration `008_add_porter_platform.sql`, backend `KNOWN_PLATFORMS`, Kotlin `PACKAGE_MAP`, `AndroidManifest.xml` `<queries>`, mobile `SUPPORTED_PLATFORM_CATALOG`, and Admin `RideActivityPage` (load platforms dynamically from `/admin/platforms`).
  2. Make `enabledPackages` matching case-insensitive in `RideNotificationListenerService.kt` and expand platform aliases (`com.rapido.rider` + `com.rapido.captain`).
  3. Extract `EXTRA_SUB_TEXT`, `EXTRA_TEXT_LINES`, `EXTRA_SUMMARY_TEXT`, and `tickerText` in `RideNotificationListenerService.kt`.
  4. Fix fare regex false positives (`%`, `trips`, `rides`, `-` sign), fix backend `rs.` suffix regex, unify Kotlin & Backend `NON_RIDE_REGEX`, and include pickup snippet/notification key in Kotlin 30s dedupe key.
  5. Capture real Android notification payloads from active driver accounts across **Uber, Rapido, Porter, Ola, Namma Yatri, and inDrive** and build an automated fixture test suite before flipping `notification_format_verified = TRUE`.
- **Relevant Files:** `backend/migrations/008_add_porter_platform.sql`, `backend/src/utils/fareFilter.ts`, `android/app/src/main/AndroidManifest.xml`, `RideAssistFareParser.kt`, `RideNotificationListenerService.kt`, `src/constants/config.ts`, `src/store/useAppStore.ts`, `admin-dashboard/src/pages/RideActivityPage.tsx`.
- **Testing Requirements:** Corpus unit tests in Kotlin + Vitest covering real captured payloads for all 6 platforms + false-positive regression suite.
- **Dependencies:** Access to real driver test accounts / devices running all 6 partner apps.

---

### P1-2: Fix Native Overlay Stability, Turn-OFF Bug, Position Persistence & Vibration Alerts
- **Priority:** `P1`
- **Problem:** (a) Tapping `Turn OFF` inside the floating overlay triggers `AppNavigator.tsx:78-80` → `toggleAssistant(false)` → `stopFloatingAssistant()`, destroying the overlay instead of leaving it visible in OFF state; (b) overlay `(x, y)` resets to `(12dp, 180dp)` on every restart; (c) expanding near bottom clips off screen (no Y clamping); (d) `ACTION_CANCEL` & screen rotation unhandled; (e) `assistantServiceActive` is a SharedPrefs boolean rather than live `NotificationListenerService` bind state; (f) `vibrationAlertsEnabled` is ignored by `RideAssistAlertNotifier.kt`; (g) 30s watchdog continuously reallocates `GradientDrawable`s.
- **Existing Implementation:** [RideAssistForegroundService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistForegroundService.kt), [RideAssistAlertNotifier.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistAlertNotifier.kt), [AppNavigator.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/navigation/AppNavigator.tsx#L78-L85).
- **Required Change:**
  1. Track `@Volatile var isListenerConnected` in `RideNotificationListenerService` (`onListenerConnected` / `onListenerDisconnected`) and expose via `getPermissionStatus()`.
  2. Distinguish `Turn OFF monitoring` (keeps overlay open in OFF state) from `Close overlay` (`✕`).
  3. Persist `(x, y)` in `RideAssistConfigStore`; clamp both `x` and `y` in `clampWindowInsideScreen()`; handle `MotionEvent.ACTION_CANCEL` and `onConfigurationChanged()`.
  4. Read `RideAssistConfigStore.isVibrationEnabled(context)` in `RideAssistAlertNotifier` (use separate alert channels or vibrate programmatically via `VibratorManager` when enabled).
  5. Only redraw overlay views when config/alert state actually changes.
- **Relevant Files:** `RideAssistForegroundService.kt`, `RideNotificationListenerService.kt`, `RideAssistAlertNotifier.kt`, `RideAssistConfigStore.kt`, `src/navigation/AppNavigator.tsx`, `src/store/useAppStore.ts`.
- **Testing Requirements:** Real-device testing on Android 14/15/16 (including POCO/Xiaomi HyperOS background pop-up permissions) over live partner apps.
- **Dependencies:** `P0-3`.

---

### P1-3: Provision & Verify Live Razorpay Sandbox + Production SMS OTP Gateway
- **Priority:** `P1`
- **Problem:** Razorpay Test Mode & Live Mode have never been executed end-to-end (`RAZORPAY_*` keys blank); SMS OTP runs only in `OTP_MODE=dev` returning `devOtp` in JSON; `OTP_MODE=supabase` has an orphaned-OTP / lockout-bypass bug; `OtpVerificationScreen` renders `devOtp` without `__DEV__` guard.
- **Existing Implementation:** [razorpay.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/config/razorpay.ts), [smsProvider.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/services/smsProvider.ts), [OtpVerificationScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/auth/OtpVerificationScreen.tsx#L18-L83).
- **Required Change:**
  1. Provision Razorpay Test Mode keys + webhook URL/secret in staging; execute real UPI/Card/Netbanking checkout from Android APK, verify HMAC + `payments.fetch()`, verify live webhook delivery (`payment.captured`, `payment.failed`, `refund.processed`), and test `super_admin` refund revocation.
  2. Provision MSG91 (recommended for India DLT) or Twilio credentials and verify real SMS OTP delivery; fix `OTP_MODE=supabase` lockout & orphaned row bug; gate `devOtp` UI rendering behind `__DEV__`.
  3. Fix early subscription renewal (extend `expires_at` by `duration_hours` from current `expires_at` if still active) and period-end cancellation option.
- **Relevant Files:** `backend/src/services/subscriptionService.ts`, `backend/src/services/authService.ts`, `src/screens/auth/OtpVerificationScreen.tsx`, staging/production `.env` secrets manager.
- **Testing Requirements:** Recorded live staging E2E verification run with real Razorpay Test Mode transaction IDs and real SMS receipt.
- **Dependencies:** `P0-1`, `P0-5`, `P0-6`, deployed HTTPS staging backend.

---

### P1-4: Fix GPS Location Lookup & Permission Promise Race
- **Priority:** `P1`
- **Problem:** `RideAssistModule.requestLocationPermission()` resolves `true` immediately before the user answers the Android dialog (breaking first-tap "Use Current"); `getCurrentLocationName()` only calls stale `getLastKnownLocation()` without requesting a fresh fix, blocks the RN NativeModules thread on deprecated `Geocoder.getFromLocation()`, and falls back to `"Current Location (lat, lon)"` which breaks keyword route matching.
- **Existing Implementation:** [RideAssistModule.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistModule.kt#L114-L205), [FareFilterScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/rides/FareFilterScreen.tsx#L89-L120).
- **Required Change:**
  1. Use React Native's `PermissionsAndroid.request()` (or `PermissionAwareActivity.requestPermissions()` with `PermissionListener`) so the Promise awaits the actual user grant/deny result (also fix `requestPostNotificationsPermission()`).
  2. Use `LocationManager.getCurrentLocation()` on API 30+ (or `requestSingleUpdate` on API 24–29) with 8-second timeout and staleness check (`< 5 min`) on a background executor.
  3. Run `Geocoder` asynchronously (`Geocoder.GeocodeListener` on API 33+, background thread on API 24–32); if reverse geocoding fails, show an actionable error asking the driver to enter locality name instead of inserting unmatchable lat/lon text.
- **Relevant Files:** `android/app/src/main/java/com/rideassist/app/RideAssistModule.kt`, `src/screens/rides/FareFilterScreen.tsx`.
- **Testing Requirements:** Real-device test on cold GPS cache + permission deny/grant first-tap flow.
- **Dependencies:** None.

---

### P1-5: Production Mobile Build & Release Security Hardening
- **Priority:** `P1`
- **Problem:** (a) `SettingsScreen.tsx:97-123` exposes an editable `API Server Endpoint` input in release builds (accepting arbitrary `http://`); (b) `proguard-rules.pro:7` has `-keep class com.rideassist.app.** { *; }`, disabling obfuscation for all app Kotlin code; (c) no certificate pinning; (d) no release upload keystore provisioned; (e) `RideAssistBootReceiver` is `exported="true"` without sender check; (f) unused `.env.example` misleads developers.
- **Existing Implementation:** [SettingsScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/settings/SettingsScreen.tsx#L97-L123), [proguard-rules.pro](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/proguard-rules.pro#L1-L7), [network_security_config.xml](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/res/xml/network_security_config.xml).
- **Required Change:**
  1. Gate the `API Server Endpoint` card in `SettingsScreen.tsx` strictly behind `if (__DEV__)` and ignore AsyncStorage `API_BASE_URL` overrides in release builds.
  2. Replace wildcard `-keep class com.rideassist.app.**` with narrow keep rules only for RN `@ReactMethod` bridge classes, Activities, Services, and Receivers; enable `shrinkResources true`.
  3. Add TLS `<pin-set>` (with backup pin) for `api.rideassist.in` in release `network_security_config.xml`.
  4. Provision secure Play App Signing upload keystore in CI secrets and verify signed release AAB/APK build.
- **Relevant Files:** `src/screens/settings/SettingsScreen.tsx`, `src/services/api.ts`, `android/app/proguard-rules.pro`, `android/app/build.gradle`, `android/app/src/main/res/xml/network_security_config.xml`.
- **Testing Requirements:** Release APK/AAB build verification, decompilation check (`jadx`) confirming obfuscation, HTTPS-only enforcement test.
- **Dependencies:** Production API domain (`api.rideassist.in`) TLS certificate provisioned.

---

## P2 — IMPORTANT USABILITY, RELIABILITY & OPERATIONAL IMPROVEMENTS

### P2-1: Backend Production Operations (Redis Rate Limiting, Graceful Shutdown, DB Healthcheck, Admin Audit Logs, Query Scalability)
- **Priority:** `P2`
- **Problem:** In-memory rate limits reset on restart and fail across replicas; `index.ts` lacks `SIGTERM`/`SIGINT` graceful shutdown; `/health` doesn't check PostgreSQL; admin mutations have zero audit trail; `adminService.ts` performs unbounded full-table scans in RAM (`getAdminOverview`, `listDriversForAdmin`, `listSubscriptionsForAdmin`) and truncates `listRideActivityForAdmin` at `LIMIT 1000` pre-filter; `rideService.ingestRideNotification` ignores `assistantActive`, `quietHours`, `platform.isEnabled`, and `notification_format_verified`; `driver_dismissed` fails to reset `earnings_verified`.
- **Relevant Files:** `backend/src/index.ts`, `backend/src/app.ts`, `backend/src/middleware/rateLimit.ts`, `backend/src/services/adminService.ts`, `backend/src/services/rideService.ts`, `backend/src/utils/logger.ts`, new migration `009_admin_audit_logs.sql`.
- **Backend & DB Changes:** Add `rate-limit-redis`, `SIGTERM`/`SIGINT` shutdown (`server.close()` + `pool.end()`), `/health` DB ping, `admin_audit_logs` table + `GET /api/v1/admin/audit-logs`, SQL-level `COUNT`/`SUM`/`GROUP BY`/pagination in `adminService.ts`, include `driver_vehicles` in `getDriverDetailForAdmin`, enforce `assistantActive`/`platform.isEnabled` in `rideService.ts`, redact PII (`phone`, `email`, `ipAddress`) in `logger.ts`, map PG `22P02` + validate `NaN` pagination params.
- **Testing Requirements:** Load test with 10,000+ driver rows on real PostgreSQL; audit-log verification tests.
- **Dependencies:** Redis instance, PostgreSQL 15+.

---

### P2-2: Admin Dashboard Completeness, Bug Fixes & Expanded Test Coverage
- **Priority:** `P2`
- **Problem:** Logout network failure leaves stuck auth state; `DriverDetailPage` fetches `payments` without rendering them (and omits `driver_vehicles`); `PaymentDetailPage` lacks partial-refund UI and displays wrong full-amount text for partially refunded transactions; `SubscriptionsPage` silently upgrades `trial`→`active`; `PlatformsPage` cannot edit `name`/`androidPackageName`/`integrationDisclosure`; `RideActivityPage` hardcodes 5 platforms and lacks `city` input debounce; `SettingsPage` swallows session errors and lacks "Logout all devices"; invalid `backdrop-blur-xs` class; no `support`/`viewer` RBAC roles; 7/13 pages have zero Vitest tests.
- **Relevant Files:** `admin-dashboard/src/services/adminApi.ts`, `AuthContext.tsx`, `AdminLayout.tsx`, `DriverDetailPage.tsx`, `PaymentDetailPage.tsx`, `SubscriptionsPage.tsx`, `PlatformsPage.tsx`, `RideActivityPage.tsx`, `SettingsPage.tsx`, `adminDashboard.test.tsx`.
- **Backend Changes:** Optional `support` & `viewer` roles in `users.role` CHECK + `rbac.ts`; validate `X-Requested-With` / `Origin` on `POST /auth/refresh`.
- **Testing Requirements:** Vitest tests covering all 13 pages, mutations, Axios 401 refresh deduplication, and logout error recovery.
- **Dependencies:** `P2-1` (for audit logs & driver vehicles in detail API).

---

### P2-3: Mobile UX Cleanup, Screen/API Test Suite & Android Service Tests
- **Priority:** `P2`
- **Problem:** `RideAssistantScreen.tsx` duplicates Home power button with buggy logic; `FareFilterScreen` doesn't sync overlay `-₹50/+₹50` updates while mounted; DB fare default (`200`) mismatches mobile/Kotlin (`300`); `ProfileScreen` cannot set primary vehicle; mobile has 0 screen render tests & 0 `api.ts` tests; Android has only 3 JUnit tests (0% service/bridge coverage).
- **Relevant Files:** `src/screens/rides/RideAssistantScreen.tsx`, `FareFilterScreen.tsx`, `ProfileScreen.tsx`, `src/store/useAppStore.ts`, `__tests__/`, `android/app/src/test/`.
- **Testing Requirements:** React Native Testing Library render tests for Home, FareFilter, Profile, Subscriptions, Login/OTP; `api.ts` refresh/error tests; Robolectric tests for `RideNotificationListenerService`, `RideAssistForegroundService`, and `RideAssistModule`.
- **Dependencies:** `P0-1`, `P0-3`, `P0-4`.

---

## P3 — OPTIONAL ENHANCEMENTS AND FUTURE FEATURES

### P3-1: Backend-Proxied Places Autocomplete (Google Places / Mapbox / Nominatim)
- **Priority:** `P3`
- **Problem:** `FareFilterScreen` shows a search icon on From/To inputs but has no autocomplete provider.
- **Required Change:** Add `GET /api/v1/locations/autocomplete?q=...` backend proxy (protecting API keys server-side with caching & rate limits) and wire debounced suggestion dropdown in `FareFilterScreen.tsx`.
- **Dependencies:** Google Places or Mapbox API billing account.

### P3-2: Hands-Free Voice Readout (`TextToSpeech`) & 0-Second Instant Alert Option
- **Priority:** `P3`
- **Problem:** Drivers cannot safely read small notification text while moving; mandatory `1s` minimum delay slows manual response to 10-second ride offers.
- **Required Change:** Add optional Android `TextToSpeech` voice announcement for eligible rides (`"Uber, 420 rupees"`) and allow `0` (instant) alongside `1–5` seconds.

### P3-3: Firebase Cloud Messaging (FCM) Push Notifications
- **Priority:** `P3`
- **Problem:** `users.fcm_token`, `POST /api/v1/auth/fcm-token`, and `notification_logs.channel = 'fcm_push'` exist in DB/backend, but zero Firebase SDK (`firebase-admin` / `firebase-messaging`) is integrated.
- **Required Change:** Provision Firebase project, integrate `firebase-admin` on backend for subscription expiry reminders and support ticket replies, and integrate `@react-native-firebase/messaging` on Android.

### P3-4: Official ONDC Mobility BPP Feasibility Spike (Authorized Open-Network Dispatch)
- **Priority:** `P3`
- **Problem:** Closed aggregators prohibit third-party automatic ride acceptance.
- **Required Change:** Conduct legal/compliance/technical onboarding assessment for registering RideAssist as an official **ONDC Mobility Beckn Provider Platform (BPP)** (`ONDC:TRV10`) to offer 100% authorized, API-native fare/route filtering and order confirmation on the open network.
