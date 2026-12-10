# RIDEASSIST — PHASE 5 REAL PARTNER NOTIFICATION REPORT

**Status:** `NOT TESTED` (Physical Android Device Disconnected / `BLOCKED`)

---

## 1. Platform-by-Platform Live Notification Matrix

Because no physical Android device remained connected during Phase 5 verification, genuine notifications from live partner driver applications could not be captured or observed. Synthetic fixture tests are **not** counted as live partner verification.

| Platform | Package Name | App Installed | Genuine Notification Received | Package ID Correct | Fare Parsed | Pickup/Drop Extracted | Classification / Dedupe / Alert |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Uber Driver | `com.ubercab.driver` | Unknown (`BLOCKED`) | No | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** |
| Rapido Captain | `com.rapido.rider` / `.captain` | Unknown (`BLOCKED`) | No | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** |
| Ola Partner | `com.olacabs.oladriver` | Unknown (`BLOCKED`) | No | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** |
| Namma Yatri Partner | `in.juspay.nammayatripartner` | Unknown (`BLOCKED`) | No | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** |
| inDrive | `sinet.startup.inDriver` | Unknown (`BLOCKED`) | No | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** |
| Porter Partner | `com.porter.driver` | Unknown (`BLOCKED`) | No | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** | **NOT TESTED** |

*Separate Synthetic Verification:* Deterministic parsing, promotional rejection, integer-paise boundaries, and 256-entry deduplication all **PASS** in automated Kotlin JUnit (`15/15`) and Backend/Mobile suites.
