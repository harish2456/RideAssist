# RIDEASSIST — PHASE 5 PILOT READINESS REPORT

**Pilot Readiness Decision:** `NOT YET READY FOR EXTERNAL PILOT` (`PHASE 5 PARTIALLY VERIFIED — EXTERNAL TESTING OR BLOCKERS REMAIN`)

---

## 1. Required Configuration & Dependencies for Controlled Pilot

- **Backend Environment Variables:** `NODE_ENV=staging|production`, `PORT`, `CORS_ALLOWED_ORIGINS`, `DATABASE_URL` (PostgreSQL 15+ with `rideassist_app` `NOLOGIN NOBYPASSRLS`), `REDIS_URL` (required in staging/production; fail-closed `503` if unavailable), `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENTITLEMENT_SIGNING_PRIVATE_KEY` & `ENTITLEMENT_SIGNING_PUBLIC_KEY` (ES256), `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `INITIAL_ADMIN_*` (via `npm run migrate`).
- **Android Device & Permissions:** Android 7.0+ (`minSdk 24`, target `35`), Notification Access (`BIND_NOTIFICATION_LISTENER_SERVICE`), Display Over Other Apps (`SYSTEM_ALERT_WINDOW`), Post Notifications (`POST_NOTIFICATIONS` on Android 13+), Fine/Coarse Location (`ACCESS_FINE_LOCATION`).
- **Driver Onboarding & Privacy:** Register with 10-digit mobile + 4-digit PIN (24h trial granted once per `phone_hash`), complete profile, configure fare/route/quiet-hours/lockscreen privacy preferences, and review redacted diagnostics export (`GET /api/v1/rides/diagnostics/export`).
- **Known Limitations:** Companion-only alerting (`supportsAuthorizedAcceptance = false`); no automatic ride acceptance; HyperOS/OEM background restrictions may require manual battery-optimization exemption and notification-access re-toggle after APK updates.
- **Rollback & Escalation:** Revert backend deployment and disable assistant/alerts remotely via admin platform toggle or subscription revocation; preserve financial audit tables (`011`–`012`).

---

## 2. Controlled Pilot Acceptance Checklist

- [x] Backend, Mobile, Android JUnit, and Admin automated regression suites passing.
- [x] Live PostgreSQL 18.7 migrations `001`–`017` and `FORCE ROW LEVEL SECURITY` verified.
- [ ] Physical Android device end-to-end lifecycle & HyperOS listener verification completed.
- [ ] Live partner app notifications (Uber, Rapido, Ola, Namma Yatri, inDrive, Porter) verified.
- [ ] Live Redis multi-instance rate limiting verified.
- [ ] Live Razorpay test mode & webhook delivery verified.
- [ ] Release keystore signing configured (never distribute debug APKs externally).
