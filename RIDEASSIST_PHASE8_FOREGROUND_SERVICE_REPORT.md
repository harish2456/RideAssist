# RIDEASSIST PHASE 8 — FOREGROUND SERVICE & OVERLAY REPORT

**Date:** 2026-12-10 (IST)  
**Baseline Commit:** `a6c53f5fde51c8c3612d294e988db70ece4e027b`  
**Device Inspected:** Nothing `A001T` (`0025565CX001539`, Android 16, API 36)  
**Overall Status:** **BLOCKED** (Interactive owner login, permission grant, and Assistant ON toggle pending on physical hardware)

---

## 1. Live Service & Notification Channel State (`0025565CX001539`)

Command evidence (`2026-12-10 14:53 IST`):

- `adb -s 0025565CX001539 shell dumpsys activity services com.rideassist.app`:
  `(nothing)` — `RideAssistForegroundService` and `RideAssistOverlayService` are **not** running while the assistant is disabled / unauthenticated (matches requirement: service must not run unnecessarily when assistant is OFF).
- `adb -s 0025565CX001539 shell dumpsys notification --noredact`:
  `AppSettings: com.rideassist.app (10296) importance=NONE userSet=false` (notifications not yet granted by owner).

---

## 2. Phase 8 Device Connectivity & Guest Login Diagnostics Performed

During owner-assisted testing on `0025565CX001539`:

1. **ADB Reverse Tunnel & Metro Fallback:** Initial launches appeared slow when the Windows ADB daemon restarted and wiped `adb reverse tcp:8081` / `tcp:4000`, causing React Native debug builds to wait for Metro timeout before falling back to the embedded `index.android.bundle`. Restoring `adb -s 0025565CX001539 reverse tcp:4000 tcp:4000` and `tcp:8081 tcp:8081` resolved connectivity.
2. **4-Digit PIN & Guest Login Support:** Verified `DEFAULT_API_BASE_URL` uses `http://127.0.0.1:4000/api/v1` for Android dev over USB, regenerated `android/app/src/main/assets/index.android.bundle`, and added `Continue as Guest (24h Free Trial)` (`POST /api/v1/auth/guest` + `RideAssistModule.getDeviceId()`).

---

## 3. Pending Owner-Assisted Interactive Checklist

| Step | Action | Status |
|---|---|---|
| 1 | Open RideAssist and tap **Continue as Guest (24h Free Trial)** or sign in with 4-digit PIN | **NOT TESTED** (Awaiting owner tap after tunnel restore) |
| 2 | Grant `POST_NOTIFICATIONS`, Notification Listener, and `SYSTEM_ALERT_WINDOW` | **BLOCKED** (Owner action required) |
| 3 | Enable Assistant ON on Home screen and verify `RideAssistForegroundService` in `dumpsys activity services` | **BLOCKED** |
| 4 | Verify persistent service notification channel & floating overlay badge + Turn OFF button | **BLOCKED** |
| 5 | Verify `RideNotificationListenerService` remains bound across backgrounding / process restart | **BLOCKED** |
| 6 | Disable Assistant OFF and confirm `RideAssistForegroundService` shuts down cleanly | **BLOCKED** |
| 7 | Restart app and verify persisted preferences | **BLOCKED** |
