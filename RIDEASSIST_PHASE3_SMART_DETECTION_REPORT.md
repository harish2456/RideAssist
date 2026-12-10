# RIDEASSIST — PHASE 3 SMART DETECTION & DEDUPLICATION REPORT

**Date:** 2026-12-10  
**Scope:** Kotlin NotificationListener, 6-Platform Parsing, Bounded Deduplication & Safety Boundary

---

## 1. Architecture Implemented

- **File:** `android/app/src/main/java/com/rideassist/app/RideAssistOpportunityEngine.kt` & `RideNotificationListenerService.kt`
- **Supported Platforms:** Uber (`com.ubercab.driver`), Rapido (`com.rapido.rider` / `com.rapido.captain`), Namma Yatri (`in.juspay.nammayatripartner`), Ola (`com.olacabs.oladriver`), inDrive (`sinet.startup.inDriver`), Porter Partner (`com.theporter.android.driverapp`), plus generic fallback parser.
- **Canonical Normalized Fields:** `platformSlug`, `platformName`, `packageName`, `detectedFarePaise` (integer paise), `detectedFareInr`, `currency`, `pickupLocation`, `destinationLocation`, `distanceKm`, `durationMin`, `farePerKmInr`, `extractionConfidence`, `parsingStatus`, `routeMatchStatus`, `score`, `classification`, `shouldAlertDriver`, `processingStatus`, `explanation`, `notificationTimestamp`, `algorithmVersion`.
- **No Fabrication Guarantee:** Distance (`km`/`m`), duration (`hr`/`min`), pickup, destination, and `farePerKmInr` (computed strictly when `distanceKm >= 0.5`) remain `null` unless genuinely present in notification text.

## 2. Deduplication & Concurrency Controls

- **Class:** `OpportunityEventDeduplicator` (`dedupeWindowMs = 30_000L`, `maxTrackedEntries = 256`).
- **Stable SHA-256 Fingerprint:** Derived from `platformSlug | farePaise | pickupLocation | destinationLocation | distanceTenths`.
- **Event Decisions:** `ACCEPT_NEW`, `ACCEPT_UPDATE`, `SUPPRESS_DUPLICATE`, `IGNORE_OUT_OF_ORDER`.
- **Cancellation & Main-Thread Safety:** `onNotificationRemoved()` removes tracked keys and cancels pending delayed runnables; turning Assistant OFF immediately invokes `cancelAllPendingAlerts()`; `NotificationListenerService` binder thread is never blocked.
- **Privacy Minimization:** Backend `ride_notifications.raw_title` is persisted as `NULL` and `ride_opportunities` stores only truncated area labels (`<= 120` chars) and sanitized explanations—never raw notification bodies or phone numbers.

## 3. Platform Compatibility & Safety Boundary Status

| Platform | Package ID | Synthetic Parser & Engine | Live Notification Verification | Authorized Auto-Accept |
|---|---|---|---|---|
| Uber Driver | `com.ubercab.driver` | **PASS** | **NOT TESTED** | **BLOCKED BY EXTERNAL PLATFORM** |
| Rapido Captain | `com.rapido.rider` / `captain` | **PASS** | **NOT TESTED** | **BLOCKED BY EXTERNAL PLATFORM** |
| Namma Yatri | `in.juspay.nammayatripartner` | **PASS** | **NOT TESTED** | **BLOCKED BY EXTERNAL PLATFORM** |
| Ola Driver | `com.olacabs.oladriver` | **PASS** | **NOT TESTED** | **BLOCKED BY EXTERNAL PLATFORM** |
| inDrive Driver | `sinet.startup.inDriver` | **PASS** | **NOT TESTED** | **BLOCKED BY EXTERNAL PLATFORM** |
| Porter Partner | `com.theporter.android.driverapp` | **PASS** | **NOT TESTED** | **BLOCKED BY EXTERNAL PLATFORM** |

RideAssist performs notification detection, filtering, scoring, alerting, and user-initiated app opening only. Zero `AccessibilityService`, tap simulation, or screen scraping exists.
