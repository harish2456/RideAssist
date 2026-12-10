# RIDEASSIST — PHASE 7 ANDROID RUNTIME VERIFICATION REPORT

**Device:** `Xiaomi 24069PC21I` (POCO F6), Android `16` (API `36`), Serial `9c5c03ce`  
**Package:** `com.rideassist.app` (`versionCode=3`, `versionName=1.2.0`, `minSdk=24`, `targetSdk=35`)  
**Overall Runtime Status:** `PARTIAL / BLOCKED` (Device Identity, Install, Listener Bind & Permission State Verified; Interactive 20-Point Runtime Checklist Pending Unlocked User Session)

---

## 1. Permission Audit & Manual Permission Checklist

| Permission | Current State on `9c5c03ce` | Mandatory? | Why Required & Dependent Features |
| --- | --- | --- | --- |
| Notification Listener (`BIND_NOTIFICATION_LISTENER_SERVICE`) | **Enabled & Bound** (`dumpsys notification`) | Yes (core) | Reads ride notifications from driver-enabled partner packages only while Assistant is ON and entitled |
| `POST_NOTIFICATIONS` | `granted=false` | Yes (Android 13+) | Displays eligible ride alert notifications and foreground service status notification |
| `SYSTEM_ALERT_WINDOW` | `ignore` (not granted) | Yes (for floating overlay) | Displays draggable floating companion overlay over partner apps |
| `ACCESS_FINE_LOCATION` | `granted=false` | **Optional** | Only required when the driver enables GPS-based pickup/destination location lookup; never mandatory for fare filtering |
| Battery Optimization Exemption (`deviceidle whitelist`) | Not whitelisted | Recommended (HyperOS) | Prevents Xiaomi HyperOS from aggressively killing background listener/service processes |

---

## 2. 20-Point Runtime Checklist Status

| # | Check | Status | Notes |
| --- | --- | --- | --- |
| 1–2 | Fresh Installation & Application Launch | **PASS** | `:app:installDebug` + `am start -n com.rideassist.app/.MainActivity` succeeded on `9c5c03ce`; zero crashes in `logcat` |
| 3 | Login with 4-digit PIN | **BLOCKED** | Requires interactive UI entry on unlocked device (backend `POST /auth/login` verified in automated tests) |
| 4–5 | Notification & Overlay Permissions | **NOT TESTED** | Currently `granted=false` / `ignore` on `9c5c03ce`; not auto-granted via script per rules |
| 6–20 | Assistant ON/OFF, Foreground Service Startup/Shutdown, Genuine Notifications, Scoring, Alert Delivery, Quiet Hours, Snooze, Lockscreen Privacy, Process Kill, Restart, Network Loss, Session Expiry | **BLOCKED** | Requires interactive unlocked device testing & granted runtime permissions |
