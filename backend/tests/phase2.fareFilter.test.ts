import { describe, expect, it } from 'vitest';
import {
  computeNotificationDedupeKey,
  evaluateFareThreshold,
  extractFareFromNotificationText,
  identifyPlatform,
  validateNotificationTimestamp,
} from '../src/utils/fareFilter';
import { getIstAnalyticsWindows, istDateEndUtc, istDateStartUtc, toIstDateString } from '../src/utils/istTime';

describe('Phase 2C — Fare Filtering Engine & IST Timezone Tests', () => {
  it('Enforces exact ₹300 minimum fare threshold boundaries', () => {
    const minFare = 300;
    const cases: Array<[number, boolean]> = [
      [100, false],
      [150, false],
      [200, false],
      [250, false],
      [299, false],
      [299.99, false],
      [300, true],
      [300.0, true],
      [301, true],
      [350, true],
      [500, true],
    ];

    for (const [fare, expectedEligible] of cases) {
      const result = evaluateFareThreshold(fare, minFare);
      expect(result.valid).toBe(true);
      expect(result.isEligible).toBe(expectedEligible);
    }
  });

  it('Rejects null, NaN, negative, zero, and unrealistic fare values', () => {
    for (const invalid of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, -50, 0, 999999]) {
      const res = evaluateFareThreshold(invalid as number, 300);
      expect(res.valid).toBe(false);
      expect(res.isEligible).toBe(false);
    }
  });

  it('Extracts Indian rupee & decimal fares cleanly while ignoring distance, sector, surge-delta, and promo traps', () => {
    expect(extractFareFromNotificationText('New Uber Trip', 'Est. fare ₹350 • 8.2 km')).toEqual({
      valid: true,
      fareInr: 350,
    });
    expect(extractFareFromNotificationText('Rapido Request', 'Sector 45 • Est. fare Rs. 325.50')).toEqual({
      valid: true,
      fareInr: 325.5,
    });
    expect(extractFareFromNotificationText('Airport Drop', 'Surge +₹50 • Total ₹450')).toEqual({
      valid: true,
      fareInr: 450,
    });
    expect(extractFareFromNotificationText('Intercity Offer', 'Fare: ₹1,250.75')).toEqual({
      valid: true,
      fareInr: 1250.75,
    });
    expect(extractFareFromNotificationText('inDrive Bid', 'Passenger offered 1,250 rupees')).toEqual({
      valid: true,
      fareInr: 1250,
    });
    expect(extractFareFromNotificationText('Namma Yatri', 'INR 299.99 • 11 km')).toEqual({
      valid: true,
      fareInr: 299.99,
    });

    // Must reject non-fare traps
    expect(extractFareFromNotificationText('Uber Driver', 'Drivers 500m away in Sector 45').valid).toBe(false);
    expect(extractFareFromNotificationText('Bonus Alert', 'Earn ₹500 bonus today by completing 10 rides').valid).toBe(false);
    expect(extractFareFromNotificationText("Today's earnings", 'You earned ₹1,450 today').valid).toBe(false);
    expect(extractFareFromNotificationText('High Demand', 'Surge +₹50 in Indiranagar').valid).toBe(false);
    expect(extractFareFromNotificationText('', '').valid).toBe(false);
  });

  it('Identifies supported platforms transparently with notificationFormatVerified = false', () => {
    const packages: Array<[string, string]> = [
      ['com.ubercab.driver', 'uber'],
      ['com.rapido.rider', 'rapido'],
      ['com.rapido.captain', 'rapido'],
      ['in.juspay.nammayatripartner', 'namma_yatri'],
      ['com.olacabs.oladriver', 'ola'],
      ['sinet.startup.inDriver', 'indrive'],
      ['com.theporter.android.driverapp', 'porter'],
    ];

    for (const [pkg, expectedSlug] of packages) {
      const p = identifyPlatform({ packageName: pkg });
      expect(p).not.toBeNull();
      expect(p!.slug).toBe(expectedSlug);
      expect(p!.notificationFormatVerified).toBe(false);
    }

    expect(identifyPlatform({ packageName: 'com.unknown.app' })).toBeNull();
  });

  it('Generates stable dedupe keys within 30s buckets and rejects stale/future timestamps', () => {
    const baseMs = Date.parse('2026-12-09T10:00:05.000Z');
    const k1 = computeNotificationDedupeKey({
      platformKey: 'uber',
      detectedFareInr: 350,
      pickupInfo: 'Indiranagar',
      timestampMs: baseMs,
    });
    const k2 = computeNotificationDedupeKey({
      platformKey: 'uber',
      detectedFareInr: 350,
      pickupInfo: '  indiranagar ',
      timestampMs: baseMs + 10_000, // same 30s bucket
    });
    const k3 = computeNotificationDedupeKey({
      platformKey: 'uber',
      detectedFareInr: 350,
      pickupInfo: 'Indiranagar',
      timestampMs: baseMs + 35_000, // next 30s bucket
    });

    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);

    const nowMs = Date.parse('2026-12-09T12:00:00.000Z');
    expect(validateNotificationTimestamp('2026-12-09T11:58:00.000Z', nowMs).valid).toBe(true);
    expect(validateNotificationTimestamp('2026-12-09T11:40:00.000Z', nowMs).valid).toBe(false);
    expect(validateNotificationTimestamp('2026-12-09T12:15:00.000Z', nowMs).valid).toBe(false);
  });

  it('Computes exact Asia/Kolkata (IST UTC+05:30) date boundaries', () => {
    // 18:29:59 UTC == 23:59:59 IST same day; 18:30:00 UTC == 00:00:00 IST next day
    expect(toIstDateString(new Date('2026-12-09T18:29:59.000Z'))).toBe('2026-12-09');
    expect(toIstDateString(new Date('2026-12-09T18:30:00.000Z'))).toBe('2026-12-10');

    expect(istDateStartUtc('2026-12-09').toISOString()).toBe('2026-12-08T18:30:00.000Z');
    expect(istDateEndUtc('2026-12-09').toISOString()).toBe('2026-12-09T18:29:59.999Z');

    const windows = getIstAnalyticsWindows(new Date('2026-12-09T20:00:00.000Z'));
    expect(windows.todayIst).toBe('2026-12-10');
    expect(windows.timezone).toBe('Asia/Kolkata');
  });
});
