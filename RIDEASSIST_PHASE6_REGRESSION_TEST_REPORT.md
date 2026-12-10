# RIDEASSIST — PHASE 6 REGRESSION TEST REPORT

**Date:** `2026-12-10`  
**Status:** `PASS` (All Executed Suites Match or Exceed Phase 5 Baseline)

---

## 1. Regression Totals vs. Phase 5 Baseline

| Component | Phase 5 Baseline | Phase 6 Executed Result | Status |
| --- | --- | --- | --- |
| **Backend (`cd backend && npm run typecheck && npm run build && npm test`)** | 65 passed, 3 skipped | **65 passed, 3 skipped (68)** across `12 passed \| 1 skipped (13)` files | **PASS** (includes new `pin_hash` deletion check in `phase1.auth.test.ts`; 2 PG RLS + 1 live Redis env-gated) |
| **Live Neon PostgreSQL 18.7 RLS (`npx vitest run tests/p0.realPostgresRls.test.ts`)** | 2 passed | **2 passed, 0 failed** (`33.31s`) | **PASS** |
| **Mobile (`npm run typecheck && npm test`)** | 15 passed | **15 passed, 0 failed** (`4 passed` suites, `13.05s`) | **PASS** |
| **Android Kotlin (`.\gradlew.bat :app:compileDebugKotlin :app:testDebugUnitTest :app:assembleDebug --no-daemon`)** | 15 passed | **15 passed, 0 failed, 0 skipped** (`BUILD SUCCESSFUL in 2m 30s`) | **PASS** |
| **Admin Dashboard (`cd admin-dashboard && npm run typecheck && npm test && npm run build`)** | 6 passed | **6 passed, 0 failed**; Vite production build (`2,203` modules) | **PASS** |
