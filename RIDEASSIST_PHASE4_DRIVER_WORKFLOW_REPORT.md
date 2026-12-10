# RIDEASSIST — PHASE 4 DRIVER WORKFLOW REPORT

**Status:** `PASS` (Backend Workflow State Machine, Mobile Detail Screen & History Filters)

---

## 1. Driver-Controlled Opportunity Lifecycle

RideAssist now tracks explicit workflow states in `ride_opportunities.driver_status` and records every state transition in `opportunity_decision_events`:

- `DETECTED`
- `MATCHED`
- `ALERTED`
- `VIEWED`
- `DISMISSED`
- `SNOOZED`
- `OPENED_PARTNER_APP`
- `ACCEPTED_CONFIRMED`
- `REJECTED_CONFIRMED`
- `OUTCOME_UNKNOWN`

### Critical Workflow Invariant Verified
- Invoking `POST /api/v1/rides/opportunities/:opportunityId/decision` with `{ action: "open_partner_app" }` transitions `driver_status` to `OPENED_PARTNER_APP`, sets `opened_partner_app_at`, and **never** sets `ACCEPTED_CONFIRMED`, `outcome_confirmed_at`, or `outcome_source`.
- Confirmed outcomes (`ACCEPTED_CONFIRMED` / `REJECTED_CONFIRMED`) are only recorded when explicitly confirmed by the driver (`confirm_accepted` / `confirm_rejected`).

---

## 2. Mobile Screens & Actions

- **Opportunity Detail Screen (`src/screens/rides/OpportunityDetailScreen.tsx`):**
  - Displays detected platform, fare, pickup/destination, distance/duration/rate, opportunity score, classification, matching reasons, missing fields, detection timestamp, and chronological `decisionHistory`.
  - Provides manual driver actions: **Open Partner App**, **Mark Reviewed**, **Dismiss**, **Confirm Accepted**, **Confirm Rejected**, **Snooze Alerts**, and **View Similar**.
- **Ride Activity Screen (`src/screens/rides/RideActivityScreen.tsx`):**
  - Supports classification filters, `driverStatus` filter chips (`All Statuses`, `Alerted`, `Opened App`, `Accepted`, `Dismissed`), minimum score, minimum fare, and tap-through to `OpportunityDetail`.
