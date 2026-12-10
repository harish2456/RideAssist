# RIDEASSIST — PHASE 3 SCORING ENGINE REPORT

**Date:** 2026-12-10  
**Algorithm Version:** `phase3-v1.0.0`

---

## 1. Deterministic Explainable Scoring Model (0–100)

Implemented identically in:
- `backend/src/utils/opportunityEngine.ts`
- `src/utils/opportunityEngine.ts`
- `android/app/src/main/java/com/rideassist/app/RideAssistOpportunityEngine.kt`

### Component Weights (Normalized to 100)
| Component | Default Weight | Scoring Logic |
|---|---|---|
| **Fare Attractiveness (`fareScore`)** | `45` | Evaluates integer-paise ratio (`farePaise / minPaise`: `>=2.0` -> `100`, `>=1.5` -> `92`, `>=1.25` -> `84`, `>=1.1` -> `76`, base pass -> `68`; `eq` match -> `85`) plus bonus (`+8` if `>= ₹25/km`, `+4` if `>= ₹18/km`) strictly when reliable distance exists. |
| **Route Preference (`routeScore`)** | `25` | When location filter is ON: `100` if matched, `0` otherwise. When location filter is OFF: `85` if full route present, `60` if partial, `40` if unavailable. |
| **Extraction Confidence (`confidenceScore`)** | `15` | `0.70` base -> `0.80` (partial route) -> `0.90` (full route), `+0.05` distance, `+0.03` duration (capped at `0.98`). |
| **Trip Detail Completeness (`detailScore`)** | `15` | `20` base + `25` pickup + `25` destination + `15` distance + `15` duration. |

### Guardrails
- **Hard Rejected** opportunities (`REJECTED`) are capped at `<= 39` (`0` for promo/invalid fare) and NEVER alert.
- **Incomplete Required Data** (`INCOMPLETE_DATA`) is capped at `<= 55` and NEVER alerts.
- **Below Driver Minimum Score / Low Confidence** (`NEEDS_REVIEW`) does NOT alert.
- **Eligible Classifications:** `STRONG_MATCH` (`>= 80`), `GOOD_MATCH` (`60–79`), `LOW_MATCH` (`< 60` when passing all filters and minimum score).

## 2. Golden Fixture Cross-Layer Parity

All 9 synthetic fixtures in `shared/phase3_golden_fixtures.json` produced identical `detectedFarePaise`, `distanceKm`, `durationMin`, `farePerKmInr`, `routeMatchStatus`, `classification`, `shouldAlertDriver`, and bounded `score` across **Backend**, **Mobile**, and **Android Kotlin**.
