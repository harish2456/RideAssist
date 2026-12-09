import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { resetTestDatabase } from '../src/config/database';
import { evaluateFareThreshold, evaluateRouteMatch } from '../src/utils/fareFilter';

const app = createApp();

describe('Home, Fare Comparison (≥ / > / =), Delay, Location Filter, Vehicles & Subscription History', () => {
  let driverAToken = '';
  let driverBToken = '';
  let vehicleId = '';

  beforeAll(async () => {
    await resetTestDatabase();

    const otpA = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '9876577001', purpose: 'register' });
    const verA = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: '9876577001', otp: otpA.body.data.devOtp, purpose: 'register' });
    driverAToken = verA.body.data.accessToken;

    const otpB = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '9876577002', purpose: 'register' });
    const verB = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: '9876577002', otp: otpB.body.data.devOtp, purpose: 'register' });
    driverBToken = verB.body.data.accessToken;
  });

  it('Evaluates all three comparison methods (gte, gt, eq) accurately', () => {
    expect(evaluateFareThreshold(299, 300, 'gte').isEligible).toBe(false);
    expect(evaluateFareThreshold(300, 300, 'gte').isEligible).toBe(true);
    expect(evaluateFareThreshold(301, 300, 'gte').isEligible).toBe(true);

    expect(evaluateFareThreshold(300, 300, 'gt').isEligible).toBe(false);
    expect(evaluateFareThreshold(300.5, 300, 'gt').isEligible).toBe(true);

    expect(evaluateFareThreshold(299, 300, 'eq').isEligible).toBe(false);
    expect(evaluateFareThreshold(300, 300, 'eq').isEligible).toBe(true);
    expect(evaluateFareThreshold(301, 300, 'eq').isEligible).toBe(false);
  });

  it('Evaluates From/To location filtering honestly without false matches on missing route info', () => {
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: false,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
      })
    ).toEqual({ status: 'not_applicable', passes: true });

    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        pickupInfo: 'Bengaluru Majestic Bus Stand',
        dropInfo: 'Electronic City Phase 1',
      })
    ).toEqual({ status: 'matched', passes: true });

    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        pickupInfo: 'Indiranagar',
        dropInfo: 'Whitefield',
      })
    ).toEqual({ status: 'mismatch', passes: false });

    // Missing destination info MUST be marked route_info_unavailable, NEVER matched
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        pickupInfo: 'Bengaluru Majestic',
        dropInfo: null,
        rawText: 'Est. fare ₹400',
      })
    ).toEqual({ status: 'route_info_unavailable', passes: false });
  });

  it('Persists comparison method, 1-5s delay, and From/To route settings and applies them during ingestion', async () => {
    // Reject invalid delay outside 1..5
    const badDelay = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ notificationDelaySeconds: 6 });
    expect(badDelay.status).toBe(400);

    const savePrefs = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        minimumFareInr: 300,
        fareComparisonMethod: 'gt',
        notificationDelaySeconds: 3,
        locationFilterEnabled: true,
        fromLocation: 'Majestic',
        toLocation: 'Electronic City',
        filterConfigured: true,
      });
    expect(savePrefs.status).toBe(200);
    expect(savePrefs.body.data.fareComparisonMethod).toBe('gt');
    expect(savePrefs.body.data.notificationDelaySeconds).toBe(3);
    expect(savePrefs.body.data.locationFilterEnabled).toBe(true);
    expect(savePrefs.body.data.fromLocation).toBe('Majestic');
    expect(savePrefs.body.data.toLocation).toBe('Electronic City');

    const nowIso = new Date().toISOString();

    // Fare ₹300 fails '>' comparison even with matching route
    const exact300 = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Ride Request',
        rawBody: 'Fare ₹300',
        pickupInfo: 'Majestic',
        dropInfo: 'Electronic City',
        notificationTimestamp: nowIso,
      });
    expect(exact300.status).toBe(201);
    expect(exact300.body.data.isEligible).toBe(false);
    expect(exact300.body.data.appliedComparisonMethod).toBe('gt');

    // Fare ₹350 without drop info -> route_info_unavailable -> NOT eligible
    const missingDrop = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Ride Request',
        rawBody: 'Fare ₹350',
        pickupInfo: 'Majestic',
        notificationTimestamp: nowIso,
      });
    expect(missingDrop.status).toBe(201);
    expect(missingDrop.body.data.routeMatchStatus).toBe('route_info_unavailable');
    expect(missingDrop.body.data.isEligible).toBe(false);

    // Fare ₹350 with matching From + To -> Eligible
    const fullMatch = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Ride Request',
        rawBody: 'Fare ₹350',
        pickupInfo: 'Bengaluru Majestic',
        dropInfo: 'Electronic City Phase 1',
        notificationTimestamp: nowIso,
      });
    expect(fullMatch.status).toBe(201);
    expect(fullMatch.body.data.routeMatchStatus).toBe('matched');
    expect(fullMatch.body.data.isEligible).toBe(true);
  });

  it('Manages multiple driver vehicles with strict per-driver isolation and returns real subscription history', async () => {
    const v1 = await request(app)
      .post('/api/v1/vehicles')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        registrationNumber: 'ka 01 ab 1234',
        vehicleType: 'auto',
        vehicleModel: 'Bajaj RE Compact',
        status: 'active',
      });
    expect(v1.status).toBe(201);
    expect(v1.body.data.registrationNumber).toBe('KA01AB1234');
    expect(v1.body.data.isPrimary).toBe(true);
    vehicleId = v1.body.data.id;

    // Duplicate registration blocked
    const dup = await request(app)
      .post('/api/v1/vehicles')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        registrationNumber: 'KA01AB1234',
        vehicleType: 'auto',
        vehicleModel: 'Bajaj RE',
      });
    expect(dup.status).toBe(409);

    // Add second vehicle
    const v2 = await request(app)
      .post('/api/v1/vehicles')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        registrationNumber: 'KA03CD5678',
        vehicleType: 'cab_sedan',
        vehicleModel: 'Maruti Dzire Tour',
      });
    expect(v2.status).toBe(201);

    // Driver A lists 2 vehicles; Driver B lists 0 and cannot touch Driver A's vehicle
    const listA = await request(app)
      .get('/api/v1/vehicles')
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(listA.status).toBe(200);
    expect(listA.body.data).toHaveLength(2);

    const listB = await request(app)
      .get('/api/v1/vehicles')
      .set('Authorization', `Bearer ${driverBToken}`);
    expect(listB.status).toBe(200);
    expect(listB.body.data).toHaveLength(0);

    const idorDelete = await request(app)
      .delete(`/api/v1/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${driverBToken}`);
    expect(idorDelete.status).toBe(404);

    // Edit and delete own vehicle
    const edited = await request(app)
      .patch(`/api/v1/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ vehicleModel: 'Bajaj Maxima Z', status: 'maintenance' });
    expect(edited.status).toBe(200);
    expect(edited.body.data.vehicleModel).toBe('Bajaj Maxima Z');
    expect(edited.body.data.status).toBe('maintenance');

    const deleted = await request(app)
      .delete(`/api/v1/vehicles/${vehicleId}`)
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body.data.deleted).toBe(true);

    // Subscription history returns real 24h free trial record
    const subHistory = await request(app)
      .get('/api/v1/subscriptions/history')
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(subHistory.status).toBe(200);
    expect(subHistory.body.data).toHaveLength(1);
    expect(subHistory.body.data[0].planCode).toBe('free_trial_24h');
    expect(subHistory.body.data[0].amountPaidInr).toBe(0);
  });
});
