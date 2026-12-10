import { evaluateSmartRideOpportunity, OPPORTUNITY_ALGORITHM_VERSION } from '../src/utils/opportunityEngine';
import fixtures from '../shared/phase3_golden_fixtures.json';

describe('Phase 3 Mobile Parity — Smart Ride Detection, Filtering, Scoring & Classification', () => {
  it('Evaluates every shared golden fixture identically to Backend and Kotlin', () => {
    expect(OPPORTUNITY_ALGORITHM_VERSION).toBe(fixtures.algorithmVersion);

    for (const c of fixtures.cases) {
      const res = evaluateSmartRideOpportunity(
        {
          title: c.title,
          body: c.body,
        },
        {
          minimumFareInr: c.preferences.minimumFareInr,
          maximumFareInr: c.preferences.maximumFareInr,
          fareComparisonMethod: c.preferences.fareComparisonMethod as 'gte' | 'gt' | 'eq',
          locationFilterEnabled: c.preferences.locationFilterEnabled,
          fromLocation: c.preferences.fromLocation,
          toLocation: c.preferences.toLocation,
          minimumFarePerKmInr: c.preferences.minimumFarePerKmInr,
          maxDistanceKm: c.preferences.maxDistanceKm,
          maxDurationMin: c.preferences.maxDurationMin,
          minimumOpportunityScore: c.preferences.minimumOpportunityScore,
        }
      );

      expect(res.detectedFarePaise).toBe(c.expected.detectedFarePaise);
      expect(res.distanceKm).toBe(c.expected.distanceKm);
      expect(res.durationMin).toBe(c.expected.durationMin);
      expect(res.farePerKmInr).toBe(c.expected.farePerKmInr);
      expect(res.routeMatchStatus).toBe(c.expected.routeMatchStatus);
      expect(res.classification).toBe(c.expected.classification);
      expect(res.shouldAlertDriver).toBe(c.expected.shouldAlertDriver);
      expect(res.score).toBeGreaterThanOrEqual(c.expected.scoreMin);
      expect(res.score).toBeLessThanOrEqual(c.expected.scoreMax);
    }
  });
});
