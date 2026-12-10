import { performance } from 'perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { env, parseEnv } from '../src/config/env';
import {
  RazorpayGateway,
  RazorpayPaymentEntity,
  setRazorpayGatewayForTesting,
} from '../src/config/razorpay';
import { computeRazorpayOrderSignature } from '../src/services/paymentService';
import { verifySignedEntitlementLease } from '../src/services/subscriptionService';
import { hashPassword, hashPhoneNumber } from '../src/utils/crypto';

const app = createApp();

const TEST_KEY_ID = 'rzp_test_phase6_e2e';
const TEST_KEY_SECRET = 'phase6_e2e_test_secret_key_for_hmac_only';
const TEST_WEBHOOK_SECRET = 'phase6_e2e_test_webhook_secret_only';

let seqOrder = 1;
const mockRazorpayPayments = new Map<string, RazorpayPaymentEntity>();

const phase6RazorpayGateway: RazorpayGateway = {
  async createOrder(params) {
    return {
      id: `order_p6_${seqOrder++}`,
      amount: params.amount,
      currency: params.currency,
      receipt: params.receipt,
      status: 'created',
    };
  },
  async fetchPayment(paymentId) {
    const found = mockRazorpayPayments.get(paymentId);
    if (!found) throw new Error(`Unknown payment ${paymentId}`);
    return found;
  },
  async capturePayment(paymentId, amountPaise, currency) {
    const existing = mockRazorpayPayments.get(paymentId);
    const updated: RazorpayPaymentEntity = {
      id: paymentId,
      order_id: existing?.order_id ?? '',
      amount: amountPaise,
      currency,
      status: 'captured',
    };
    mockRazorpayPayments.set(paymentId, updated);
    return updated;
  },
  async createRefund(paymentId, amountPaise) {
    return {
      id: `rfnd_p6_${Date.now()}`,
      payment_id: paymentId,
      amount: amountPaise ?? 0,
      currency: 'INR',
      status: 'processed',
    };
  },
};

