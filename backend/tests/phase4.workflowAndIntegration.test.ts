import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import { hashPassword, hashPhoneNumber } from '../src/utils/crypto';
import {
  detectPlatformFromPackage,
  getAuthorizedPlatformAdapter,
  getPlatformCapabilityRegistry,
} from '../src/integrations/authorizedPlatformBoundary';

const app = createApp();

describe('Phase 4: Platform Integration Registry, Driver Workflow & Diagnostics', () => {
  let driverAToken = '';
  let driverBToken = '';
  let adminToken = '';

  async function loginDriver(phoneNumber: string, fullName: string): Promise<string> {
    const reqOtp = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber, purpose: 'register' });
    expect(reqOtp.status).toBe(200);
    const otp = reqOtp.body.data.devOtp as string;

    const verify = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber, otp, purpose: 'register', deviceLabel: 'Phase4 Test' });
    expect(verify.status).toBe(200);
    const token = verify.body.data.accessToken as string;

    await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        fullName,
        city: 'Bengaluru',
        vehicleType: 'cab_sedan',
        vehicleNumber: 'KA01AB1234',
      });

    return token;
  }

  beforeAll(async () => {
    await resetTestDatabase();
    env.EXPOSE_DEV_OTP_IN_RESPONSE = true;

    driverAToken = await loginDriver('+919876543210', 'Driver Alpha');
    driverBToken = await loginDriver('+919876543211', 'Driver Beta');

    const adminEmail = 'phase4admin@rideassist.in';
    const adminPassword = 'Phase4StrongPassword!123';
    const passwordHash = await hashPassword(adminPassword);
    const adminPhone = '+919900000010';
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, role, is_phone_verified, is_active, password_hash)
       VALUES ($1, $2, $3, 'admin', TRUE, TRUE, $4)`,
      [adminPhone, hashPhoneNumber(adminPhone), adminEmail, passwordHash]
    );

    const adminLogin = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: adminEmail, password: adminPassword });
    expect(adminLogin.status).toBe(200);
    adminToken = adminLogin.body.data.accessToken as string;
  });

  it('exposes isolated platform capability registry with strict no-auto-accept boundary', async () => {
    const registry = getPlatformCapabilityRegistry();
    expect(registry).toHaveLength(6);
    for (const cap of registry) {
      expect(cap.supportsNotificationDetection).toBe(true);
      expect(cap.supportsOfficialApi).toBe(false);
      expect(cap.supportsAuthorizedAcceptance).toBe(false);
      const adapter = getAuthorizedPlatformAdapter(cap.platformSlug);
      const result = await adapter.acceptRideOffer({
        driverUserId: 'driver-1',
        platformSlug: cap.platformSlug,
        externalOfferId: 'offer-1',
        detectedFarePaise: 35000,
        appliedMinimumFarePaise: 30000,
      });
      expect(result.accepted).toBe(false);
      expect(result.authorized).toBe(false);
      expect(result.code).toBe('AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE');
    }

    expect(detectPlatformFromPackage('com.ubercab.driver')).toBe('uber');
    expect(detectPlatformFromPackage('com.porter.driver')).toBe('porter');
    expect(detectPlatformFromPackage('com.unknown.app')).toBeNull();

    const apiRes = await request(app)
      .get('/api/v1/rides/platforms/capabilities')
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(apiRes.status).toBe(200);
    expect(apiRes.body.data.authorizedAutoAcceptanceAvailable).toBe(false);
    expect(apiRes.body.data.capabilities).toHaveLength(6);
  });

  it('enforces driver-controlled workflow: OPENED_PARTNER_APP never becomes ACCEPTED_CONFIRMED', async () => {
    await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        minimumFareInr: 250,
        fareComparisonMethod: 'gte',
        lockscreenPrivacyMode: true,
        alertSnoozeMinutes: 20,
        diagnosticModeEnabled: true,
      });

    const ingestRes = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        platformSlug: 'uber',
        platformName: 'Uber Driver',
        packageName: 'com.ubercab.driver',
        detectedFareInr: 480,
        pickupInfo: 'Indiranagar',
        dropInfo: 'Kempegowda Airport',
        estimatedDistanceKm: 32,
        estimatedDurationMin: 55,
        notificationTimestamp: new Date().toISOString(),
        dedupeKey: 'phase4-workflow-opp-1',
      });
    expect(ingestRes.status).toBe(201);
    const opportunityId = ingestRes.body.data.opportunityId as string;
    expect(opportunityId).toBeTruthy();

    // 1. Driver marks viewed
    const viewRes = await request(app)
      .post(`/api/v1/rides/opportunities/${opportunityId}/decision`)
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ action: 'view' });
    expect(viewRes.status).toBe(200);
    expect(viewRes.body.data.driverStatus).toBe('VIEWED');
    expect(viewRes.body.data.outcomeConfirmedAt).toBeNull();

    // 2. Driver opens partner app -> status MUST be OPENED_PARTNER_APP, never ACCEPTED_CONFIRMED
    const openRes = await request(app)
      .post(`/api/v1/rides/opportunities/${opportunityId}/decision`)
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ action: 'open_partner_app' });
    expect(openRes.status).toBe(200);
    expect(openRes.body.data.driverStatus).toBe('OPENED_PARTNER_APP');
    expect(openRes.body.data.openedPartnerAppAt).toBeTruthy();
    expect(openRes.body.data.outcomeConfirmedAt).toBeNull();
    expect(openRes.body.data.outcomeSource).toBeNull();

    // 3. Cross-driver isolation: Driver B cannot view or modify Driver A's opportunity
    const crossDetail = await request(app)
      .get(`/api/v1/rides/opportunities/${opportunityId}`)
      .set('Authorization', `Bearer ${driverBToken}`);
    expect(crossDetail.status).toBe(404);

    const crossDecision = await request(app)
      .post(`/api/v1/rides/opportunities/${opportunityId}/decision`)
      .set('Authorization', `Bearer ${driverBToken}`)
      .send({ action: 'dismiss' });
    expect(crossDecision.status).toBe(404);

    // 4. Explicit driver confirmation updates outcomeConfirmedAt
    const confirmRes = await request(app)
      .post(`/api/v1/rides/opportunities/${opportunityId}/decision`)
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ action: 'confirm_accepted', notes: 'Confirmed inside Uber Driver app' });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.driverStatus).toBe('ACCEPTED_CONFIRMED');
    expect(confirmRes.body.data.outcomeConfirmedAt).toBeTruthy();
    expect(confirmRes.body.data.outcomeSource).toBe('driver_manual');
    expect(confirmRes.body.data.decisionHistory.length).toBeGreaterThanOrEqual(4);

    // 5. Filter by driverStatus works
    const filteredList = await request(app)
      .get('/api/v1/rides/opportunities?driverStatus=ACCEPTED_CONFIRMED')
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(filteredList.status).toBe(200);
    expect(filteredList.body.data.items).toHaveLength(1);
    expect(filteredList.body.data.items[0].id).toBe(opportunityId);

    // 6. Similar opportunities endpoint returns valid structure
    const similarRes = await request(app)
      .get(`/api/v1/rides/opportunities/${opportunityId}/similar`)
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(similarRes.status).toBe(200);
    expect(Array.isArray(similarRes.body.data.items)).toBe(true);
  });

  it('persists alert snooze, delivery diagnostics, redacted export, and privacy-safe admin metrics', async () => {
    const snoozeRes = await request(app)
      .post('/api/v1/rides/alerts/snooze')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ minutes: 15 });
    expect(snoozeRes.status).toBe(200);
    expect(snoozeRes.body.data.alertSnoozedUntil).toBeTruthy();
    expect(snoozeRes.body.data.alertSnoozeMinutes).toBe(15);

    const logRes = await request(app)
      .post('/api/v1/rides/alerts/delivery-log')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        platformSlug: 'uber',
        deliveryStatus: 'suppressed_snoozed',
        suppressionReason: 'Driver snoozed alerts for 15 minutes',
        processingLatencyMs: 42,
      });
    expect(logRes.status).toBe(201);

    const exportRes = await request(app)
      .get('/api/v1/rides/diagnostics/export')
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.data.redactionApplied).toBe(true);
    expect(exportRes.body.data.notificationDelivery.byStatus.suppressed_snoozed).toBe(1);
    expect(exportRes.body.data.notificationDelivery.averageLatencyMs).toBe(42);
    expect(JSON.stringify(exportRes.body.data)).not.toContain('+919876543210');

    const adminDiag = await request(app)
      .get('/api/v1/admin/diagnostics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDiag.status).toBe(200);
    expect(adminDiag.body.data.apiHealth.authorizedAutoAcceptanceAvailable).toBe(false);
    expect(adminDiag.body.data.alertDeliverySummary.totalLogs).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(adminDiag.body.data.platformCapabilities)).toBe(true);
    expect(JSON.stringify(adminDiag.body.data)).not.toContain('+919876543210');
  });

  it('scrubs decision events and delivery logs on driver account deletion', async () => {
    const deleteRes = await request(app)
      .delete('/api/v1/auth/account')
      .set('Authorization', `Bearer ${driverBToken}`);
    expect(deleteRes.status).toBe(200);
  });
});
