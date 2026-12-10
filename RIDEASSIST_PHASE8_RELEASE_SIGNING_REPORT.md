# RIDEASSIST PHASE 8 — RELEASE SIGNING & ARTIFACT SECURITY REPORT

**Date:** 2026-12-10 (IST)  
**Baseline Commit:** `a6c53f5fde51c8c3612d294e988db70ece4e027b`  
**Overall Status:** **BLOCKED** (Release Gradle guardrails **PASS**; production upload keystore & pinned `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` not yet provisioned)

---

## 1. Release Security & Gradle Verification (`android/app/build.gradle`)

| Check | Status | Evidence |
|---|---|---|
| Fail-fast release signing check | **PASS** | `gradle.taskGraph.whenReady` throws `GradleException` if `RIDEASSIST_UPLOAD_STORE_FILE`, `RIDEASSIST_UPLOAD_STORE_PASSWORD`, `RIDEASSIST_UPLOAD_KEY_ALIAS`, or `RIDEASSIST_UPLOAD_KEY_PASSWORD` is missing |
| Fail-fast `ENTITLEMENT_PUBLIC_KEY` check | **PASS** | `gradle.taskGraph.whenReady` throws `GradleException` if `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` is blank for any `release` task |
| HTTPS-only release network security | **PASS** | `android/app/src/main/res/xml/network_security_config.xml` sets `<base-config cleartextTrafficPermitted="false">` with system CAs only |
| Production API URL in `defaultConfig` | **PASS** | `API_BASE_URL` = `"https://api.rideassist.in/api/v1"`, `APP_ENV` = `"production"` |
| ProGuard / R8 + Resource shrinking | **PASS** | `minifyEnabled true` and `shrinkResources true` configured in `buildTypes.release` |
| No production signing keys in Git | **PASS** | Keystore scan found only `android/app/debug.keystore` (standard Android debug cert) |
| Debug APK signature verification (`RideAssist-phase8-debug.apk`) | **PASS** | `apksigner.bat verify --print-certs`: `V3.0 Signer: certificate DN: CN=Android Debug, O=Android, C=US`, SHA-256 `92de07ae12b8eca93eb60f07c009f5e107e343497a4db86fa4d8e41ff419ed2e` |
| Production keystore provisioned | **BLOCKED** | Owner has not authorized or provisioned production keystore |

---

## 2. Owner Instructions for Secure Production Keystore Setup

1. Generate an upload keystore **outside** the repository (e.g., `C:\Users\<user>\.keys\rideassist-upload.jks`):
   ```powershell
   keytool -genkeypair -v -storetype PKCS12 -keystore rideassist-upload.jks -alias rideassist-upload -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Store the keystore password, key password, and Base64 SPKI ECDSA P-256 `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` in a password manager / CI secret store (never commit to Git).
3. Export `RIDEASSIST_UPLOAD_STORE_FILE`, `RIDEASSIST_UPLOAD_STORE_PASSWORD`, `RIDEASSIST_UPLOAD_KEY_ALIAS`, `RIDEASSIST_UPLOAD_KEY_PASSWORD`, and `RIDEASSIST_ENTITLEMENT_PUBLIC_KEY` in the build shell before running `.\gradlew.bat :app:assembleRelease`.
