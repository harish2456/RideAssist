# RIDEASSIST — PHASE 2 REMAINING ISSUES & EXTERNAL BLOCKERS

**Date:** 2026-12-10  
**Verdict:** `PHASE 2 PARTIALLY COMPLETE — EXTERNAL VERIFICATION PENDING`

---

## 1. Open External Verification Blockers

| # | Blocker | Status | Carried Forward From | Exact Requirement to Close |
|---|---|---|---|---|
| 1 | Live Razorpay Test Mode SDK Checkout & Webhook Delivery | **BLOCKED** | Phase 2 | Configure Razorpay Test Mode `RAZORPAY_KEY_ID` (`rzp_test_*`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in staging/test backend, expose webhook URL via HTTPS tunnel, and complete one UPI/Card Test Mode payment + partial refund + full refund on device. |
| 2 | Live SMS OTP Delivery | **BLOCKED** | Phase 2 | Configure authorized SMS provider credentials (`OTP_MODE=custom` + MSG91/Twilio or `OTP_MODE=supabase` + Supabase Phone Auth) and verify live SMS receipt + lockout on a test phone number. |
| 3 | Live Redis Multi-Instance Rate Limiting | **BLOCKED** | P0 / Phase 1 | Provision a test Redis instance, set `REDIS_URL`, and run `npx vitest run tests/p0.redisRateLimit.test.ts` plus a two-instance backend concurrency & Redis-outage HTTP 503 fail-closed test. |
| 4 | Physical Android Device Interactive Verification (POCO F6 + Phase 2 APK) | **BLOCKED** | Phase 1 | Reconnect unlocked POCO F6 (or dedicated QA phone) via USB, install `RideAssist-phase2-debug.apk` with `adb install -r`, verify `NotificationListenerService` auto-rebind & **Reconnect Listener** button, overlay drag/rotation/Turn OFF, GPS/geocoding, ES256 lease expiry, UPI process-death payment recovery, and reboot behavior. |
| 5 | Android API 24–35 Multi-Version Hardware / Emulator Matrix | **BLOCKED** | Phase 1 | Execute runtime smoke & FGS lifecycle tests on Android 7 (API 24/25), Android 12 (API 31), Android 14 (API 34), and Android 15 (API 35) devices or emulators. |
| 6 | Live Partner Notification Format Verification (6 Platforms) | **NOT TESTED** | P0 / Phase 1 | Capture genuine, driver-authorized ride notifications from installed Uber Driver, Rapido Captain, Ola Driver, Namma Yatri Driver, inDrive Driver, and Porter Partner apps to validate real-world fare & route parsers. |
| 7 | Production Release Signing (`:app:assembleRelease`) | **BLOCKED** | Phase 2 | Generate an offline production upload keystore outside Git and provide `RIDEASSIST_UPLOAD_STORE_FILE`, `RIDEASSIST_UPLOAD_STORE_PASSWORD`, `RIDEASSIST_UPLOAD_KEY_ALIAS`, `RIDEASSIST_UPLOAD_KEY_PASSWORD`, and production `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` in CI/release secrets. |

---

## 2. Out-of-Scope Items Preserved Intentionally

- **Phase 3 Smart Ride Detection:** Not started (strictly deferred per Phase 2 instructions).
- **Automatic Ride Acceptance:** **NOT IMPLEMENTED / BLOCKED BY EXTERNAL PLATFORMS** — no AccessibilityService clicking, screen scraping, or unauthorized interaction with third-party partner apps exists. Only the documented `AuthorizedPlatformBoundary` interface exists for future official partner APIs.
- **Production Deployment:** Not executed.

---

## 3. Historical Note on Phase 1 Hardware Evidence

Phase 1 external verification (commit `711b95e`) previously verified APK install, launch, background/foreground, process restart, USB reverse connectivity, and HyperOS unbound-listener detection on a locked Xiaomi POCO F6 (Android 16 / API 36). That historical evidence is preserved untouched in `RIDEASSIST_PHASE1_EXTERNAL_VERIFICATION_REPORT.md` and is NOT double-counted as Phase 2 physical-device verification because no USB device was connected during the Phase 2 run.
