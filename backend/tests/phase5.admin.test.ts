import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { hashPassword, hashPhoneNumber } from '../src/utils/crypto';

const app = createApp();

describe('Phase 5 — Admin Dashboard Backend API, HttpOnly Cookie Auth & RBAC Tests', () => {
  let superAdminEmail = 'superadmin5@rideassist.in';
  let superAdminPw = 'SuperAdmin5!Pass2026';
  let superAdminToken = '';
  let superAdminCookies: string[] = [];

  let standardAdminEmail = 'opsadmin5@rideassist.in';
  let standardAdminPw = 'OpsAdmin5!Pass2026';
  let standardAdminToken = '';
  let standardAdminId = '';

  let driverToken = '';
  let driverId = '';
  let paymentTxId = '';

  beforeAll(async () => {
    await resetTestDatabase();

    // Seed super_admin
    const saPhone = '+919999905001';
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
      [saPhone, hashPhoneNumber(saPhone), superAdminEmail, await hashPassword(superAdminPw)]
    );

    // Seed standard admin
    const aPhone = '+919999905002';
    const adminInsert = await query<{ id: string }>(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'admin', TRUE, TRUE)
       RETURNING id`,
      [aPhone, hashPhoneNumber(aPhone), standardAdminEmail, await hashPassword(standardAdminPw)]
    );
    standardAdminId = adminInsert.rows[0].id;

    // Register a driver + profile + ride opportunity + payment transaction
    const otpReq = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '9876555001', purpose: 'register' });
    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: '9876555001', otp: otpReq.body.data.devOtp, purpose: 'register' });
    driverToken = verifyRes.body.data.accessToken;
    driverId = verifyRes.body.data.user.id;

    await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        fullName: 'Kiran Rao',
        city: 'Bengaluru',
        vehicleType: 'auto',
        preferredPlatformSlugs: ['uber', 'namma_yatri'],
      });

    // Configure min fare ₹300 and ingest two ride notifications (1 eligible, 1 rejected)
    await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ minimumFareInr: 300 });

    const nowIso = new Date().toISOString();
    await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Trip Request',
        rawBody: 'Estimated fare ₹420 • 8 km',
        pickupInfo: 'Indiranagar',
        dropInfo: 'Whitefield',
        notificationTimestamp: nowIso,
      });

    await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        packageName: 'com.rapido.rider',
        rawTitle: 'Ride Alert',
        rawBody: 'Fare ₹180 • 4 km',
        pickupInfo: 'HSR Layout',
        notificationTimestamp: nowIso,
      });

    // Seed a verified captured payment transaction directly for read/detail/refund RBAC testing
    const planRes = await query<{ id: string }>(
      `SELECT id FROM subscription_plans WHERE code = 'monthly_199' LIMIT 1`
    );
    const txRes = await query<{ id: string }>(
      `INSERT INTO payment_transactions
         (user_id, plan_id, razorpay_order_id, razorpay_payment_id, razorpay_signature,
          amount_paise, currency, status, verified_server_side, webhook_verified, paid_at)
       VALUES ($1, $2, 'order_phase5_001', 'pay_phase5_001', 'secret_sig_must_never_leak',
               19900, 'INR', 'captured', TRUE, TRUE, NOW())
       RETURNING id`,
      [driverId, planRes.rows[0].id]
    );
    paymentTxId = txRes.rows[0].id;
  });

  it('Sets HttpOnly SameSite cookie on admin login, supports cookie refresh rotation, and clears on logout', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: superAdminEmail, password: superAdminPw });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.accessToken).toBeTruthy();
    expect(loginRes.body.data.authMode).toBe('httponly_refresh_cookie');
    // Refresh token must NOT be leaked in JSON body for browser admin login
    expect(loginRes.body.data.refreshToken).toBeUndefined();

    const setCookies = loginRes.headers['set-cookie'];
    expect(Array.isArray(setCookies)).toBe(true);
    const cookieHeader = (setCookies as string[]).join('; ');
    expect(cookieHeader).toContain('rideassist_admin_refresh=');
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=Lax');

    superAdminToken = loginRes.body.data.accessToken;
    superAdminCookies = setCookies as string[];

    // Cookie-based refresh works with empty body and rotates the session
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', superAdminCookies)
      .send({});

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeTruthy();
    expect(refreshRes.body.data.refreshToken).toBeUndefined();
    const rotatedCookies = refreshRes.headers['set-cookie'] as string[];
    expect(rotatedCookies.join('; ')).toContain('rideassist_admin_refresh=');

    // Old access token must be rejected after session rotation
    const staleRes = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(staleRes.status).toBe(401);

    superAdminToken = refreshRes.body.data.accessToken;
    superAdminCookies = rotatedCookies;

    // Sign in standard admin for subsequent RBAC tests
    const opsLogin = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: standardAdminEmail, password: standardAdminPw });
    expect(opsLogin.status).toBe(200);
    standardAdminToken = opsLogin.body.data.accessToken;
  });

  it('Blocks drivers from all admin endpoints and blocks standard admin from super_admin-only routes', async () => {
    const driverOverview = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(driverOverview.status).toBe(403);

    const driverRidesAdmin = await request(app)
      .get('/api/v1/admin/ride-activity')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(driverRidesAdmin.status).toBe(403);

    // Standard admin CAN access overview & payment details
    const opsOverview = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${standardAdminToken}`);
    expect(opsOverview.status).toBe(200);

    // Standard admin CANNOT list or create admin users or initiate refunds (super_admin only)
    const opsAdminUsers = await request(app)
      .get('/api/v1/admin/admin-users')
      .set('Authorization', `Bearer ${standardAdminToken}`);
    expect(opsAdminUsers.status).toBe(403);

    const opsCreateAdmin = await request(app)
      .post('/api/v1/admin/admin-users')
      .set('Authorization', `Bearer ${standardAdminToken}`)
      .send({
        email: 'unauth@rideassist.in',
        phoneNumber: '9888811111',
        password: 'ValidPassword!2026',
        role: 'admin',
      });
    expect(opsCreateAdmin.status).toBe(403);

    const opsRefund = await request(app)
      .post(`/api/v1/admin/payments/${paymentTxId}/refund`)
      .set('Authorization', `Bearer ${standardAdminToken}`)
      .send({ reason: 'Unauthorized refund test' });
    expect(opsRefund.status).toBe(403);
  });

  it('Returns real SQL-sourced overview KPIs and all 6 chart series', async () => {
    const res = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${superAdminToken}`);

    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.totalRegisteredDrivers).toBe(1);
    expect(d.activeDrivers).toBe(1);
    expect(d.newRegistrationsLast7d).toBe(1);
    expect(d.totalVerifiedPayments).toBe(1);
    expect(d.monthlyRevenueInr).toBe(199);
    expect(d.totalRideOpportunitiesProcessed).toBe(2);
    expect(d.totalEligibleRideAlerts).toBe(1);

    expect(d.charts.dailyRegistrations).toHaveLength(14);
    expect(d.charts.monthlyRegistrations).toHaveLength(6);
    expect(d.charts.monthlyRevenue).toHaveLength(6);
    expect(d.charts.subscriptionDistribution.length).toBeGreaterThanOrEqual(4);
    expect(d.charts.paymentStatusBreakdown.find((x: { status: string }) => x.status === 'Successful').count).toBe(1);
    expect(d.charts.rideOpportunitiesByPlatform.length).toBe(2);
  });

  it('Supports driver filters, driver detail view, ride activity filters, and sanitized payment details', async () => {
    // Filter drivers by city + vehicleType
    const filteredDrivers = await request(app)
      .get('/api/v1/admin/drivers?city=Bengaluru&vehicleType=auto&search=Kiran')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(filteredDrivers.status).toBe(200);
    expect(filteredDrivers.body.data.items).toHaveLength(1);
    expect(filteredDrivers.body.data.items[0].preferredPlatforms).toContain('Uber Driver');

    // Driver detail
    const detail = await request(app)
      .get(`/api/v1/admin/drivers/${driverId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.profile.fullName).toBe('Kiran Rao');
    expect(detail.body.data.recentRideActivity).toHaveLength(2);
    expect(detail.body.data.payments).toHaveLength(1);

    // Ride activity filtered by eligibility
    const eligibleOnly = await request(app)
      .get('/api/v1/admin/ride-activity?eligibility=eligible&platform=Uber')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(eligibleOnly.status).toBe(200);
    expect(eligibleOnly.body.data.items).toHaveLength(1);
    expect(eligibleOnly.body.data.items[0].detectedFareInr).toBe(420);
    expect(eligibleOnly.body.data.items[0].earningsVerified).toBe(false);

    // Payment detail never leaks razorpaySignature
    const payDetail = await request(app)
      .get(`/api/v1/admin/payments/${paymentTxId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(payDetail.status).toBe(200);
    expect(payDetail.body.data.orderId).toBe('order_phase5_001');
    expect(payDetail.body.data.verifiedServerSide).toBe(true);
    expect(payDetail.body.data.webhookVerified).toBe(true);
    expect(JSON.stringify(payDetail.body.data)).not.toContain('secret_sig_must_never_leak');
  });

  it('Allows super_admin to manage admin accounts, change own password, list sessions, and logout cleanly', async () => {
    // Create new admin user
    const created = await request(app)
      .post('/api/v1/admin/admin-users')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({
        email: 'support.lead@rideassist.in',
        phoneNumber: '9888855555',
        password: 'SupportLead!Pass2026',
        role: 'admin',
      });
    expect(created.status).toBe(201);
    expect(created.body.data.role).toBe('admin');

    // List admin users
    const listRes = await request(app)
      .get('/api/v1/admin/admin-users')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.length).toBe(3);

    // Suspend standardAdmin -> their active token is immediately revoked
    const suspendRes = await request(app)
      .patch(`/api/v1/admin/admin-users/${standardAdminId}/status`)
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ isActive: false });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.sessionsRevoked).toBe(true);

    const revokedAdminCall = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${standardAdminToken}`);
    expect([401, 403]).toContain(revokedAdminCall.status);

    // Active sessions list
    const sessionsRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(sessionsRes.status).toBe(200);
    expect(sessionsRes.body.data.some((s: { isCurrent: boolean }) => s.isCurrent)).toBe(true);

    // Change admin password
    const badPwChange = await request(app)
      .post('/api/v1/auth/admin/change-password')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ currentPassword: 'WrongPassword!', newPassword: 'NewSuperAdmin!2026' });
    expect(badPwChange.status).toBe(400);

    const okPwChange = await request(app)
      .post('/api/v1/auth/admin/change-password')
      .set('Authorization', `Bearer ${superAdminToken}`)
      .send({ currentPassword: superAdminPw, newPassword: 'NewSuperAdmin!2026' });
    expect(okPwChange.status).toBe(200);

    // Logout clears cookie and revokes current session
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(logoutRes.status).toBe(200);
    expect((logoutRes.headers['set-cookie'] as string[]).join('; ')).toContain('Max-Age=0');

    const postLogout = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(postLogout.status).toBe(401);
  });
});
