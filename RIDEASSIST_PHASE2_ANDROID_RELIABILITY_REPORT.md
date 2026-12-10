# RIDEASSIST — PHASE 2 ANDROID RELIABILITY REPORT

**Date:** 2026-12-10  
**Scope:** Workstreams 1, 6, and 7 (Foreground Service, NotificationListenerService, Floating Overlay, Network Security, ProGuard/R8, Signing & Android Tests)

---

## 1. Original Issue & Root Cause

### Issue A: Unbound NotificationListenerService Claimed "Assistant Active"
- **Original finding (Phase 1 POCO F6 Android 16 / Xiaomi HyperOS):** Immediately after APK upgrade or force-stop, `RideNotificationListenerService` remained listed in `Settings.Secure.enabled_notification_listeners`, yet Android OS had not bound the service (`dumpsys activity services` returned `(nothing)`).
- **Root cause:** `RideAssistModule.getPermissionStatus()` previously computed `effectiveAssistantActive = storedActive && listenerGranted && entitlementValid` without requiring `listenerConnected == true`. Additionally, `HomeDashboardScreen.tsx` gated its disconnected-listener banner on `isAssistantActive`, and no sanctioned `requestRebind()` recovery or real-time bind/unbind bridge event existed.

### Issue B: Overly Broad ProGuard Keep Rule & Missing Release Resource Shrinking
- **Original issue:** `android/app/proguard-rules.pro` contained `-keep class com.rideassist.app.** { *; }`, defeating R8 obfuscation/shrinking for internal Kotlin security and parser classes; `shrinkResources` was not enabled in `release`; and release `network_security_config.xml` omitted explicit `<trust-anchors><certificates src="system" /></trust-anchors>`.

### Issue C: Kotlin Compiler Variable-Shadowing Warnings
- **Original issue:** `RideAssistForegroundService.kt` had two Kotlin compiler shadowing warnings (`screenW`, `screenH`) inside the overlay touch listener.

---

## 2. Files Modified

- `android/app/src/main/java/com/rideassist/app/RideAssistServiceStateMachine.kt` (new)
- `android/app/src/main/java/com/rideassist/app/RideNotificationListenerService.kt`
- `android/app/src/main/java/com/rideassist/app/RideAssistModule.kt`
- `android/app/src/main/java/com/rideassist/app/RideAssistForegroundService.kt`
- `android/app/proguard-rules.pro`
- `android/app/src/main/res/xml/network_security_config.xml`
- `android/app/build.gradle`
- `src/types/index.ts`, `src/android/RideAssistNative.ts`, `src/navigation/AppNavigator.tsx`, `src/screens/dashboard/HomeDashboardScreen.tsx`, `src/screens/rides/FareFilterScreen.tsx`
- `android/app/src/test/java/com/rideassist/app/RideAssistPhase2Tests.kt` (new)

---

## 3. Fixes Implemented

1. **Deterministic Lifecycle State Machine (`RideAssistServiceStateMachine.kt`):**
   - Evaluates `storedActive`, `listenerGranted`, `listenerConnected`, `entitlementValid`, `overlayPermissionGranted`, and `overlayRunning` into five explicit operational states: `active`, `listener_reconnecting`, `permission_required`, `entitlement_expired`, `off`.
   - Guarantees `effectiveAssistantActive == false` whenever `listenerGranted && !listenerConnected` (never misreports Assistant Active while unbound).
   - Never silently reactivates monitoring when `storedActive == false`.
   - Clears stale active flags and cancels pending alerts when permission or ES256 entitlement is revoked; stops floating overlay when overlay permission or entitlement is lost.
   - Prevents duplicate foreground services by returning `REFRESH_EXISTING_OVERLAY` when `RideAssistForegroundService.isRunning` is already true.
2. **Sanctioned OS Rebind & Live Event Sync:**
   - Added `RideNotificationListenerService.requestRebindSafely(context, force)` calling Android's official API 24+ `NotificationListenerService.requestRebind(ComponentName)` (10-second throttle to avoid OS churn).
   - Added `RideAssistListenerStateChanged` event emissions in `onListenerConnected()` and `onListenerDisconnected()`, subscribed in `AppNavigator.tsx` to refresh React Native state immediately.
   - Added `@ReactMethod fun requestNotificationListenerRebind(promise: Promise)` and a driver-facing **Reconnect Listener** button + `LISTENER RECONNECTING` badge on both `HomeDashboardScreen` and `FareFilterScreen`.
3. **Network Security, ProGuard/R8 & Release Signing:**
   - Replaced wildcard `-keep class com.rideassist.app.**` with targeted keep rules for Android manifest components, `RideAssistPackage`, `RideAssistModule` `@ReactMethod`s, and Razorpay SDK.
   - Enabled `shrinkResources enableProguardInReleaseBuilds` in `android/app/build.gradle`.
   - Restricted release `network_security_config.xml` to `cleartextTrafficPermitted="false"` and system CAs only; debug localhost cleartext remains isolated to `android/app/src/debug/res/xml/network_security_config.xml`.
   - Preserved fail-closed `gradle.taskGraph.whenReady` release guard requiring external upload keystore env vars + `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY`.
   - Eliminated both Kotlin shadowing warnings in `RideAssistForegroundService.kt`.

---

## 4. Verification Evidence & Status

| Check | Classification | Status | Evidence |
|---|---|---|---|
| Kotlin compilation (`:app:compileDebugKotlin`) | Build | **PASS** | Exit 0, **0 compiler warnings** |
| Kotlin JUnit (`:app:testDebugUnitTest --rerun`) | Unit Test | **PASS** | **11/11 passed** (`RideAssistNativeTests`: 4, `RideAssistPhase2Tests`: 7) |
| Mobile bridge/state tests (`npm test`) | Unit Test | **PASS** | **12/12 passed** (including `listener_reconnecting` non-active assertion) |
| Android release config assertions (`phase2.hardening.test.ts`) | Static Test | **PASS** | Verified narrow ProGuard, `shrinkResources`, release no-cleartext + system CAs |
| Debug APK assembly & verification (`RideAssist-phase2-debug.apk`) | Build | **PASS** | `aapt2`, `apksigner` V3.0, `zipalign`, embedded `assets/index.android.bundle` (1,527,611 bytes), SHA-256 `74B9B03E...33FF8B` |
| Production-signed release build (`:app:assembleRelease`) | Build | **BLOCKED** | Intentionally blocked by Gradle guard without production keystore & pinned production ECDSA public key |
| Physical Android device testing (`adb devices -l`) | Physical Device | **BLOCKED** | No Android device attached over USB during Phase 2 run; carried-forward interactive POCO F6 walkthrough and API 24–35 hardware matrix remain pending |
| Android instrumentation / emulator tests | Instrumentation | **NOT TESTED** | No Android emulator AVD or physical device attached |

---

## 5. Remaining Limitations & Security Implications

- Android OEMs (e.g., Xiaomi HyperOS, Oppo ColorOS, Vivo FuntouchOS) may still delay binding `NotificationListenerService` after force-stop or aggressive battery restriction; RideAssist handles this honestly by refusing to claim `ACTIVE` and giving the driver both a sanctioned `requestRebind()` action and a direct shortcut to Android Notification Access settings without bypassing OS security.
- No `AccessibilityService`, simulated clicks, or unauthorized partner-app automation exists anywhere in the codebase.
