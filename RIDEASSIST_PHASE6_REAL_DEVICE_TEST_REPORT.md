# RIDEASSIST — PHASE 6 REAL DEVICE TEST REPORT

**Overall Status:** `PARTIAL / BLOCKED` (Device Telemetry & Notification Listener Bind Observed; Interactive 20-Point Runtime Checklist Pending)  
**Device Verified via ADB (`adb -s 9c5c03ce`):**
- **Manufacturer / Model:** `Xiaomi` / `24069PC21I` (POCO F6)
- **Android Version / API Level:** Android `16` / SDK `36`
- **Installed Package:** `com.rideassist.app` (`versionCode=3`, `versionName=1.2.0`, `minSdk=24`, `targetSdk=35`)

---

## 1. Observed Physical-Device Telemetry (`13:37 IST`)

| Check | Status | Observed Evidence |
| --- | --- | --- |
| `adb devices -l` | **PASS** | `9c5c03ce device product:peridot_in model:24069PC21I device:peridot` |
| App Install & Launch | **PASS** | `:app:installDebug` + `am start -n com.rideassist.app/.MainActivity` succeeded |
| Notification Listener Enabled & Bound | **PASS** | `RideNotificationListenerService` present in `enabled_notification_listeners` and `dumpsys notification` (`userId=0`) |
| `POST_NOTIFICATIONS` & `ACCESS_FINE_LOCATION` | **NOT TESTED / DENIED** | `dumpsys package` showed `granted=false` (interactive permission prompts not yet accepted on device) |
| Foreground Service (`RideAssistForegroundService`) | **NOT TESTED** | Not running at time of `dumpsys activity services` (requires interactive login + Assistant ON) |
| `logcat` Crash Check (`FATAL EXCEPTION`) | **PASS** | Zero RideAssist crashes observed in `logcat -d -t 200` |
| Interactive 20-Point Checklist (PIN login/lockout, Assistant ON/OFF, overlay, quiet hours, snooze, rotation, network loss, reboot) | **BLOCKED** | Requires unlocked interactive UI session & granted runtime permissions on physical device |
