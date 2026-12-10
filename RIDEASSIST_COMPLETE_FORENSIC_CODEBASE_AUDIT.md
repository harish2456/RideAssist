# RIDEASSIST — COMPLETE INDEPENDENT FORENSIC CODEBASE AUDIT

**Audit Date:** 2026-12-10  
**Workspace Audited:** `C:\Users\harim\OneDrive\Desktop\Rideassist`  
**Git Baseline Verified:** Branch `master` at commit `f0619a5` (clean working tree; zero source code, dependency, or APK modifications performed)  
**APK Inspected (Untouched):** `RideAssist-debug.apk` (`40,803,580` bytes, `versionCode=3`, `versionName=1.2.0`, SHA-256 `4733E479B09A607C38E2A7F6D35C69B7725D595E53D48DCBB5BBB0AD822E56F0`)  
**Audit Type:** Complete Independent Forensic Read-Only Audit (source code, SQL migrations, Kotlin native services, Express backend, React Admin Dashboard, automated test execution, and prior-report fact-checking)

---

## 1. Executive Audit Verdict

**Final Verdict: `DEVELOPMENT INCOMPLETE`**

RideAssist is a well-structured multi-tier codebase (React Native `0.76.6` + Android Kotlin native bridge + Node/Express/TypeScript backend + PostgreSQL/Supabase 6-migration schema + React/Vite Admin Dashboard) with strong security primitives in isolation (AndroidKeyStore AES-256-GCM token vault, `scrypt` password hashing, stateful JWT revocation, timing-safe Razorpay HMAC verification, official Razorpay Android & Node SDKs, parameterized SQL, and HttpOnly admin refresh cookies).

However, **independent source-code verification reveals critical architectural regressions, disconnected flows, unverified external dependencies, and zero implementation of automatic ride acceptance**:

