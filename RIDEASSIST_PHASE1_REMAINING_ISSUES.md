# RIDEASSIST — PHASE 1 REMAINING ISSUES & EXTERNAL BLOCKERS

**Date:** 2026-12-10  
**Scope:** Honest accounting of every remaining external blocker, untested runtime area, and deferred Phase 2/3 dependency after Phase 1 completion.

---

## 1. External Infrastructure & Hardware Blockers (Preventing Full Runtime Sign-Off)

| # | Blocker | Status | Exact Reason & Required Unblock Action |
|---|---|---|---|
| 1 | **Physical Android Device Verification (API 24–25 & Android 14–16)** | **BLOCKED** | `adb devices -l` returned `0` attached devices/emulators. Must install `RideAssist-phase1-debug.apk` on physical hardware (plus API 24–25 device/emulator) to verify live `NotificationListenerService` bind/rebind, `onNotificationRemoved` cancellation, `WindowManager` overlay drag/position persistence/rotation/Turn-OFF, vibration channel behavior, first-tap GPS permission dialog + fresh fix + `Geocoder`, and reboot/process-kill reconciliation. |
| 2 | **Live Partner App Notification Format Verification (6 Platforms)** | **NOT TESTED** | All 6 registered platforms (`uber`, `rapido`, `ola`, `namma_yatri`, `indrive`, `porter`) retain `notification_format_verified = FALSE`. Synthetic parser tests do **not** prove compatibility with live partner notifications. Must capture authorized live notifications from active driver accounts across all 6 apps before flipping `notification_format_verified = TRUE` per platform. |
| 3 | **Live Redis Multi-Instance Rate-Limit Verification** | **BLOCKED** | No `REDIS_URL`, `redis-server`, Memurai, Docker, or WSL Redis server exists locally. Backend code uses `ioredis` + `rate-limit-redis@^4.2.1` (atomic Lua scripts) and passes 3/3 unit tests, but the live Redis integration test in `backend/tests/p0.redisRateLimit.test.ts` was skipped (`1 skipped`). Provision a non-production Redis instance and run `REDIS_URL=... npx vitest run tests/p0.redisRateLimit.test.ts` plus a disconnect/reconnect drill. |

---

## 2. Known Non-Blocking Technical Notes & Deferred Phase 2 / Phase 3 Items

| # | Item | Target Phase | Notes |
|---|---|---|---|
| 1 | **Live Razorpay Test/Live Checkout & SMS OTP Gateway** | Phase 2 / Staging | Razorpay SDKs, HMAC verification, webhook dedupe, and multi-partial refund ledger are verified in hermetic tests; live Razorpay Test Mode UPI/Card/Webhook/Refund runs and real SMS OTP delivery (`MSG91`/`Twilio`) require provisioned staging credentials. |
| 2 | **Places Autocomplete Provider** | Phase 3 | `FareFilterScreen` supports manual From/To text entry, Swap, Clear, and on-demand native GPS + reverse `Geocoder` locality fill. Live Places autocomplete requires a backend-proxied Google Places or Mapbox API key (`GET /api/v1/locations/autocomplete`) — intentionally not faked. |
| 3 | **ProGuard Obfuscation, TLS Certificate Pinning & Upload Keystore** | Phase 2 / Release | `android/app/proguard-rules.pro` still contains broad `-keep class com.rideassist.app.**`, TLS `<pin-set>` is not yet pinned to a production cert, and release signing env vars + `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` must be injected in CI before building release AAB/APKs. |
| 4 | **Minor Kotlin Compiler Shadowing Warning** | Low / Cleanup | `RideAssistForegroundService.kt:442-443` emits two non-fatal `Name shadowed: screenW / screenH` warnings inside the drag touch listener. Safe to rename in a minor cleanup pass. |
| 5 | **Backend Operational Hardening (`npm audit`, `/health` DB ping, SQL-level Admin pagination, FCM Push)** | Phase 2 | `backend` `npm install` reported 3 upstream transitive vulnerabilities (`npm audit`); `/health` does not yet ping PostgreSQL; Admin list queries still scan in RAM; FCM push delivery is not yet wired. |
| 6 | **Authorized Automatic Ride Acceptance** | External Partnership / P3 | Permanently out of scope for unauthorized UI automation (`AccessibilityService` / simulated clicks prohibited). Cleanly isolated behind `AuthorizedPlatformBoundary.kt` and `backend/src/integrations/authorizedPlatformBoundary.ts` pending official partner API agreements or certified ONDC Mobility BPP onboarding. |
| 7 | **Neon Test DB Password Rotation** | Immediate Ops Action | Rotate the `neondb_owner` password previously shared in chat during P0-6 testing. |
