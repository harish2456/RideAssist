# RIDEASSIST — PHASE 3 FILTER ENGINE REPORT

**Date:** 2026-12-10  
**Scope:** Extensible Integer-Paise Filter Engine Across Backend, Mobile & Kotlin

---

## 1. Preserved & Extended Filter Rules

| Filter Rule | Storage & Validation | Missing-Data Behavior | Status |
|---|---|---|---|
| **Minimum Fare (`≥`, `>`, `=`)** | Integer paise (`1`–`50,000` INR) | Invalid/missing/promo fare -> `REJECTED` | **PASS** |
| **Maximum Fare Cap** | Optional integer INR (`>= minimumFareInr`) | Enforced whenever configured | **PASS** |
| **Directional Pickup / Destination** | `locationFilterEnabled`, `fromLocation`, `toLocation` | Reversed route -> `REJECTED` (`mismatch`); missing pickup/drop -> `INCOMPLETE_DATA` (`route_info_unavailable`) | **PASS** |
| **Minimum ₹ / km** | Optional numeric (`1`–`500` ₹/km), computed via integer paise when `distanceKm >= 0.5` | Missing distance -> `INCOMPLETE_DATA` (never treated as pass) | **PASS** |
| **Max Distance (km)** | Optional numeric (`0.5`–`500` km) | Missing distance -> `INCOMPLETE_DATA` | **PASS** |
| **Max Duration (min)** | Optional integer (`1`–`720` min) | Missing duration -> `INCOMPLETE_DATA` | **PASS** |
| **Minimum Opportunity Score** | Integer `0`–`100` | Score `< minimumOpportunityScore` -> `NEEDS_REVIEW` (suppressed alert) | **PASS** |
| **Selected Platforms** | `user_platform_preferences` + alias matching | Disabled platform notifications ignored | **PASS** |

## 2. Paywall & Persistence Parity

- `requireActiveSubscriptionForPremiumPreferences` (`backend/src/middleware/subscription.ts`) gates all new Phase 3 filter fields server-side.
- `RideAssistModule.syncAssistantConfig()` & `RideAssistConfigStore` persist all filter fields locally for offline/background Kotlin execution only while a valid server-signed ES256 entitlement lease is active.