1. **Authentication & Onboarding Completely Bypassed (`P0`)**: [AppNavigator.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/navigation/AppNavigator.tsx#L134) hardcodes `initialRouteName="MainTabs"`. Six auth/onboarding screens (`Splash`, `Welcome`, `Onboarding`, `Login`, `Register`, `OtpVerification`) are **100% unreachable** from any UI button in the app.
2. **Infinite Client-Side Free Trial & Unsigned Native Entitlement Bypass (`P0`)**: Because drivers launch unauthenticated, [useAppStore.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L162-L191) mints a fresh 24-hour `direct-trial` on **every app restart** (`signature: 'direct_companion_session'`), and [RideAssistModule.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistModule.kt#L316-L332) blindly re-signs JS-supplied booleans using the local device Keystore HMAC without verifying any server signature.
3. **Broken Authenticated Features in Default App (`P0`)**: Because users can never sign in, `Subscribe ₹199`/`₹1,999`, `Cancel Subscription`, `Edit Driver Details`, `Payment History`, `Subscription History`, `Help & Support` backend persistence, and `Analytics` fail with `401 Unauthorized` or remain permanently empty.
4. **Automatic Ride Acceptance Is 0% Implemented (`BLOCKED BY EXTERNAL PLATFORM`)**: Explicitly prohibited in Kotlin, JS, and SQL disclosures. No supported aggregator provides an official public ride-acceptance API for third-party driver overlays.
5. **Porter Partner Completely Missing (`P1`)**: `com.theporter.android.driverapp` is absent from Android Manifest, Kotlin, Mobile JS, Backend, and DB seed migrations.
6. **Zero Structured Route Extraction & Reversed-Route Matching Bug (`P0`)**: [RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L78-L80) hardcodes `pickupInfo = null, dropInfo = null`, and `evaluateRouteMatch()` across all three codebases checks both `from` and `to` against the entire unsplit `rawText`, causing **reversed routes** (`"Electronic City to Majestic"`) to falsely match `From: Majestic → To: Electronic City`.
7. **Android Native Crash Paths (`P0`)**: `java.time.Instant.ofEpochMilli(now)` in [RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L100) crashes on Android 7.0–7.1 (`minSdkVersion = 24`, no desugaring); early `stopSelf()` before `startForeground()` in [RideAssistForegroundService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistForegroundService.kt#L97-L110) triggers `ForegroundServiceDidNotStartInTimeException` on Android 8–15+.
8. **Zero Live Verification of Core External Integrations (`P0`)**: All 5 registered platforms still carry `notification_format_verified = FALSE`; real PostgreSQL + RLS migrations (`002`, `006`) are skipped in `pg-mem` tests; Razorpay keys, SMS OTP gateways, Google Places API, Firebase/FCM, and release upload signing keys are unprovisioned/untested.

### Summary Scorecard

| Metric | Score | Status |
|---|---:|---|
| **Overall Functional Completion (Full Original Vision)** | **58%** | `DEVELOPMENT INCOMPLETE` |
| **Companion-Only Functional Completion (Excl. Blocked Auto-Accept)** | **63%** | `PARTIALLY IMPLEMENTED` |
| **Overall End-to-End Integration Completion** | **54%** | `PARTIALLY IMPLEMENTED` |
| **Overall Verified Testing Coverage** | **38%** | `INSUFFICIENT` |
| **Overall Production Readiness** | **32%** | `NOT READY` |

---

## 2. Independent Verification of Prior Reports (Discrepancy Check)

Per audit directive, prior reports in the workspace were cross-checked against live source code and artifacts:

| Prior Report Claim | Independent Forensic Verification |
|---|---|
| `RIDEASSIST_HOME_FARE_LOCATION_PROFILE_IMPLEMENTATION_REPORT.md` (§11–12): Profile & Vehicle Management *"strictly uses authenticated driver records"* & *"wired to backend profile API"* | **PARTIALLY FALSE IN DEFAULT APP**: Commit `c848927` bypassed login (`initialRouteName="MainTabs"`). In the shipped APK, `ProfileScreen` falls back to `DEFAULT_DIRECT_USER` (`'local-driver'`) and `AsyncStorage` `LOCAL_VEHICLES`; tapping `Edit Driver Details` calls `PUT /auth/profile` with no token and fails. |
| `RIDEASSIST_HOME_FARE_LOCATION_PROFILE_IMPLEMENTATION_REPORT.md` (§3): *"Launches only after verifying valid entitlement"* | **MISLEADING**: `useAppStore.ts:162-191` fabricates a 24h `direct-trial` on every launch and native `syncEntitlementLease` accepts unsigned JS parameters, completely defeating entitlement enforcement. |
| `RIDEASSIST_HOME_FARE_LOCATION_PROFILE_IMPLEMENTATION_REPORT.md` (§7): *"Honest Route Matching"* | **DEFECTIVE**: While missing route info fails closed (`route_info_unavailable`), notifications containing `"to"`/`"→"`/`"->"` are never split into pickup vs destination, so reversed trips falsely return `MATCHED`. |
| `RIDEASSIST_PHASE_7_REAL_DEVICE_TESTING_REPORT.md`: Claims Phase 7 physical device verification | **STALE & INCOMPLETE**: Tested v1.1.0 (`versionCode=2`, `40,793,474` bytes) — NOT current v1.2.0 (`f0619a5`, `40,803,580` bytes). Even for v1.1.0, only ADB install + cold launch (`MainActivity`) ran on POCO F6; Home, Assistant, Fare Filter, Location, Subscription, and Partner Notifications are all marked `NOT TESTED` or `BLOCKED` inside the report itself. |
| `RIDEASSIST_PHASE_6_TESTING_AND_PRODUCTION_READINESS_REPORT.md`: Claims E2E, OWASP SQLi, RLS, and perf verification | **OVERSTATED**: Backend tests run exclusively on `pg-mem` (skipping `002_rls_policies.sql`, `006_rls_driver_vehicles.sql`, and all triggers), disable rate limiting (`10000`/`1000`), run the SQLi test against a JS-filtered search parameter, and benchmark 152 rows in RAM. |

---

## 3. Complete Project Structure Audit

### 3.1 Workspace Inventory Summary
- **Tracked Files:** 154 files via `git ls-files` across 4 subsystems (`src/` + `__tests__/`, `android/`, `backend/`, `admin-dashboard/`).
- **Untracked/Ignored Build Artifacts:** `RideAssist-debug.apk` (`40.80 MB`), `android/app/src/main/assets/index.android.bundle` (`1.52 MB`), `android/build/`, `node_modules/`.
- **Git Status:** Clean at `f0619a5`.

### 3.2 Subsystem A — Mobile Application (`src/`, `App.tsx`, `package.json`, `__tests__/`)
- **Stack:** React Native `0.76.6`, React `18.3.1`, TypeScript `5.7.3`, React Navigation v6 (`native-stack`, `bottom-tabs`), Zustand `^5.0.3`, AsyncStorage `2.1.0`, `react-native-svg` `15.9.0` ([package.json](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/package.json#L12-L23)).
- **Architecture:** Single Zustand store ([useAppStore.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts), 1,137 lines), centralized Fetch API client with single-flight 401 token refresh ([api.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/services/api.ts)), Android Keystore vault wrapper ([secureVault.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/storage/secureVault.ts)), Native bridge wrapper ([RideAssistNative.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/android/RideAssistNative.ts)), 24 screens across 8 folders.
- **Key Defects Found:**
  - **6 Unreachable Screens** registered in [AppNavigator.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/navigation/AppNavigator.tsx#L135-L140): `SplashScreen`, `WelcomeScreen`, `OnboardingScreen`, `LoginScreen`, `RegisterScreen`, `OtpVerificationScreen` — zero UI paths navigate to them.
  - **Duplicated/Buggy Screen**: [RideAssistantScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/rides/RideAssistantScreen.tsx#L43-L118) is only reachable from `RideActivityScreen`'s empty state, duplicates `HomeDashboardScreen`'s power button with divergent direct-toggle logic, ignores `fareComparisonMethod` at line 102, and hardcodes test locations `'Indiranagar Metro'` → `'Kempegowda Airport'` at lines 68–71.
  - **Unwired Account Lifecycle**: `useAppStore.logout()` ([useAppStore.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L1087-L1104)) and `deleteAccount()` ([useAppStore.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L1106-L1119)) have zero UI triggers, contradicting [PrivacyPolicyScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/settings/PrivacyPolicyScreen.tsx#L38-L39).
  - **Unused / Disconnected Code**: `.env.example` (no `react-native-dotenv`/`react-native-config` installed — JS cannot read `.env`), `navigationRef` ([AppNavigator.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/navigation/AppNavigator.tsx#L40)), `AppIcon` `'logout'`, `quietHoursEnabled`/`Start`/`End` (stored in types/DB, zero UI or native enforcement), `PaymentFailureScreen` ignores `planCode`.
  - **Unpersisted Local Platform Toggles**: In unauthenticated mode, [useAppStore.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L985-L1003) updates Zustand & native SharedPreferences, but NOT `AsyncStorage`; `bootstrap()` resets Ola/inDrive back to disabled on restart.
  - **Production-Exposed API Endpoint Override**: [SettingsScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/settings/SettingsScreen.tsx#L97-L123) lets any user overwrite `API_BASE_URL` with any `http://` URL in release builds (not gated by `__DEV__`).

### 3.3 Subsystem B — Android Native (`android/`)
- **Files Inspected (13 Kotlin files + Manifests + Gradle + ProGuard + 1 JUnit suite):**
  - [MainActivity.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/MainActivity.kt), [MainApplication.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/MainApplication.kt), [RideAssistPackage.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistPackage.kt), [RideAssistModule.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistModule.kt), [RideAssistForegroundService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistForegroundService.kt), [RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt), [RideAssistFareParser.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistFareParser.kt), [RideAssistConfigStore.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistConfigStore.kt), [RideAssistAlertNotifier.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistAlertNotifier.kt), [RideAssistBootReceiver.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistBootReceiver.kt), [RideAssistEventBus.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistEventBus.kt), [RideAssistSecureKeyManager.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistSecureKeyManager.kt), [RazorpayCheckoutActivity.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RazorpayCheckoutActivity.kt).
- **Verified Strengths:**
  - Genuine Android `WindowManager` floating overlay (`TYPE_APPLICATION_OVERLAY`, `FOREGROUND_SERVICE_TYPE_SPECIAL_USE`, draggable + edge-snapping + expandable panel).
  - Official Razorpay Android Checkout SDK (`com.razorpay:checkout:1.6.40`) with process-death recovery (`savePendingPaymentResult`).
  - Hardware-backed `AndroidKeyStore` AES-256-GCM token encryption and monotonic `SystemClock.elapsedRealtime()` + `BOOT_COUNT` entitlement evaluator.
  - Safe `RideAssistBootReceiver` (resets flags without attempting illegal Android 14/15 `BOOT_COMPLETED` FGS launch).
  - Release signing guard in [android/app/build.gradle](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/build.gradle#L93-L100), `allowBackup="false"`, and release cleartext disabled.
- **Verified Defects:**
  - `java.time.Instant.ofEpochMilli(now)` crash on Android 7.0/7.1 (`minSdkVersion = 24`, no desugaring) ([RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L100)).
  - Early `stopSelf()` before `startForeground()` crash path (`ForegroundServiceDidNotStartInTimeException`) ([RideAssistForegroundService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistForegroundService.kt#L97-L110)).
  - Unguarded `startService(updateIntent)` from background listener ([RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L128)).
  - `requestLocationPermission()` and `requestPostNotificationsPermission()` resolve `true` immediately before user responds ([RideAssistModule.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistModule.kt#L114-L133), [L231-L247](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistModule.kt#L231-L247)).
  - `getCurrentLocationName()` only inspects cached `getLastKnownLocation()`, runs deprecated blocking `Geocoder.getFromLocation()`, and falls back to unmatchable coordinate text ([RideAssistModule.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistModule.kt#L141-L205)).
  - `vibrationAlertsEnabled` is persisted & synced but never read by [RideAssistAlertNotifier.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistAlertNotifier.kt#L36-L101).
  - `ACTION_EXPAND` in `RideAssistForegroundService.kt:44` is dead code.
  - `proguard-rules.pro:7` (`-keep class com.rideassist.app.** { *; }`) disables all app code obfuscation/shrinking.
  - No Firebase/FCM SDK (`google-services.json`, `firebase-messaging`) despite `users.fcm_token` in backend DB.

### 3.4 Subsystem C — Backend (`backend/`)
- **Stack:** Node.js (`>=18`), Express `4.21.2`, TypeScript `5.7.3`, `pg` `8.13.3`, `zod` `4.6.7`, `jsonwebtoken` `9.0.2`, `helmet` `8.0.0`, `cors` `2.8.5`, `express-rate-limit` `7.5.0`, `razorpay` `2.9.8`, `@supabase/supabase-js` `2.49.1` ([backend/package.json](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/package.json)).
- **Route Groups (7 routers + webhook + health):**
  - `/api/v1/auth` ([authRoutes.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/routes/authRoutes.ts)): OTP login/register, refresh, logout, profile, FCM token storage, soft-delete account, sessions, admin login, admin `/me`, admin password change.
  - `/api/v1/rides` ([rideRoutes.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/routes/rideRoutes.ts)): preferences, platforms, notification ingestion (`/notifications`, `/notifications/batch`), activity, IST analytics.
  - `/api/v1/vehicles` ([vehicleRoutes.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/routes/vehicleRoutes.ts)): multi-vehicle CRUD.
  - `/api/v1/subscriptions` ([subscriptionRoutes.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/routes/subscriptionRoutes.ts)): plans, current subscription + signed lease, history, cancel.
  - `/api/v1/payments` ([paymentRoutes.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/routes/paymentRoutes.ts)): create-order, verify, failure, history.
  - `/api/v1/webhooks/razorpay` ([razorpayWebhook.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/webhooks/razorpayWebhook.ts)): raw-body HMAC-verified webhook handler.
  - `/api/v1/support` ([supportRoutes.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/routes/supportRoutes.ts)): driver ticket list/create.
  - `/api/v1/admin` ([adminRoutes.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/routes/adminRoutes.ts)): 17 endpoints across overview, drivers, subscriptions, payments/refunds, ride activity, platforms, support tickets, admin users.
- **Key Architectural Gaps:**
  - Missing graceful shutdown (`SIGTERM`/`SIGINT`) in [backend/src/index.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/index.ts).
  - `/health` ([app.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/app.ts#L63-L71)) does not check database connectivity.
  - In-memory rate limiting only ([rateLimit.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/middleware/rateLimit.ts)) — not Redis-backed.
  - No `audit_logs` table or admin audit trail; no admin settings API; `getDriverDetailForAdmin` omits `driver_vehicles`.
  - Unbounded full-table scans loaded into Node RAM in `adminService.ts` (`getAdminOverview`, `listDriversForAdmin`, `listSubscriptionsForAdmin`), plus `LIMIT 1000` pre-filter truncation in `listRideActivityForAdmin`.
  - No FCM push dispatch implementation (endpoint stores `fcm_token` in DB, nothing ever sends pushes).
  - No backend Places/Geocoding proxy endpoint (despite mobile UI referencing one).

### 3.5 Subsystem D — Database (`backend/migrations/001`–`006`)
- **Tables (17 domain tables + `schema_migrations`):** `users`, `otp_verifications`, `user_sessions`, `driver_profiles`, `supported_platforms`, `user_platform_preferences`, `ride_preferences`, `ride_notifications`, `ride_activity`, `subscription_plans`, `trial_redemptions`, `user_subscriptions`, `payment_transactions`, `razorpay_webhook_events`, `notification_logs`, `support_tickets`, `driver_vehicles`.
- **Integrity Strengths:** `ON DELETE RESTRICT` on `trial_redemptions`, `user_subscriptions`, `payment_transactions`; partial unique indexes (`uq_users_active_phone`, `uq_users_active_email`, `uq_user_subscriptions_single_active`, `uq_payment_tx_user_idempotency`, `uq_ride_notifications_dedupe`); `FORCE ROW LEVEL SECURITY` across all 17 tables (`002` + `006`); `guard_users_privileged_columns()` trigger.
- **Key Defects:**
  - `DB_ENFORCE_RLS` defaults to `false` in dev and is allowed `false` in staging; superuser connections bypass `FORCE ROW LEVEL SECURITY` unless `SET LOCAL ROLE rideassist_app` executes.
  - `006_rls_driver_vehicles.sql` scopes policies `TO rideassist_app` (diverging from `002`'s default `PUBLIC`) and omits `rideassist_is_admin()` on INSERT.
  - [database.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/backend/src/config/database.ts#L119-L159) `runMigrations()` re-executes all 6 SQL files on every invocation without checking `schema_migrations`, overwriting admin edits to `supported_platforms` via `003_seed_data.sql`'s `ON CONFLICT DO UPDATE`.
  - Missing `CHECK` constraint on `ride_notifications.applied_comparison_method`; no partial unique index ensuring a single `is_primary = TRUE` vehicle per driver; default `ride_preferences.minimum_fare_inr` is `200` in DB vs `300` in mobile/Kotlin.

### 3.6 Subsystem E — Admin Dashboard (`admin-dashboard/`)
- **Stack:** React `18.3.1`, TypeScript `5.8.2` (`strict: true`), Vite `6.2.6`, React Router `7.18.7`, Axios `1.8.4`, React Hook Form + Zod v4, Recharts `2.15.3`, Tailwind CSS `3.4.17`.
- **Verified Finding:** **100% wired to real backend APIs** — zero mocked/synthetic data anywhere in production source (`adminApi.ts` maps 22 active methods + 1 unused `getAdminProfile` directly to real backend routes).
- **Verified Gaps:**
  - Only 2 roles (`admin`, `super_admin`) — no `support` or `viewer` role.
  - `DriverDetailPage` fetches `data.payments` but never renders it (and backend omits `driver_vehicles`).
  - `adminApi.logout()` has no `catch` block; network error during logout leaves user stuck in dashboard with a `null` access token.
  - `PaymentDetailPage` has no partial refund UI and shows incorrect full-amount text when payment is partially refunded.
  - `SubscriptionsPage` Manage modal defaults `trial` status to `'active'`, silently upgrading trials on extension.
  - `PlatformsPage` cannot edit `name`, `androidPackageName`, or `integrationDisclosure` despite backend supporting all three.
  - `RideActivityPage` hardcodes 5 platforms in dropdown and fires an API call on every keystroke in the `city` input (no debounce).
  - `SettingsPage` swallows `listSessions` errors silently, has no "Logout all devices" control, and displays `VITE_API_BASE_URL` in footer.
  - Invalid Tailwind class `backdrop-blur-xs` (`AdminLayout.tsx:63`).

### 3.7 Subsystem F — Deployment & Configuration
- **Backend URLs:** Release APK hardcodes `https://api.rideassist.in/api/v1` ([android/app/build.gradle](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/build.gradle#L31)); Debug APK hardcodes `http://127.0.0.1:4000/api/v1` ([L67](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/build.gradle#L67)) requiring `adb reverse tcp:4000 tcp:4000`; JS fallback is `http://10.0.2.2:4000/api/v1` ([config.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/constants/config.ts#L72)).
- **Unprovisioned Production Infrastructure:** No `.env` files exist for backend or admin dashboard; no live PostgreSQL/Supabase connection string; no Razorpay keys; no SMS gateway credentials; no Firebase/FCM; no Google Places API key; no release upload keystore env vars; no CI/CD workflow or Dockerfile/deployment manifests.

---

## 4. End-to-End Workflow Traces (A–G)

### Workflow A: New Driver (`Registration → OTP → Login → Profile → Trial → Home`)
- **Intended Chain:** `RegisterScreen` → `POST /auth/request-otp` → `OtpVerificationScreen` → `POST /auth/verify-otp` → `DriverProfileSetupScreen` → `PUT /auth/profile` → `24h Free Trial` → `MainTabs`.
- **Actual Code Trace:**
  - **BROKEN AT ENTRY**: [AppNavigator.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/navigation/AppNavigator.tsx#L134) launches directly into `MainTabs`, bypassing `Splash`/`Welcome`/`Onboarding`/`Register`/`Login`/`OtpVerification`.
  - Backend endpoints (`authRoutes.ts:21-28`, `authService.ts:193-480`, tables `users`, `otp_verifications`, `user_sessions`, `driver_profiles`, `trial_redemptions`, `user_subscriptions`, `ride_preferences`, `user_platform_preferences`) **are implemented and pass hermetic tests**, but are **completely unreachable from the mobile UI**.
  - Instead, `useAppStore.bootstrap()` initializes `DEFAULT_DIRECT_USER` (`id: 'local-driver'`) and a fabricated local `buildDirectCompanionSubscription()`.

### Workflow B: Assistant Activation (`Home → Fare Filter → Amount/Method/Delay/Location → Confirm → Native Service`)
- **Actual Code Trace:**
  1. [HomeDashboardScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/dashboard/HomeDashboardScreen.tsx#L82-L88): Tapping OFF `AssistantPowerButton` navigates to `FareFilter({ activationFlow: true })`.
  2. [FareFilterScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/rides/FareFilterScreen.tsx#L160-L187): `handleConfirmAndActivate()` validates inputs and calls `useAppStore.confirmAndActivateAssistant()`.
  3. [useAppStore.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L709-L818): Validates fare (`1..50000`), method (`gte`/`gt`/`eq`), delay (`1..5`), location (non-empty if enabled); checks `refreshSubscription()` (bypassed locally if unauthenticated!); checks `notificationListenerGranted` on Android; calls `PATCH /rides/preferences` (ONLY if `hasAuthToken()` — skipped in default mode!); saves to AsyncStorage (`@rideassist/ui/fare_location_filter_v1`); calls `pushNativeSync()` → `RideAssistModule.syncEntitlementLease()` + `syncAssistantConfig()` → `RideAssistConfigStore.saveConfig()`.
  4. If `overlayPermissionGranted`, calls `RideAssistModule.startFloatingAssistant()` → `ContextCompat.startForegroundService(RideAssistForegroundService)` (`ACTION_START`), attaching `TYPE_APPLICATION_OVERLAY` window.
  5. Navigates back to `MainTabs` showing `ASSISTANT ACTIVE`.
- **Gaps in Chain:** Backend persistence (`ride_preferences` table) is skipped in unauthenticated mode; `assistantServiceActive` reflects a SharedPreferences boolean rather than live OS notification-listener binding; tapping `Turn OFF` inside the floating overlay destroys the overlay via `AppNavigator.tsx:78-80`.

### Workflow C: Ride Detection (`Partner Notification → Listener → Fare/Route Parser → Comparison → Dedupe → Delay → Alert`)
- **Actual Code Trace:**
  1. Android OS invokes `RideNotificationListenerService.onNotificationPosted(sbn)` ([RideNotificationListenerService.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt#L24-L132)).
  2. Filters own package, `FLAG_ONGOING_EVENT`, `FLAG_GROUP_SUMMARY`; checks `isAssistantActive` & `hasValidEntitlement`; checks case-sensitive `enabledPackages.contains(pkg)` (Porter missing; `com.rapido.captain` missing from JS defaults).
  3. Extracts `EXTRA_TITLE` and `EXTRA_BIG_TEXT` / `EXTRA_TEXT` (ignores `EXTRA_SUB_TEXT`/`EXTRA_TEXT_LINES`).
  4. `RideAssistFareParser.extractFareInr(title, text)` extracts INR amount ([RideAssistFareParser.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RideAssistFareParser.kt#L67-L86)).
  5. Deduplicates via `ConcurrentHashMap` key `"$pkg|fare"` for 30s (drops distinct offers with identical fare within 30s).
  6. Evaluates `RideAssistFareParser.isEligible(fareInr, minFare, comparisonMethod)` and `evaluateRouteMatch(..., pickupInfo = null, dropInfo = null, rawText = "$title $text")` (**no structured pickup/drop extraction; reversed-route false-positive bug**).
  7. Immediately emits JS event `RideAssistNotificationDetected` (using API 26+ `java.time.Instant` — **crashes on API 24–25**) → `AppNavigator.tsx:63-76` → `useAppStore.ingestRideNotification()` (stored only in volatile JS memory if unauthenticated; otherwise `POST /api/v1/rides/notifications` → tables `ride_notifications`, `ride_activity`).
  8. If `finalEligible`, schedules `dispatchHandler.postDelayed(..., delaySeconds * 1000L)` → calls `RideAssistAlertNotifier.postEligibleRideAlert()` (ignores `vibrationAlertsEnabled`) and unguarded `startService(ACTION_UPDATE_ALERT)` to expand the floating overlay card.

### Workflow D: Automatic Ride Acceptance (`Eligible Ride → Official API → Acceptance → Verified Status`)
- **Actual Code Trace:** **STOPS AT ALERT DELIVERY (STEP 8 OF WORKFLOW C).**
- **Chain Termination Point:**
  - `RideAssistAlertNotifier.postEligibleRideAlert()` posts an Android notification whose tap action (`PendingIntent`) launches the partner app's main launcher activity (`packageManager.getLaunchIntentForPackage(packageName)`).
  - `RideAssistForegroundService` displays an `"Open Ride App"` button executing the same `getLaunchIntentForPackage()` launch intent.
  - **Zero** acceptance APIs, **zero** notification-action invocations, **zero** AccessibilityService hooks, and **zero** partner SDK integrations exist anywhere in Kotlin, JS, or Backend. The driver must manually review and tap Accept inside Uber/Rapido/Porter/Ola/Namma Yatri/inDrive.

### Workflow E: Subscription & Payment (`Select Plan → Razorpay Order → Checkout → Signature Verify → Webhook → Activation → Entitlement`)
- **Actual Code Trace:**
  1. [SubscriptionPlansScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/subscriptions/SubscriptionPlansScreen.tsx#L48-L64): Calls `POST /api/v1/payments/create-order` (`paymentRoutes.ts:16` → `paymentService.createPaymentOrder` → official `razorpay` SDK `orders.create` → inserts `payment_transactions`). **BROKEN IN DEFAULT APP** (`401 Unauthorized` because user cannot log in; also `503 RAZORPAY_NOT_CONFIGURED` until keys provisioned).
  2. [RazorpayCheckoutScreen.tsx](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/screens/payments/RazorpayCheckoutScreen.tsx#L76-L90): Calls `RideAssistNative.openRazorpayCheckout()` → [RazorpayCheckoutActivity.kt](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/android/app/src/main/java/com/rideassist/app/RazorpayCheckoutActivity.kt#L55-L113) (`com.razorpay:checkout:1.6.40`). Persists SDK output for process-death recovery.
  3. Calls `POST /api/v1/payments/verify` → `paymentService.verifyAndCapturePayment()` verifies HMAC-SHA256 (`timingSafeEqual`), fetches payment server-to-server (`gateway.fetchPayment`), activates `user_subscriptions`, updates `payment_transactions` (`verified_server_side = TRUE`), returns authoritative subscription + signed lease.
  4. Async webhook `POST /api/v1/webhooks/razorpay` → `handleRazorpayWebhook()` verifies raw-body HMAC, deduplicates in `razorpay_webhook_events`, activates/fails/refunds `payment_transactions` & `user_subscriptions`.
  5. Mobile calls `refreshAll()` → `pushNativeSync()` → `RideAssistNative.syncEntitlementLease()` (**drops backend signature; native self-signs locally**).

### Workflow F: Profile & Multi-Vehicle (`Profile → Vehicle List → Add/Edit/Delete → Backend → DB → Updated Profile`)
- **Actual Code Trace:**
  - **Authenticated Path (Implemented, Untested Live from Mobile):** `ProfileScreen.tsx` → `useAppStore` (`loadVehicles`, `addVehicle`, `updateVehicle`, `deleteVehicle`) → `api.ts` → `GET/POST/PATCH/DELETE /api/v1/vehicles` → `vehicleController.ts` → `vehicleService.ts` → PostgreSQL `driver_vehicles` (isolated by `WHERE user_id = $userId` + `006_rls_driver_vehicles.sql`).
  - **Default Unauthenticated Path (What Actually Runs Today):** `useAppStore.ts:507-598` short-circuits all vehicle CRUD to plaintext `AsyncStorage` (`@rideassist/ui/local_vehicles_v1`). Editing driver name/city (`DriverProfileSetupScreen.tsx:56`) has no local fallback and fails with `401`. Local vehicles are discarded/unmigrated if a session is later present (`useAppStore.ts:403`).

### Workflow G: App Restart (`Kill App → Restart → Restore Settings → Check Entitlement → Restore Assistant Safely`)
- **Actual Code Trace:**
  1. On cold launch, `AppNavigator.tsx:52-54` invokes `useAppStore.bootstrap()` ([useAppStore.ts](file:///c:/Users/harim/OneDrive/Desktop/Rideassist/src/store/useAppStore.ts#L366-L428)).
  2. Reads `SecureTokenVault.loadTokens()` (Keystore AES-256-GCM), `RideAssistNative.getPermissionStatus()`, AsyncStorage `FILTER_CONFIG`, and `LOCAL_VEHICLES`.
  3. **If authenticated (`hasSession`)**: Calls `refreshAll()` → fetches authoritative subscription, preferences, platforms, vehicles from backend → syncs native config & entitlement lease.
  4. **If unauthenticated (Default)**: Mints a brand-new 24h `buildDirectCompanionSubscription()` (`hasAccess: true`) and pushes it to native, resetting `platforms` to `DEFAULT_PLATFORMS` (losing Ola/inDrive toggles!).
  5. **Service State Divergence After Kill**: Because `RideAssistForegroundService` is `START_NOT_STICKY`, killing the process stops the floating overlay (`floatingServiceRunning = false`), while `RideAssistConfigStore.assistant_active` remains `true` in SharedPreferences — causing `HomeDashboardScreen` to show `ASSISTANT ACTIVE` while the floating window is dead.
  6. **After Device Reboot**: `RideAssistBootReceiver` resets `assistantActive = false` and `floatingOverlayEnabled = false`, and `RideAssistConfigStore` invalidates the lease because `BOOT_COUNT` incremented — safely preventing stale background execution.

---

## 5. Executed Automated Testing & Build Evidence

Every test suite and build command was executed directly during this audit (no source files modified; existing `RideAssist-debug.apk` untouched):

| Subsystem | Command Executed | Exit Code | Executed Result | Critical Caveats / Coverage Gaps |
|---|---|---:|---|---|
| **Mobile TypeScript** | `npm run typecheck` (`tsc --noEmit`) | `0` | **PASS** (0 errors) | — |
| **Mobile Jest** | `npm test` (`jest --watchAll=false`) | `0` | **PASS** — 2 suites, **8/8 tests** | 0 screen render tests, 0 `api.ts` tests, 0 navigation reachability tests (missed 6 unreachable auth screens), stale native method check |
| **Backend TypeScript** | `npm run typecheck` (`tsc --noEmit`) | `0` | **PASS** (0 errors) | — |
| **Backend Build** | `npm run build` (`tsc -p tsconfig.json`) | `0` | **PASS** | — |
| **Backend Vitest** | `npm test` (`vitest run`) | `0` | **PASS** — 6 files, **40/40 tests** | Runs ONLY on `pg-mem` (skips `002`/`006` RLS & triggers), disables rate limits, mocks Razorpay & SMS, SQLi test hits JS filter not SQL |
| **Admin TypeScript** | `npm run typecheck` (`tsc --noEmit`) | `0` | **PASS** (0 errors) | — |
| **Admin Vitest** | `npm test` (`vitest run`) | `0` | **PASS** — 1 file, **6/6 tests** | 7/13 pages have 0 tests; 0 mutation/CRUD tests; 0 Axios 401 refresh tests |
| **Admin Vite Build** | `npm run build` (`tsc --noEmit && vite build`) | `0` | **PASS** (2,203 modules, 11.67s) | Minor Rollup `@__PURE__` comment warnings from `zod` v4 |
| **Android Kotlin JUnit** | `.\gradlew.bat :app:testDebugUnitTest --rerun --no-daemon` | `0` | **PASS** — 1 suite, **3/3 tests** (`RideAssistNativeTests.xml`) | Pure logic only; 0% coverage of `RideNotificationListenerService`, `RideAssistForegroundService`, `RideAssistModule`, `KeyManager`, `RazorpayCheckoutActivity`, `BootReceiver` |

**Total Automated Tests Executed & Passing:** **57/57** (Backend 40 + Mobile 8 + Admin 6 + Android Kotlin 3).  
**Total Live Integration / Real-Device Functional Tests Verified:** **0** (live PostgreSQL/RLS, live Razorpay sandbox, live SMS OTP, live partner notifications across all 6 apps remain untested).

---

## 6. Direct Answers to the 16 Audit Questions

1. **How much of my original RideAssist idea is genuinely implemented?**  
   **58% overall** (**63%** if excluding automatic ride acceptance, which is blocked by external platforms). The backend API, database schema, admin dashboard, fare-comparison math, and Android floating overlay window are substantially built, but authentication is bypassed, entitlement is bypassable locally, Porter is missing, route extraction is not implemented, and zero partner notification formats have been verified live.
2. **Does the Assistant Active button work with the actual Android service?**  
   **Partially (68%).** It syncs `RideAssistConfigStore` and starts/stops `RideAssistForegroundService` (when overlay permission is granted). However, its active status reads a `SharedPreferences` boolean (`assistantServiceActive`) rather than verifying that `RideNotificationListenerService` is actually bound by Android, OS kill leaves it showing ON while the overlay is dead, and tapping `Turn OFF` inside the overlay kills the overlay window.
3. **Does the floating overlay work over other applications?**  
   **Yes, architecturally genuine (74%), with reliability bugs.** It is a real Android `WindowManager` `TYPE_APPLICATION_OVERLAY` + `specialUse` Foreground Service with drag, edge-snap, expand/collapse, `-₹50/+₹50`, and app launch — NOT an in-app mock. However, position is not persisted, bottom Y-clamping and rotation are unhandled, early `stopSelf()` before `startForeground()` can crash on Android 8–15+, and it has not been functionally verified over live partner apps in commit `f0619a5`.
4. **Does the Fare Filter work end to end?**  
   **Partially (84%).** Minimum fare (`₹1–₹50,000`), `≥`/`>`/`=` operators, and 1–5s non-blocking delay work cleanly with 3-layer parity across JS, Backend, and Kotlin. However, unauthenticated launch skips PostgreSQL sync, `RideAssistantScreen` ignores `comparisonMethod`, and real partner notifications have never been tested against it.
5. **Does From/To location filtering work with genuine ride notifications?**  
   **No (40% UI / 15% extraction).** There is no real Places autocomplete provider, first-tap GPS `Use Current` fails due to a permission-promise race, `RideNotificationListenerService` never extracts pickup or destination (`pickupInfo = null, dropInfo = null`), and `evaluateRouteMatch()` fails to split around `"to"`/`"→"`/`"->"`, causing reversed routes (`"B to A"`) to falsely match `From: A → To: B`.
6. **Does the app detect rides from each supported platform?**  
   **Partially (5/6 registered; 0/6 format-verified).** Uber (`com.ubercab.driver`), Rapido (`com.rapido.rider`), Namma Yatri (`in.juspay.nammayatripartner`), Ola (`com.olacabs.oladriver`), and inDrive (`sinet.startup.inDriver`) are registered. **Porter (`com.theporter.android.driverapp`) is completely missing.** None of the 5 have `notification_format_verified = TRUE` or captured real notification payloads.
7. **Can it extract fare and route information reliably?**  
   **Fare: Partially (58%, synthetic only). Route: No (15%).** Fare regexes work on synthetic strings (`₹350`, `Rs. 325.50`) but suffer false positives (`"Festive offer 50% off"`, `"Total 5 trips"`, `"Fare -50"`) and zero real-app validation. Route extraction does not parse pickup vs destination at all.
8. **Does it automatically accept rides through an authorized integration?**  
   **No (0%).** There is zero automatic ride acceptance anywhere in the codebase. RideAssist is strictly a notification-alert and manual app-launch companion.
9. **What exactly prevents automatic acceptance where it is unavailable?**  
   Uber, Rapido, Porter, Ola, and inDrive provide **no public/authorized third-party API** to accept driver dispatch offers (proprietary encrypted sockets/APIs; ToS prohibit bots/automation). Google Play policy strictly bans using `AccessibilityService` to autonomously tap buttons inside third-party apps, and partner apps deploy anti-bot/anti-cheat bans. Namma Yatri (ONDC/Beckn) requires becoming an official ONDC Network Participant rather than an external driver overlay. (Full analysis in Report 3.)
10. **Are monthly/yearly subscriptions fully functional?**  
    **No (55% subscription / 62% Razorpay).** Backend order/verify/webhook/refund logic and native Razorpay SDK are built, **but** (a) default app bypasses login so Subscribe/Cancel fail with `401`, (b) local `direct-trial` grants infinite free access on every restart, (c) native ignores backend lease signatures, and (d) Razorpay has never been tested with real sandbox/live credentials.
11. **Is the profile and vehicle management fully integrated?**  
    **Partially (55% profile / 78% vehicles).** Backend CRUD and DB RLS SQL are implemented, **but** in the default unauthenticated app, `Edit Driver Details` fails (`401`), vehicle CRUD only saves locally to `AsyncStorage` (never synced/migrated on login), and `logout`/`deleteAccount` are unwired from UI.
12. **Is the backend secure?**  
    **Strong foundation, NOT production-secure yet (46%).** Parameterized SQL, `scrypt`, stateful JWT revocation, and HttpOnly admin cookies are strong. However, Critical/High issues remain: RLS superuser bypass & zero real-Postgres testing, OTP TOCTOU race & stale-OTP reuse, missing admin lockout + email timing leak, admin self-deletion via `/auth/account`, payment/webhook concurrency races & multi-partial refund bug, subscription paywall bypasses, and in-memory rate limits. (Full analysis in Report 5.)
13. **What features are still UI-only or local-only?**  
    - Location Search magnifying-glass inputs (no Places provider).
    - Default-mode Vehicles, Fare Filter saves, Ride Activity, and "24-Hour Free Trial" (local AsyncStorage/memory only because auth is bypassed).
    - `quietHoursEnabled/Start/End` (DB/types only; zero UI or native enforcement).
    - `users.fcm_token` & `POST /auth/fcm-token` (DB storage only; zero FCM SDK or push delivery).
    - `vibrationAlertsEnabled` toggle (UI + DB + SharedPreferences only; ignored by Android notifier).
    - `AnalyticsScreen` in default mode (empty; local ingestion never computes analytics).
14. **What are the top 10 improvements required?**  
    1. Restore real Login/OTP/Onboarding gate & remove infinite `buildDirectCompanionSubscription()` bypass (`P0`).
    2. Implement asymmetric (Ed25519/RS256) server-verified entitlement leases in Kotlin (`P0`).
    3. Fix Android crash paths (`java.time.Instant` on API 24–25; FGS `stopSelf()` before `startForeground()`; unguarded background `startService()`) (`P0`).
    4. Fix reversed-route matching bug & implement genuine structured pickup/destination extraction (`P0`).
    5. Fix backend security flaws: OTP TOCTOU/stale reuse, payment/webhook row locks & partial-refund sum, admin lockout, `/auth/account` driver-only guard, and paywall gaps (`P0`).
    6. Provision & test against real PostgreSQL/Supabase with `DB_ENFORCE_RLS=true` and dedicated non-superuser role (`P0`).
    7. Add Porter Partner (`com.theporter.android.driverapp`) + `com.rapido.captain` sync & capture/verify real live notification formats across all 6 apps (`P1`).
    8. Provision & execute live Razorpay Test Mode checkout/webhook/refund + real SMS OTP gateway (`MSG91`/`Twilio`) (`P1`).
    9. Fix GPS permission promise race, active location fix, overlay position persistence/Y-clamping/Turn-OFF bug, and vibration setting (`P1`).
    10. Add production hardening: gate `SettingsScreen` API URL behind `__DEV__`, fix ProGuard obfuscation, add Redis rate limiting, admin audit logs, graceful shutdown, and real UI/service/Postgres test suites (`P1`/`P2`).
15. **Is the application ready for real-world driver testing?**  
    **No.** Even for a closed driver beta, P0 blockers (bypassed auth causing 401 on profile/subscriptions, API 24–25 crash, FGS crash path, reversed-route matching bug, missing Porter, and unverified notification formats) must be fixed first.
16. **Is the application ready for production release?**  
    **No (`DEVELOPMENT INCOMPLETE`).** Production release is blocked by security vulnerabilities (infinite free trial bypass, untested RLS, OTP/payment races), unprovisioned live infrastructure (PostgreSQL, Razorpay live, SMS OTP, HTTPS backend, upload keystore), and zero real-device end-to-end validation.
