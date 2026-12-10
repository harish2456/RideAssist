# RIDEASSIST — PHASE 3 API AND DATABASE REPORT

**Date:** 2026-12-10  
**Database Engine Verified:** Live Neon `PostgreSQL 18.7 (1a43115)`

---

## 1. Additive Database Migrations (`013`–`014`)

Migrations `001`–`012` were preserved untouched.

- **`013_phase3_smart_opportunities.sql`:**
  - Extends `ride_preferences` with `maximum_fare_inr`, `min_fare_per_km_inr`, `max_distance_km`, `max_duration_min`, `min_opportunity_score`, `scoring_weights`.
  - Extends `ride_notifications` with `detected_fare_paise`, `fare_per_km_inr`, `opportunity_score`, `classification`, `algorithm_version`, `scoring_explanation`, `processing_status`.
  - Creates `ride_opportunities` with 6 indexes (`user_detected`, `user_class`, `user_score`, `platform`, `fingerprint`, `retention_expires_at` defaulting to 90-day retention) and zero raw notification text columns.
- **`014_phase3_rls_smart_opportunities.sql`:**
  - Enables `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on `ride_opportunities` with owner/admin/system_auth policies and explicit grants to `rideassist_app`.

## 2. Backend & Admin APIs Implemented

| Endpoint | Auth & Access | Purpose | Status |
|---|---|---|---|
| `PATCH /api/v1/rides/preferences` | Auth + Active Subscription | Persists smart fare, ₹/km, distance, duration, min score & scoring weights | **PASS** |
| `POST /api/v1/rides/notifications` | Auth + Active Subscription | Evaluates, scores, classifies, deduplicates, stores & returns scored opportunity | **PASS** |
| `GET /api/v1/rides/opportunities` | Auth + Active Subscription | Paginated opportunity history with platform, classification, date, fare & score filters + ranking | **PASS** |
| `GET /api/v1/rides/opportunities/:id` | Auth + Active Subscription + Owner | Detailed score breakdown (cross-driver requests return 404) | **PASS** |
| `GET /api/v1/rides/opportunities/analytics` | Auth + Active Subscription | Aggregated counts, average fare/score, score distribution & platform breakdown + explicit outcome disclaimer | **PASS** |
| `GET /api/v1/rides/diagnostics` | Auth | Driver smart-engine version, weights, thresholds & safety boundary status | **PASS** |
| `GET /api/v1/admin/diagnostics` | Auth + `admin` / `super_admin` | Privacy-safe aggregated classification, parser health & platform metrics (zero phones/raw texts) | **PASS** |

## 3. Live PostgreSQL 18.7 RLS Verification (`PASS`)

- `p0.realPostgresRls.test.ts` (**2/2 PASS**): verified `001`–`014` repeatable, `rideassist_app` `NOLOGIN NOBYPASSRLS`, `FORCE ROW LEVEL SECURITY` + `>= 1` policy active on all **21/21 domain tables** (including `ride_opportunities`), and anonymous/cross-driver denial.
