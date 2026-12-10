# RIDEASSIST PHASE 8 — DEVICE & PERMISSION VERIFICATION REPORT

**Date:** 2026-12-10 (IST)  
**Baseline Commit:** `a6c53f5fde51c8c3612d294e988db70ece4e027b` (Phase 7)  
**APK Under Test:** `RideAssist-phase8-debug.apk` (`com.rideassist.app`, `versionName=1.2.0`, `versionCode=3`, SHA-256 `C4E53D3E20FE6DB0354903D9D43AAABFF22D1D9342A64424587BE3CDDB91DCDC`)  
**Overall Status:** **BLOCKED** (Owner device permissions not yet granted on Nothing `A001T`; Xiaomi POCO F6 `9c5c03ce` disconnected / HyperOS `INSTALL_FAILED_USER_RESTRICTED`)

---

## 1. Connected Hardware Inventory

| Device | Serial / ID | Manufacturer | Model | Android / API | Connection Status | APK Install Status |
|---|---|---|---|---|---|---|
| Primary Reference Target | `9c5c03ce` (`24069PC21I`) | Xiaomi | POCO F6 | Android 16 / API 36 | Disconnected during final check | **BLOCKED** (`INSTALL_FAILED_USER_RESTRICTED` on HyperOS USB install) |
| Active Connected Device | `0025565CX001539` | Nothing | `A001T` | Android 16 / API 36 | `device` (ADB USB connected) | **PASS** (`adb -s 0025565CX001539 install -r` -> `Success`) |

---

## 2. Live Permission Inspection (`0025565CX001539` — Nothing `A001T`)

Inspected via `adb -s 0025565CX001539 shell dumpsys package com.rideassist.app`, `appops get`, `settings get secure enabled_notification_listeners`, and `dumpsys deviceidle whitelist` at `2026-12-10 14:53 IST`:

| Permission / Setting | Observed Device State | Status | Why Required & Feature Dependency |
|---|---|---|---|
| `POST_NOTIFICATIONS` | `granted=false` (`USER_SENSITIVE_WHEN_DENIED`) | **BLOCKED** | Required on Android 13+ (API 33–36) to display RideAssist opportunity alerts and foreground service status notifications. |
| `SYSTEM_ALERT_WINDOW` | `Default mode: default` (not allowed) | **BLOCKED** | Required to show the floating RideAssist overlay badge and quick Turn OFF / open-app controls while using partner driver apps. |
| Notification Listener Access (`enabled_notification_listeners`) | Not enabled (`com.rideassist.app` absent; only Nothing Launcher & Android Auto present) | **BLOCKED** | Required for `RideNotificationListenerService` to observe incoming ride notifications from supported partner apps. |
| `ACCESS_FINE_LOCATION` | `granted=false` (`USER_SENSITIVE_WHEN_DENIED`) | **NOT APPLICABLE** (Optional) | Required **only** if the driver enables pickup/destination location-based filtering; not mandatory for minimum-fare filtering. |
| Battery Optimization Exemption (`deviceidle whitelist`) | `com.rideassist.app` not whitelisted | **BLOCKED** | Recommended on Android 14–16 so OEM background restrictions do not suspend the notification listener or foreground service. |

---

## 3. Owner Manual Permission Setup Guide (Nothing `A001T` / POCO F6)

Permissions were **not** silently granted via ADB scripts, per Phase 8 preservation rules. Complete these steps on the device:

1. **Notification Permission (`POST_NOTIFICATIONS`):**  
   `Settings → Apps → RideAssist → Notifications → Allow notifications` (Enable).
2. **Notification Listener Access:**  
   `Settings → Apps → Special app access → Notification access (or Device & app notifications) → RideAssist → Allow`.
3. **Floating Overlay (`SYSTEM_ALERT_WINDOW`):**  
   `Settings → Apps → Special app access → Display over other apps → RideAssist → Allow`.
4. **Location (`ACCESS_FINE_LOCATION`, Optional):**  
   Only grant `"While using the app"` if testing pickup/destination route matching.
5. **Battery Optimization:**  
   `Settings → Apps → RideAssist → App battery usage → Unrestricted`.
6. **POCO F6 (if switching back to Xiaomi HyperOS):**  
   Enable `Developer options → Install via USB` (requires Mi account + SIM) and `Autostart` before retrying `adb -s 9c5c03ce install -r RideAssist-phase8-debug.apk`.
