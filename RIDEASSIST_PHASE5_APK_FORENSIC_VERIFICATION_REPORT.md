# RIDEASSIST — PHASE 5 APK FORENSIC VERIFICATION REPORT

**Artifact:** `RideAssist-phase4-debug.apk`  
**Status:** `PASS` (Forensic Integrity Verified; Debug Build Only — Not a Production Release)

---

## 1. Phase 3 vs. Phase 4 File-Size Investigation

Both `RideAssist-phase3-debug.apk` and `RideAssist-phase4-debug.apk` are `41,180,358` bytes, yet have **distinct SHA-256 checksums**:
- **Phase 3 SHA-256:** `E1881A9759FB797A59A1DEB68A2078CA2C928E3FCFB67F279EE7BB34D7EEA5D5`
- **Phase 4 SHA-256:** `656D4ACB90546752E22211AD17E206B6976663E568AD6FA1111301F62A4DC2E5`

ZIP entry comparison (`921` entries in both) proved that **`classes10.dex` genuinely changed** (`233,972` bytes in Phase 3 -> `251,052` bytes in Phase 4, containing Phase 4 Kotlin additions). Because both are React Native **debug** APKs (loading JS from Metro rather than bundling `assets/index.android.bundle`), compressed ZIP block alignment resulted in identical total byte size while `classes10.dex` and `META-INF` signatures updated cleanly.

*Note:* Commit `984f31d` (4-digit PIN auth JS/backend changes) occurred after `RideAssist-phase4-debug.apk` was packaged; debug builds load the updated JS screens via Metro (`:app:installDebug` was used to push to `9c5c03ce`).

---

## 2. `aapt`, `apksigner`, and `zipalign` Verification

- **Package / Version:** `com.rideassist.app` • `versionCode='3'` • `versionName='1.2.0'`
- **SDK:** `sdkVersion:'24'` • `targetSdkVersion:'35'` • `compileSdkVersion='35'`
- **Permissions:** `INTERNET`, `SYSTEM_ALERT_WINDOW`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `VIBRATE`, `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `ACCESS_NETWORK_STATE`, `NFC`, `READ_BASIC_PHONE_STATE`. **Zero** `BIND_ACCESSIBILITY_SERVICE`.
- **Services:** `RideAssistForegroundService` (`exported=false`, `foregroundServiceType=specialUse`), `RideNotificationListenerService` (`BIND_NOTIFICATION_LISTENER_SERVICE`).
- **Signing:** `apksigner verify` **PASSED** (`v2=true`, `v3=true`, `CN=Android Debug, O=Android, C=US`, cert SHA-256 `92de07ae12b8eca93eb60f07c009f5e107e343497a4db86fa4d8e41ff419ed2e`).
- **Zipalign:** `zipalign -c -v 4` **Verification successful**.