describe('Phase 6 — Complete End-to-End Journeys (A–F), OWASP Security & Performance Tests', () => {
  let driverAToken = '';
  let driverARefresh = '';
  let driverAId = '';
  let driverAActivityId = '';
  let driverATicketId = '';
  let monthlyPaymentTxId = '';

  let driverBToken = '';

  let superAdminToken = '';
  let superAdminCookies: string[] = [];
  let opsAdminToken = '';

  beforeAll(async () => {
    env.RAZORPAY_KEY_ID = TEST_KEY_ID;
    env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
    env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    setRazorpayGatewayForTesting(phase6RazorpayGateway);

    await resetTestDatabase();

    // Seed super_admin and standard admin accounts
    const saPhone = '+919999906001';
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
      [saPhone, hashPhoneNumber(saPhone), 'super6@rideassist.in', await hashPassword('Super6!Pass2026')]
    );

    const aPhone = '+919999906002';
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'admin', TRUE, TRUE)`,
      [aPhone, hashPhoneNumber(aPhone), 'ops6@rideassist.in', await hashPassword('Ops6!Pass2026')]
    );
  });

  afterAll(() => {
    setRazorpayGatewayForTesting(null);
  });

  it('Journey A — New Driver: Registration → OTP → Profile Setup → 24h Free Trial → Dashboard', async () => {
    const otpReq = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '9876566001', purpose: 'register' });
    expect(otpReq.status).toBe(200);
    expect(otpReq.body.data.devOtp).toMatch(/^\d{6}$/);

    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({
        phoneNumber: '9876566001',
        otp: otpReq.body.data.devOtp,
        purpose: 'register',
        deviceLabel: 'Pixel-7-E2E',
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.trialGranted).toBe(true);
    expect(verifyRes.body.data.subscription.status).toBe('trial');
    expect(verifyRes.body.data.subscription.hasAccess).toBe(true);

    driverAToken = verifyRes.body.data.accessToken;
    driverARefresh = verifyRes.body.data.refreshToken;
    driverAId = verifyRes.body.data.user.id;

    // Profile Setup
    const profRes = await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        fullName: 'Vikram Shetty',
        city: 'Bengaluru',
        vehicleType: 'auto',
        vehicleNumber: 'KA01AB1234',
        preferredPlatformSlugs: ['uber', 'rapido', 'namma_yatri'],
      });
    expect(profRes.status).toBe(200);
    expect(profRes.body.data.profile.fullName).toBe('Vikram Shetty');

    // Dashboard bootstrap calls
    const [meRes, subRes, prefsRes, platsRes, analyticsRes] = await Promise.all([
      request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${driverAToken}`),
      request(app).get('/api/v1/subscriptions/current').set('Authorization', `Bearer ${driverAToken}`),
      request(app).get('/api/v1/rides/preferences').set('Authorization', `Bearer ${driverAToken}`),
      request(app).get('/api/v1/rides/platforms').set('Authorization', `Bearer ${driverAToken}`),
      request(app).get('/api/v1/rides/analytics').set('Authorization', `Bearer ${driverAToken}`),
    ]);

    expect(meRes.status).toBe(200);
    expect(subRes.status).toBe(200);
    expect(verifySignedEntitlementLease(subRes.body.data.entitlement, 1000).valid).toBe(true);
    expect(prefsRes.status).toBe(200);
    expect(platsRes.status).toBe(200);
    expect(platsRes.body.data).toHaveLength(6);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.daily.verifiedEarningsInr).toBeNull();
  });

  it('Journey C — Fare Alert: Min fare ₹300 → Supported ingestion → Eligible/Rejected/Duplicate/Invalid handling', async () => {
    const prefUpdate = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ minimumFareInr: 300, assistantActive: true });
    expect(prefUpdate.status).toBe(200);
    expect(prefUpdate.body.data.minimumFareInr).toBe(300);

    const nowIso = new Date().toISOString();

    // Below minimum fare (₹250) -> Rejected
    const lowRes = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        packageName: 'com.rapido.rider',
        rawTitle: 'Captain Ride',
        rawBody: 'Est. fare ₹250 • 5 km',
        notificationTimestamp: nowIso,
      });
    expect(lowRes.status).toBe(201);
    expect(lowRes.body.data.isEligible).toBe(false);
    expect(lowRes.body.data.shouldAlertDriver).toBe(false);

    // At/above minimum fare (₹350) -> Eligible
    const highRes = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Uber Trip Request',
        rawBody: 'Total ₹350 • Airport Road',
        pickupInfo: 'Indiranagar',
        dropInfo: 'Kempegowda Airport',
        notificationTimestamp: nowIso,
      });
    expect(highRes.status).toBe(201);
    expect(highRes.body.data.isEligible).toBe(true);
    expect(highRes.body.data.shouldAlertDriver).toBe(true);
    driverAActivityId = highRes.body.data.activityId;

    // Duplicate within 30s window -> Suppressed
    const dupRes = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Uber Trip Request',
        rawBody: 'Total ₹350 • Airport Road',
        pickupInfo: 'Indiranagar',
        notificationTimestamp: nowIso,
      });
    expect([200, 201]).toContain(dupRes.status);
    expect(dupRes.body.data.duplicate).toBe(true);

    // Promotional / non-ride text -> Gracefully rejected without alerting driver
    const promoRes = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Daily Bonus',
        rawBody: 'Earn ₹500 bonus after 10 trips',
        notificationTimestamp: nowIso,
      });
    expect(promoRes.status).toBe(200);
    expect(promoRes.body.data.accepted).toBe(false);
    expect(promoRes.body.data.isEligible).toBe(false);
    expect(promoRes.body.data.shouldAlertDriver).toBe(false);
  });

  it('Journey B — Subscription Purchase: Monthly Order → Invalid Sig Rejected → Verified Payment → Active Entitlement', async () => {
    const orderRes = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ planCode: 'monthly_199', explicitConsent: true, idempotencyKey: 'p6_monthly_001' });
    expect(orderRes.status).toBe(201);
    const { orderId, amountPaise, transactionId } = orderRes.body.data;
    expect(amountPaise).toBe(19900);
    monthlyPaymentTxId = transactionId;

    // Invalid signature rejected
    const badVerify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        razorpayOrderId: orderId,
        razorpayPaymentId: 'pay_p6_bad',
        razorpaySignature: '0000000000000000000000000000000000000000',
      });
    expect(badVerify.status).toBe(400);
    expect(badVerify.body.error.code).toBe('INVALID_SIGNATURE');

    // Genuine test-mode signature + server-to-server payment fetch -> Activated
    const payId = 'pay_p6_monthly_001';
    mockRazorpayPayments.set(payId, {
      id: payId,
      order_id: orderId,
      amount: 19900,
      currency: 'INR',
      status: 'captured',
    });
    const validSig = computeRazorpayOrderSignature(orderId, payId, TEST_KEY_SECRET);

    const okVerify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        razorpayOrderId: orderId,
        razorpayPaymentId: payId,
        razorpaySignature: validSig,
      });
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.data.verified).toBe(true);
    expect(okVerify.body.data.subscription.planCode).toBe('monthly_199');
    expect(okVerify.body.data.subscription.status).toBe('active');
    expect(verifySignedEntitlementLease(okVerify.body.data.subscription.entitlement, 1000).valid).toBe(true);
  });

  it('Journey D — Subscription Expiration → Premium Access Blocked → Yearly Renewal Restores Access', async () => {
    // Expire active subscription in DB
    await query(
      `UPDATE user_subscriptions
       SET starts_at = NOW() - INTERVAL '32 days', expires_at = NOW() - INTERVAL '1 hour'
       WHERE user_id = $1`,
      [driverAId]
    );

    const expiredSub = await request(app)
      .get('/api/v1/subscriptions/current')
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(expiredSub.status).toBe(200);
    expect(expiredSub.body.data.hasAccess).toBe(false);
    expect(expiredSub.body.data.status).toBe('expired');

    // Premium endpoints strictly blocked with 403 SUBSCRIPTION_REQUIRED
    const blockedActivity = await request(app)
      .get('/api/v1/rides/activity')
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(blockedActivity.status).toBe(403);
    expect(blockedActivity.body.error.code).toBe('SUBSCRIPTION_REQUIRED');

    const blockedEnable = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ assistantActive: true });
    expect(blockedEnable.status).toBe(403);

    // Turning assistant OFF remains permitted when expired
    const allowedDisable = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ assistantActive: false });
    expect(allowedDisable.status).toBe(200);

    // Driver renews with Yearly ₹1,999 plan
    const renewOrder = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ planCode: 'yearly_1999', explicitConsent: true, idempotencyKey: 'p6_yearly_001' });
    expect(renewOrder.status).toBe(201);
    const { orderId } = renewOrder.body.data;
    const payId = 'pay_p6_yearly_001';
    mockRazorpayPayments.set(payId, {
      id: payId,
      order_id: orderId,
      amount: 199900,
      currency: 'INR',
      status: 'captured',
    });
    const sig = computeRazorpayOrderSignature(orderId, payId, TEST_KEY_SECRET);

    const renewVerify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({ razorpayOrderId: orderId, razorpayPaymentId: payId, razorpaySignature: sig });
    expect(renewVerify.status).toBe(200);
    expect(renewVerify.body.data.subscription.planCode).toBe('yearly_1999');
    expect(renewVerify.body.data.subscription.hasAccess).toBe(true);

    // Premium route works again immediately
    const restoredActivity = await request(app)
      .get('/api/v1/rides/activity')
      .set('Authorization', `Bearer ${driverAToken}`);
    expect(restoredActivity.status).toBe(200);
  });

  it('Journey E — Admin Operations: Login → Dashboard → Driver Search → Subscription → Payment → Ride Activity → Support', async () => {
    // Driver A opens a support ticket
    const ticketCreate = await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${driverAToken}`)
      .send({
        category: 'billing',
        subject: 'Invoice copy request',
        description: 'Please provide receipt details for my yearly subscription.',
      });
    expect(ticketCreate.status).toBe(201);
    driverATicketId = ticketCreate.body.data.id;

    // Super Admin login (HttpOnly cookie)
    const saLogin = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: 'super6@rideassist.in', password: 'Super6!Pass2026' });
    expect(saLogin.status).toBe(200);
    superAdminToken = saLogin.body.data.accessToken;
    superAdminCookies = saLogin.headers['set-cookie'] as string[];
    expect(superAdminCookies.join('; ')).toContain('HttpOnly');

    // Standard admin login
    const opsLogin = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: 'ops6@rideassist.in', password: 'Ops6!Pass2026' });
    expect(opsLogin.status).toBe(200);
    opsAdminToken = opsLogin.body.data.accessToken;

    const overview = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(overview.status).toBe(200);
    expect(overview.body.data.totalRegisteredDrivers).toBe(1);
    expect(overview.body.data.totalVerifiedPayments).toBe(2);
    expect(overview.body.data.totalNetRevenueInr).toBe(2198);

    const drivers = await request(app)
      .get('/api/v1/admin/drivers?search=Vikram&city=Bengaluru')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(drivers.status).toBe(200);
    expect(drivers.body.data.items).toHaveLength(1);

    const subs = await request(app)
      .get('/api/v1/admin/subscriptions?planCode=yearly_1999')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(subs.status).toBe(200);
    expect(subs.body.data.items.length).toBeGreaterThanOrEqual(1);

    const payDetail = await request(app)
      .get(`/api/v1/admin/payments/${monthlyPaymentTxId}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(payDetail.status).toBe(200);
    expect(payDetail.body.data.verifiedServerSide).toBe(true);
    expect(payDetail.body.data.razorpaySignature).toBeUndefined();

    const rides = await request(app)
      .get('/api/v1/admin/ride-activity?eligibility=eligible')
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(rides.status).toBe(200);
    expect(rides.body.data.items).toHaveLength(1);

    const resolveTicket = await request(app)
      .patch(`/api/v1/admin/support-tickets/${driverATicketId}`)
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({ status: 'resolved', adminResponse: 'Payment verified and recorded in Payment History.' });
    expect(resolveTicket.status).toBe(200);
    expect(resolveTicket.body.data.status).toBe('resolved');
  });

  it('Journey F — OWASP Security: RBAC, Cross-Driver IDOR, SQLi, Helmet Headers, CORS & Refresh Replay', async () => {
    // Register Driver B for cross-driver IDOR isolation tests
    const otpB = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '9876566002', purpose: 'register' });
    const verifyB = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: '9876566002', otp: otpB.body.data.devOtp, purpose: 'register' });
    driverBToken = verifyB.body.data.accessToken;

    // 1. Driver -> Admin denied (403)
    const driverToAdmin = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${driverBToken}`);
    expect(driverToAdmin.status).toBe(403);

    // 2. Standard admin -> Super admin operation denied (403)
    const opsToRefund = await request(app)
      .post(`/api/v1/admin/payments/${monthlyPaymentTxId}/refund`)
      .set('Authorization', `Bearer ${opsAdminToken}`)
      .send({ reason: 'Privilege escalation attempt' });
    expect(opsToRefund.status).toBe(403);

    // 3. Cross-driver IDOR: Driver B cannot read Driver A's ticket or mutate Driver A's ride activity
    const idorTicket = await request(app)
      .get(`/api/v1/support/tickets/${driverATicketId}`)
      .set('Authorization', `Bearer ${driverBToken}`);
    expect(idorTicket.status).toBe(404);

    const idorActivity = await request(app)
      .patch(`/api/v1/rides/activity/${driverAActivityId}`)
      .set('Authorization', `Bearer ${driverBToken}`)
      .send({ status: 'driver_marked_completed' });
    expect(idorActivity.status).toBe(404);

    // 4. SQL injection payloads safely parameterized
    const sqliSearch = await request(app)
      .get(`/api/v1/admin/drivers?search=${encodeURIComponent("' OR '1'='1'; DROP TABLE users;--")}`)
      .set('Authorization', `Bearer ${superAdminToken}`);
    expect(sqliSearch.status).toBe(200);
    expect(sqliSearch.body.data.items).toHaveLength(0);

    // Confirm users table intact after SQLi attempt
    const usersCheck = await query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    expect(Number(usersCheck.rows[0].count)).toBeGreaterThanOrEqual(4);

    // 5. Security headers (Helmet) + CORS denylist
    const healthRes = await request(app).get('/health');
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['x-powered-by']).toBeUndefined();

    const evilCors = await request(app)
      .get('/health')
      .set('Origin', 'https://attacker.invalid');
    expect(evilCors.status).toBe(403);
    expect(evilCors.body.error.code).toBe('CORS_ORIGIN_DENIED');

    // 6. Refresh-token replay revokes entire session family
    const rotated = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: driverARefresh });
    expect(rotated.status).toBe(200);
    const freshAccess = rotated.body.data.accessToken;

    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: driverARefresh });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // Fresh access token from the compromised family is also revoked immediately
    const postReplay = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${freshAccess}`);
    expect(postReplay.status).toBe(401);

    // 7. Production env guardrails enforce HTTPS-only CORS and mandatory RLS
    const sA = 'a'.repeat(40);
    const sB = 'b'.repeat(40);
    const sC = 'c'.repeat(40);
    const sD = 'd'.repeat(40);
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://u:p@db.example.com:5432/rideassist',
        DB_ENFORCE_RLS: 'false',
        JWT_ACCESS_SECRET: sA,
        JWT_REFRESH_SECRET: sB,
        OTP_HMAC_SECRET: sC,
        ENTITLEMENT_SIGNING_SECRET: sD,
        OTP_MODE: 'msg91',
        RAZORPAY_KEY_ID: 'rzp_live_123456',
        RAZORPAY_KEY_SECRET: 'live_sec_123456',
        RAZORPAY_WEBHOOK_SECRET: 'live_wh_123456',
        CORS_ALLOWED_ORIGINS: 'https://admin.rideassist.in',
      })
    ).toThrow(/DB_ENFORCE_RLS/);

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://u:p@db.example.com:5432/rideassist',
        JWT_ACCESS_SECRET: sA,
        JWT_REFRESH_SECRET: sB,
        OTP_HMAC_SECRET: sC,
        ENTITLEMENT_SIGNING_SECRET: sD,
        OTP_MODE: 'msg91',
        RAZORPAY_KEY_ID: 'rzp_live_123456',
        RAZORPAY_KEY_SECRET: 'live_sec_123456',
        RAZORPAY_WEBHOOK_SECRET: 'live_wh_123456',
        CORS_ALLOWED_ORIGINS: 'http://admin.rideassist.in',
      })
    ).toThrow(/https:\/\//);
  });

  it('Performance Benchmark — Measures actual response times with 150 seeded drivers and paginated queries', async () => {
    // Seed 150 synthetic load-test drivers directly in pg-mem
    for (let i = 1; i <= 150; i += 1) {
      const phone = `+9190001${String(i).padStart(5, '0')}`;
      const u = await query<{ id: string }>(
        `INSERT INTO users (phone_number, phone_hash, role, is_phone_verified, is_active)
         VALUES ($1, $2, 'driver', TRUE, TRUE) RETURNING id`,
        [phone, hashPhoneNumber(phone)]
      );
      await query(
        `INSERT INTO driver_profiles (user_id, full_name, city, vehicle_type, profile_completed)
         VALUES ($1, $2, $3, 'auto', TRUE)`,
        [u.rows[0].id, `LoadDriver_${i}`, i % 2 === 0 ? 'Bengaluru' : 'Hyderabad']
      );
    }

    const t0 = performance.now();
    const health = await request(app).get('/health');
    const healthMs = Math.round((performance.now() - t0) * 100) / 100;
    expect(health.status).toBe(200);

    const t1 = performance.now();
    const overview = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${superAdminToken}`);
    const overviewMs = Math.round((performance.now() - t1) * 100) / 100;
    expect(overview.status).toBe(200);
    expect(overview.body.data.totalRegisteredDrivers).toBe(152);

    const t2 = performance.now();
    const page1 = await request(app)
      .get('/api/v1/admin/drivers?page=1&limit=25')
      .set('Authorization', `Bearer ${superAdminToken}`);
    const driversPageMs = Math.round((performance.now() - t2) * 100) / 100;
    expect(page1.status).toBe(200);
    expect(page1.body.data.items).toHaveLength(25);
    expect(page1.body.data.pagination.total).toBe(152);
    expect(page1.body.data.pagination.hasMore).toBe(true);

    const t3 = performance.now();
    const searchRes = await request(app)
      .get('/api/v1/admin/drivers?search=LoadDriver_120')
      .set('Authorization', `Bearer ${superAdminToken}`);
    const searchMs = Math.round((performance.now() - t3) * 100) / 100;
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.items).toHaveLength(1);

    // Emit measured performance telemetry for Phase 6 report
    console.info(
      `[PHASE6_PERF] health=${healthMs}ms overview(152_drivers)=${overviewMs}ms drivers_page25=${driversPageMs}ms driver_search=${searchMs}ms`
    );

    expect(healthMs).toBeLessThan(200);
    expect(overviewMs).toBeLessThan(500);
    expect(driversPageMs).toBeLessThan(500);
    expect(searchMs).toBeLessThan(500);
  });
});
