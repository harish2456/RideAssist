# RIDEASSIST PHASE 8 — REMAINING BLOCKERS

**Date:** 2026-12-10 (IST)  
**Baseline Commit:** `a6c53f5fde51c8c3612d294e988db70ece4e027b`

---

## Summary of Open External Blockers

| ID | Blocker | Status | Owner Action Required |
|---|---|---|---|
| **BLK-1** | Physical device permissions & Assistant ON/OFF runtime test on Nothing `A001T` (`0025565CX001539`) | **BLOCKED** | Tap **Continue as Guest (24h Free Trial)** or sign in with 4-digit PIN, grant `POST_NOTIFICATIONS`, Notification Access, and `SYSTEM_ALERT_WINDOW`, then toggle Assistant ON/OFF. |
| **BLK-2** | Xiaomi POCO F6 (`9c5c03ce`, HyperOS) APK installation | **BLOCKED** | Enable `Install via USB` in Developer Options (with Mi account & SIM) or test on Nothing `A001T`. |
| **BLK-3** | Genuine notifications from all 6 driver partner apps | **NOT TESTED** | Install genuine **Uber Driver**, **Rapido Captain**, **Ola Driver**, **Namma Yatri Driver**, **inDrive Driver**, and **Porter Partner** apps with authorized driver accounts. |
| **BLK-4** | Live Redis multi-instance verification | **BLOCKED** | Provision a test `REDIS_URL` (`rediss://...`) and run `p0.redisRateLimit.test.ts` + two backend instances. |
| **BLK-5** | Live Razorpay test-mode checkout & webhook verification | **BLOCKED** | Configure `RAZORPAY_KEY_ID` (`rzp_test_*`), `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` with an HTTPS webhook tunnel. |
| **BLK-6** | Production release keystore & pinned `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` | **BLOCKED** | Generate upload keystore outside Git and provide release signing env vars when ready for signed release builds. |
