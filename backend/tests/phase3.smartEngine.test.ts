import fs from 'fs';
import path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { resetTestDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import {
  evaluateSmartRideOpportunity,
  OPPORTUNITY_ALGORITHM_VERSION,
  rankOpportunities,
} from '../src/utils/opportunityEngine';
import { hashPassword, hashPhoneNumber } from '../src/utils/crypto';
import { query } from '../src/config/database';

const app = createApp();

interface GoldenFixtureFile {
  algorithmVersion: string;
  cases: Array<{
    id: string;
    packageName: string;
    title: string;
    body: string;
    preferences: {
      minimumFareInr: number;
      maximumFareInr: number | null;
      fareComparisonMethod: 'gte' | 'gt' | 'eq';
      locationFilterEnabled: boolean;
      fromLocation: string | null;
      toLocation: string | null;
      minimumFarePerKmInr: number | null;
      maxDistanceKm: number | null;
      maxDurationMin: number | null;
      minimumOpportunityScore: number;
    };
    expected: {
      detectedFarePaise: number | null;
      distanceKm: number | null;
      durationMin: number | null;
      farePerKmInr: number | null;
      routeMatchStatus: string;
      classification: string;
      shouldAlertDriver: boolean;
      scoreMin: number;
      scoreMax: number;
    };
  }>;
}

const fixtures = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '../../shared/phase3_golden_fixtures.json'), 'utf8')
) as GoldenFixtureFile;

async function registerDriver(phone: string) {
  const reqRes = await request(app)
    .post('/api/v1/auth/request-otp')
    .send({ phoneNumber: phone, purpose: 'register' });
  const verRes = await request(app)
    .post('/api/v1/auth/verify-otp')
    .send({ phoneNumber: phone, otp: reqRes.body.data.devOtp, purpose: 'register' });
  return {
    token: verRes.body.data.accessToken as string,
    userId: verRes.body.data.user.id as string,
  };
}

