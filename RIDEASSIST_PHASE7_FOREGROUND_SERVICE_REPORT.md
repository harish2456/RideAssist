# RIDEASSIST — PHASE 7 FOREGROUND SERVICE REPORT

**Status:** `PASS (Code & State Machine Audit)` | `BLOCKED (Live Runtime Execution on 9c5c03ce)`

---

## 1. Investigation: Why `RideAssistForegroundService` Was Inactive in Phase 6

Inspection of `RideAssistForegroundService.kt`, `RideAssistServiceStateMachine.kt`, and live `adb -s 9c5c03ce` telemetry confirmed **intended, compliant behavior**:

1. **Startup Conditions (`RideAssistServiceStateMachine.kt`):**
   - `RideAssistForegroundService` starts **only** when the driver is authenticated with a valid ES256 entitlement lease, explicitly enables Assistant ON, and `SYSTEM_ALERT_WINDOW` is granted (`OverlayStartDecision.START_NEW_FOREGROUND_SERVICE`).
   - On `9c5c03ce`, `SYSTEM_ALERT_WINDOW` was `ignore` and Assistant was OFF, so the service remained stopped.
2. **No Background Idle Service When Disabled:**
   - When `storedActive == false`, `RideAssistServiceStateMachine` returns `AssistantOperationalStatus.OFF` and `shouldStopFloatingOverlay = overlayRunning`, ensuring the foreground service **never** runs when the assistant is disabled.
3. **Android 16 / Notification Channel & Service Type Compliance:**
   - `AndroidManifest.xml` declares `RideAssistForegroundService` (`android:exported="false"`, `android:foregroundServiceType="specialUse"`).
   - `RideAssistAlertNotifier.ensureChannels()` initializes `CHANNEL_FOREGROUND` (`IMPORTANCE_LOW`), `CHANNEL_ELIGIBLE_ALERTS`, and `CHANNEL_ELIGIBLE_ALERTS_NO_VIBRATE`.
   - `RideNotificationListenerService` uses API 24+ `requestRebind()` (throttled to 10s) when notification access is enabled in Settings but unbound after upgrade/reclaim.
