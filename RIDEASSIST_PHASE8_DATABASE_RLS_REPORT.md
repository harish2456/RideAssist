# RIDEASSIST PHASE 8 — POSTGRESQL RLS VERIFICATION REPORT

**Date:** 2026-12-10 (IST)  
**Baseline Commit:** `a6c53f5fde51c8c3612d294e988db70ece4e027b`  
**Target Database:** Dedicated Neon PostgreSQL 18.7 test instance (`TEST_DATABASE_URL`, credentials redacted)  
**Overall Status:** **PASS**

---

## 1. Execution Evidence

Command executed (`2026-12-10 14:54 IST`):

```powershell
npx vitest run tests/p0.realPostgresRls.test.ts
```

Observed output:
- `Test Files  1 passed (1)`
- `Tests  2 passed (2)`
- `Duration  34.58s`

---

## 2. Verified Assertions Under Non-Superuser Role (`rideassist_app`)

| Verification Item | Status | Observed Result |
|---|---|---|
| Migrations `001`–`018` repeatability | **PASS** | Applied cleanly and idempotently (note: `018_guest_device_auth.sql` added in Phase 8 alongside `001`–`017`) |
| `rideassist_app` role attributes | **PASS** | Confirmed `NOLOGIN NOBYPASSRLS` |
| `FORCE ROW LEVEL SECURITY` on 21 domain tables | **PASS** | Active on all 21 domain tables |
| Cross-driver isolation (Driver A vs Driver B) | **PASS** | Isolated across profiles, vehicles, opportunities, decisions, notification logs, subscriptions, and diagnostics |
| Anonymous access denial | **PASS** | Anonymous queries denied under `rideassist_app` |
| Protected financial table write guards | **PASS** | Ordinary driver sessions blocked from mutating protected payment/subscription records |
| Explicit admin policy enforcement | **PASS** | Verified against live Neon PostgreSQL |
