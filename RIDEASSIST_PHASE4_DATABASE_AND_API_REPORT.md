# RIDEASSIST — PHASE 4 DATABASE AND API REPORT

**Status:** `PASS` (Migrations `001`–`016` Verified on Live Neon PostgreSQL 18.7)

---

## 1. Additive Migrations (`015`–`016`)

Migrations `001`–`014` remain completely untouched.

- **`015_phase4_platform_workflow_and_alerts.sql`:**
  - Extends `ride_preferences` with `alert_snoozed_until`, `alert_snooze_minutes`, `lockscreen_privacy_mode`, `diagnostic_mode_enabled`.
  - Extends `ride_opportunities` with `driver_status`, `status_updated_at`, `opened_partner_app_at`, `outcome_confirmed_at`, `outcome_source`.
  - Adds `opportunity_decision_events` (90-day retention TTL, zero raw notification text).
  - Adds `notification_delivery_logs` (30-day retention TTL, delivery/suppression status + `processing_latency_ms`).
  - Adds `platform_health_metrics` (aggregated parser/capability health).
- **`016_phase4_rls_and_retention.sql`:**
  - Enables and forces `ROW LEVEL SECURITY` (`FORCE ROW LEVEL SECURITY`) on `opportunity_decision_events`, `notification_delivery_logs`, and `platform_health_metrics`.
  - Grants scoped `rideassist_app` permissions and seeds the 6 platform capability rows.

---

## 2. Phase 4 API Endpoints

| Method & Path | Auth / Gate | Purpose |
| --- | --- | --- |
| `GET /api/v1/rides/platforms/capabilities` | `requireAuth` | Returns isolated capability registry + health metrics |
| `GET /api/v1/rides/opportunities` | `requireAuth` + Subscription | Supports `driverStatus`, `classification`, `platform`, `minFare`, `maxFare`, `minScore`, `maxScore`, pagination |
| `GET /api/v1/rides/opportunities/:opportunityId` | `requireAuth` + Subscription | Returns opportunity detail + `decisionHistory` |
| `GET /api/v1/rides/opportunities/:opportunityId/similar` | `requireAuth` + Subscription | Returns account-scoped similar opportunities |
| `POST /api/v1/rides/opportunities/:opportunityId/decision` | `requireAuth` + Subscription | Applies driver workflow decision & records audit event |
| `POST /api/v1/rides/alerts/snooze` | `requireAuth` + Subscription | Snoozes or resumes driver alerts |
| `POST /api/v1/rides/alerts/delivery-log` | `requireAuth` + Subscription | Records privacy-safe delivery telemetry |
| `GET /api/v1/rides/diagnostics/export` | `requireAuth` | Exports redacted operational diagnostics report |
| `GET /api/v1/admin/diagnostics` | `requireAuth` + `admin`/`super_admin` | Aggregated platform health, latency, & capability overview |