describe('Phase 3 — Smart Ride Detection, Scoring Engine, Classification, History & Admin Diagnostics', () => {
  beforeAll(async () => {
    (env as { OTP_RESEND_COOLDOWN_SECONDS: number }).OTP_RESEND_COOLDOWN_SECONDS = 0;
    await resetTestDatabase();
  });

  it('Matches every shared golden fixture deterministically (scoring, classification, paise, distance, duration)', () => {
    expect(OPPORTUNITY_ALGORITHM_VERSION).toBe(fixtures.algorithmVersion);
    for (const c of fixtures.cases) {
      const res = evaluateSmartRideOpportunity(
        {
          packageName: c.packageName,
          title: c.title,
          body: c.body,
        },
        c.preferences
      );
      expect(res.detectedFarePaise, c.id).toBe(c.expected.detectedFarePaise);
      expect(res.distanceKm, c.id).toBe(c.expected.distanceKm);
      expect(res.durationMin, c.id).toBe(c.expected.durationMin);
      expect(res.farePerKmInr, c.id).toBe(c.expected.farePerKmInr);
      expect(res.routeMatchStatus, c.id).toBe(c.expected.routeMatchStatus);
      expect(res.classification, c.id).toBe(c.expected.classification);
      expect(res.shouldAlertDriver, c.id).toBe(c.expected.shouldAlertDriver);
      expect(res.score, c.id).toBeGreaterThanOrEqual(c.expected.scoreMin);
      expect(res.score, c.id).toBeLessThanOrEqual(c.expected.scoreMax);
      expect(res.algorithmVersion, c.id).toBe(OPPORTUNITY_ALGORITHM_VERSION);

      // Determinism: identical input always yields identical score & classification
      const repeat = evaluateSmartRideOpportunity(
        { packageName: c.packageName, title: c.title, body: c.body },
        c.preferences
      );
      expect(repeat.score).toBe(res.score);
      expect(repeat.classification).toBe(res.classification);
    }
  });

  it('Ranks opportunities deterministically by eligibility, score descending, and fare descending', () => {
    const ranked = rankOpportunities([
      { isEligible: false, score: 35, detectedFarePaise: 50000, detectedAt: '2026-12-10T10:00:00Z' },
      { isEligible: true, score: 72, detectedFarePaise: 36000, detectedAt: '2026-12-10T10:01:00Z' },
      { isEligible: true, score: 94, detectedFarePaise: 52000, detectedAt: '2026-12-10T09:59:00Z' },
    ]);
    expect(ranked.map((r) => r.score)).toEqual([94, 72, 35]);
  });

  it('Persists smart preferences & opportunities, deduplicates repeats, enforces cross-driver ownership, and exposes driver + admin diagnostics without PII', async () => {
    const driverA = await registerDriver('+919876543301');
    const driverB = await registerDriver('+919876543302');

    // Update smart preferences
    const prefRes = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverA.token}`)
      .send({
        minimumFareInr: 300,
        maximumFareInr: 2000,
        fareComparisonMethod: 'gte',
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        minimumFarePerKmInr: 20,
        maxDistanceKm: 30,
        maxDurationMin: 75,
        minimumOpportunityScore: 50,
      });
    expect(prefRes.status).toBe(200);
    expect(prefRes.body.data.maximumFareInr).toBe(2000);
    expect(prefRes.body.data.minimumFarePerKmInr).toBe(20);
    expect(prefRes.body.data.minimumOpportunityScore).toBe(50);

    // Ingest strong opportunity
    const ing1 = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverA.token}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Uber Driver',
        rawBody: 'Est. fare ₹520 • Bengaluru Majestic → Electronic City • 18 km • 42 min',
      });
    expect(ing1.status).toBe(201);
    expect(ing1.body.data.classification).toBe('STRONG_MATCH');
    expect(ing1.body.data.score).toBeGreaterThanOrEqual(80);
    expect(ing1.body.data.shouldAlertDriver).toBe(true);
    const oppId = ing1.body.data.opportunityId as string;

    // Duplicate repeat suppressed without creating duplicate alert
    const dup = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverA.token}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Uber Driver',
        rawBody: 'Est. fare ₹520 • Bengaluru Majestic → Electronic City • 18 km • 42 min',
      });
    expect(dup.status).toBe(201);
    expect(dup.body.data.duplicate).toBe(true);
    expect(dup.body.data.classification).toBe('DUPLICATE');
    expect(dup.body.data.shouldAlertDriver).toBe(false);

    // Driver A can read own history, detail, analytics, and diagnostics; Driver B gets 404 on Driver A's detail
    const histRes = await request(app)
      .get('/api/v1/rides/opportunities?classification=STRONG_MATCH&minScore=70')
      .set('Authorization', `Bearer ${driverA.token}`);
    expect(histRes.status).toBe(200);
    expect(histRes.body.data.items).toHaveLength(1);
    expect(histRes.body.data.items[0].id).toBe(oppId);

    const detailOwn = await request(app)
      .get(`/api/v1/rides/opportunities/${oppId}`)
      .set('Authorization', `Bearer ${driverA.token}`);
    expect(detailOwn.status).toBe(200);
    expect(detailOwn.body.data.explanation.recommendation).toBeTruthy();

    const detailCross = await request(app)
      .get(`/api/v1/rides/opportunities/${oppId}`)
      .set('Authorization', `Bearer ${driverB.token}`);
    expect(detailCross.status).toBe(404);

    const analyticsRes = await request(app)
      .get('/api/v1/rides/opportunities/analytics')
      .set('Authorization', `Bearer ${driverA.token}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.totalDetected).toBe(1);
    expect(analyticsRes.body.data.strongMatches).toBe(1);
    expect(analyticsRes.body.data.outcomeDisclaimer).toContain('NOT confirmed accepted');

    const driverDiag = await request(app)
      .get('/api/v1/rides/diagnostics')
      .set('Authorization', `Bearer ${driverA.token}`);
    expect(driverDiag.status).toBe(200);
    expect(driverDiag.body.data.authorizedAutoAcceptanceAvailable).toBe(false);

    // Admin diagnostics endpoint returns aggregated metrics without exposing driver phones or raw text
    const adminPass = await hashPassword('Phase3AdminPass!2026');
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ('+919999988877', $1, 'phase3admin@rideassist.in', $2, 'admin', TRUE, TRUE)`,
      [hashPhoneNumber('+919999988877'), adminPass],
      { role: 'system_auth' }
    );
    const adminLogin = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: 'phase3admin@rideassist.in', password: 'Phase3AdminPass!2026' });
    const adminToken = adminLogin.body.data.accessToken as string;

    const adminDiag = await request(app)
      .get('/api/v1/admin/diagnostics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDiag.status).toBe(200);
    expect(adminDiag.body.data.totalEvaluatedOpportunities).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(adminDiag.body.data);
    expect(serialized).not.toContain('9876543301');
    expect(serialized).not.toContain('Est. fare');

    // Driver cannot access admin diagnostics (403)
    const driverAdminDiag = await request(app)
      .get('/api/v1/admin/diagnostics')
      .set('Authorization', `Bearer ${driverA.token}`);
    expect(driverAdminDiag.status).toBe(403);

    // Invalid UUID on opportunity detail returns clean 400 (not 500)
    const badId = await request(app)
      .get('/api/v1/rides/opportunities/not-a-valid-uuid')
      .set('Authorization', `Bearer ${driverA.token}`);
    expect(badId.status).toBe(400);

    // Deleting Driver A scrubs private pickup_area/destination_area from ride_opportunities
    const delA = await request(app)
      .delete('/api/v1/auth/account')
      .set('Authorization', `Bearer ${driverA.token}`);
    expect(delA.status).toBe(200);
    const scrubbedOpp = await query<{ pickup_area: string | null; destination_area: string | null }>(
      `SELECT pickup_area, destination_area FROM ride_opportunities WHERE id = $1`,
      [oppId],
      { role: 'system_auth' }
    );
    expect(scrubbedOpp.rows[0].pickup_area).toBeNull();
    expect(scrubbedOpp.rows[0].destination_area).toBeNull();
  });

  it('External Validation — Independently verifies exact weighted math and handles rapid 30-event burst performance', async () => {
    // Independent hand-calculated boundary check for strong_match_full_details_uber:
    // farePaise=52000, minPaise=30000 -> ratio=1.733 (>=1.5 => 92) + farePerKm(28.89 >= 25 => +8) => fareScore=100
    // routeScore=100 (matched), confidence=0.98 (90 + 5 + 3) => confidenceScore=98, detailScore=100 (20+25+25+15+15)
    // Weighted = round((100*45 + 100*25 + 98*15 + 100*15)/100) = round(9970/100) = 100
    const exactStrong = evaluateSmartRideOpportunity(
      {
        packageName: 'com.ubercab.driver',
        title: 'Uber Driver',
        body: 'Est. fare ₹520 • Bengaluru Majestic → Electronic City • 18 km • 42 min',
      },
      {
        minimumFareInr: 300,
        fareComparisonMethod: 'gte',
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
      }
    );
    expect(exactStrong.explanation.fareScore).toBe(100);
    expect(exactStrong.explanation.routeScore).toBe(100);
    expect(exactStrong.explanation.confidenceScore).toBe(98);
    expect(exactStrong.explanation.detailScore).toBe(100);
    expect(exactStrong.score).toBe(100);

    // Burst benchmark: 30 distinct opportunities evaluated in-process
    const burstDriver = await registerDriver('+919876543309');
    const t0 = performance.now();
    for (let i = 0; i < 30; i++) {
      const res = await request(app)
        .post('/api/v1/rides/notifications')
        .set('Authorization', `Bearer ${burstDriver.token}`)
        .send({
          packageName: 'com.ubercab.driver',
          rawTitle: 'Uber Driver',
          rawBody: `Est. fare ₹${320 + i} • Indiranagar → Electronic City • 12 km • 25 min`,
          dedupeKey: `burst_key_${i}`,
        });
      expect(res.status).toBe(201);
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(10_000);

    const paged = await request(app)
      .get('/api/v1/rides/opportunities?page=2&limit=10&sortBy=score')
      .set('Authorization', `Bearer ${burstDriver.token}`);
    expect(paged.status).toBe(200);
    expect(paged.body.data.items).toHaveLength(10);
    expect(paged.body.data.pagination.total).toBe(30);
    expect(paged.body.data.pagination.hasMore).toBe(true);
  });
});
