import crypto from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import { RazorpayGateway, RazorpayPaymentEntity, setRazorpayGatewayForTesting } from '../src/config/razorpay';
import {
  computeRazorpayOrderSignature,
  computeRazorpayWebhookSignature,
} from '../src/services/paymentService';
import {
  getEntitlementPublicKeySpkiBase64,
  verifySignedEntitlementLease,
} from '../src/services/subscriptionService';
import {
  evaluateRouteMatch,
  extractFareFromNotificationText,
  extractRouteLocations,
} from '../src/utils/fareFilter';
import { hashPassword, hashPhoneNumber } from '../src/utils/crypto';

const app = createApp();

const TEST_KEY_ID = 'rzp_test_p0_suite';
const TEST_KEY_SECRET = 'p0_test_razorpay_key_secret_for_hmac_verification';
const TEST_WEBHOOK_SECRET = 'p0_test_razorpay_webhook_secret_for_hmac';

let orderSeq = 100;
let refundSeq = 1;
const mockPayments = new Map<string, RazorpayPaymentEntity>();

const p0Gateway: RazorpayGateway = {
  async createOrder(params) {
    return {
      id: `order_p0_${orderSeq++}`,
      amount: params.amount,
      currency: params.currency,
      receipt: params.receipt,
      status: 'created',
    };
  },
  async fetchPayment(paymentId) {
    const found = mockPayments.get(paymentId);
    if (!found) throw new Error(`Missing mock payment ${paymentId}`);
    return found;
  },
  async capturePayment(paymentId, amountPaise, currency) {
    const cur = mockPayments.get(paymentId);
    const next: RazorpayPaymentEntity = {
      id: paymentId,
      order_id: cur?.order_id ?? '',
      amount: amountPaise,
      currency,
      status: 'captured',
    };
    mockPayments.set(paymentId, next);
    return next;
  },
  async createRefund(paymentId, amountPaise) {
    return {
      id: `rfnd_p0_${refundSeq++}`,
      payment_id: paymentId,
      amount: amountPaise ?? 0,
      currency: 'INR',
      status: 'processed',
    };
  },
};

describe('P0 Remediation — Asymmetric Entitlements, Route/Fare Hardening, OTP/Payment/Refund Concurrency & Admin Security', () => {
  beforeAll(async () => {
    env.RAZORPAY_KEY_ID = TEST_KEY_ID;
    env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
    env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    env.OTP_RESEND_COOLDOWN_SECONDS = 0;
    setRazorpayGatewayForTesting(p0Gateway);
    await resetTestDatabase();
  });

  afterAll(() => {
    setRazorpayGatewayForTesting(null);
  });

  it('P0-4: Rejects fare false positives and enforces directional route extraction & reversed-route rejection', () => {
    // Fare false positives reported in audit
    expect(extractFareFromNotificationText('Uber', 'Festive offer 50% off').valid).toBe(false);
    expect(extractFareFromNotificationText('Rapido', 'Total 5 trips left today').valid).toBe(false);
    expect(extractFareFromNotificationText('Ola', 'Fare -50 adjustment').valid).toBe(false);
    expect(extractFareFromNotificationText('inDrive', '-50 rupees discount').valid).toBe(false);
    expect(extractFareFromNotificationText('Promo', 'Offer unlocked ₹500').valid).toBe(false);

    // Valid Indian currency formats including "300 rs."
    expect(extractFareFromNotificationText('Uber', 'Est. fare ₹420 • Majestic → Electronic City').fareInr).toBe(420);
    expect(extractFareFromNotificationText('Rapido', 'Ride fare 300 rs.').fareInr).toBe(300);

    // Structured route extraction
    const extractedArrow = extractRouteLocations('Uber Ride', 'Bengaluru Majestic → Electronic City • ₹420');
    expect(extractedArrow.pickupLocation).toBe('Bengaluru Majestic');
    expect(extractedArrow.destinationLocation).toBe('Electronic City');

    const extractedLabeled = extractRouteLocations('Rapido', 'Pickup: Indiranagar Metro • Drop: Kempegowda Airport • ₹550');
    expect(extractedLabeled.pickupLocation).toBe('Indiranagar Metro');
    expect(extractedLabeled.destinationLocation).toBe('Kempegowda Airport');

    // Configured From -> To: Forward route MATCHES
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        rawText: 'Bengaluru Majestic → Electronic City',
      })
    ).toEqual({ status: 'matched', passes: true });

    // REVERSED ROUTE MUST NOT MATCH
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        rawText: 'Electronic City → Bengaluru Majestic',
      })
    ).toEqual({ status: 'mismatch', passes: false });

    // Missing destination MUST return route_info_unavailable (never false match)
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        rawText: 'Bengaluru Majestic',
      })
    ).toEqual({ status: 'route_info_unavailable', passes: false });

    // Short 2-char token ("MG Road") must NOT match "Airport Road"
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'MG Road',
        toLocation: null,
        rawText: 'Airport Road',
      })
    ).toEqual({ status: 'mismatch', passes: false });
  });

  it('P0-5A: Invalidates stale OTPs on new request and guarantees single-use under concurrent verify-otp calls', async () => {
    const phone = '9876588001';
    const first = await request(app).post('/api/v1/auth/request-otp').send({ phoneNumber: phone, purpose: 'register' });
    expect(first.status).toBe(200);
    const staleOtp = first.body.data.devOtp;

    // Requesting a fresh OTP must immediately invalidate staleOtp
    const second = await request(app).post('/api/v1/auth/request-otp').send({ phoneNumber: phone, purpose: 'register' });
    expect(second.status).toBe(200);
    const freshOtp = second.body.data.devOtp;

    // Concurrent verification of the exact same fresh OTP: strictly ONE may succeed
    const results = await Promise.all([
      request(app).post('/api/v1/auth/verify-otp').send({ phoneNumber: phone, otp: freshOtp, purpose: 'register' }),
      request(app).post('/api/v1/auth/verify-otp').send({ phoneNumber: phone, otp: freshOtp, purpose: 'register' }),
      request(app).post('/api/v1/auth/verify-otp').send({ phoneNumber: phone, otp: freshOtp, purpose: 'register' }),
    ]);

    const okCount = results.filter((r) => r.status === 200).length;
    const failCount = results.filter((r) => r.status === 400).length;
    expect(okCount).toBe(1);
    expect(failCount).toBe(2);

    // Stale OTP #1 MUST remain rejected even after OTP #2 was consumed
    const staleAttempt = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: phone, otp: staleOtp, purpose: 'register' });
    expect(staleAttempt.status).toBe(400);
  });

  it('P0-2 & P0-5B/C: Enforces asymmetric ECDSA lease verification, concurrent webhook idempotency & cumulative multi-partial refund revocation', async () => {
    const phone = '9876588002';
    const otp = await request(app).post('/api/v1/auth/request-otp').send({ phoneNumber: phone, purpose: 'register' });
    const auth = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: phone, otp: otp.body.data.devOtp, purpose: 'register' });
    expect(auth.status).toBe(200);
    const driverToken = auth.body.data.accessToken;
    const driverId = auth.body.data.user.id;

    // Verify ECDSA P-256 asymmetric signature with exported SPKI public key
    const lease = auth.body.data.subscription.entitlement;
    const pubSpki = getEntitlementPublicKeySpkiBase64();
    expect(verifySignedEntitlementLease(lease, 5_000, driverId, pubSpki).valid).toBe(true);
    // Wrong keypair must fail
    const roguePub = crypto
      .generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      .publicKey.export({ type: 'spki', format: 'der' })
      .toString('base64');
    expect(verifySignedEntitlementLease(lease, 5_000, driverId, roguePub).reason).toBe('INVALID_LEASE_SIGNATURE');
    // Wrong account must fail
    expect(verifySignedEntitlementLease(lease, 5_000, '11111111-1111-1111-1111-111111111111', pubSpki).reason).toBe(
      'ACCOUNT_MISMATCH'
    );

    // Create ₹199 monthly order
    const ordRes = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ planCode: 'monthly_199', explicitConsent: true, idempotencyKey: 'p0_idem_monthly_1' });
    expect(ordRes.status).toBe(201);
    const { orderId, transactionId } = ordRes.body.data;

    // Reusing idempotencyKey for a DIFFERENT plan must be rejected with 409
    const wrongPlanReplay = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ planCode: 'yearly_1999', explicitConsent: true, idempotencyKey: 'p0_idem_monthly_1' });
    expect(wrongPlanReplay.status).toBe(409);

    // Capture payment via concurrent webhooks (only 1 active subscription created, duplicates return 200 duplicate:true)
    const payId = 'pay_p0_monthly_001';
    mockPayments.set(payId, { id: payId, order_id: orderId, amount: 19900, currency: 'INR', status: 'captured' });

    const capturedPayload = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: payId, order_id: orderId, amount: 19900, currency: 'INR' } } },
    });
    const capturedSig = computeRazorpayWebhookSignature(capturedPayload, TEST_WEBHOOK_SECRET);

    const whConcurrent = await Promise.all([
      request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', capturedSig)
        .set('x-razorpay-event-id', 'evt_p0_capture_1')
        .send(capturedPayload),
      request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', capturedSig)
        .set('x-razorpay-event-id', 'evt_p0_capture_1')
        .send(capturedPayload),
    ]);
    expect(whConcurrent.every((r) => r.status === 200)).toBe(true);
    expect(whConcurrent.filter((r) => r.body.data.duplicate === false).length).toBe(1);
    expect(whConcurrent.filter((r) => r.body.data.duplicate === true).length).toBe(1);

    // Multi-partial refund webhook test: Refund #1 = ₹100 (10000p), Refund #2 = ₹99 (9900p) -> total 19900p = FULL REFUND -> subscription MUST be revoked!
    const ref1Payload = JSON.stringify({
      event: 'refund.processed',
      payload: { refund: { entity: { id: 'rfnd_part_1', payment_id: payId, amount: 10000, status: 'processed' } } },
    });
    const r1 = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', computeRazorpayWebhookSignature(ref1Payload, TEST_WEBHOOK_SECRET))
      .set('x-razorpay-event-id', 'evt_p0_ref_1')
      .send(ref1Payload);
    expect(r1.status).toBe(200);

    // After 1st partial refund (10000 / 19900), subscription is still active
    const subMid = await request(app)
      .get('/api/v1/subscriptions/current')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(subMid.body.data.hasAccess).toBe(true);

    // 2nd partial refund (9900p) brings cumulative total to 19900p -> MUST flip transaction to 'refunded' and revoke subscription!
    const ref2Payload = JSON.stringify({
      event: 'refund.processed',
      payload: { refund: { entity: { id: 'rfnd_part_2', payment_id: payId, amount: 9900, status: 'processed' } } },
    });
    const r2 = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', computeRazorpayWebhookSignature(ref2Payload, TEST_WEBHOOK_SECRET))
      .set('x-razorpay-event-id', 'evt_p0_ref_2')
      .send(ref2Payload);
    expect(r2.status).toBe(200);

    const subAfterFull = await request(app)
      .get('/api/v1/subscriptions/current')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(subAfterFull.body.data.hasAccess).toBe(false);
    expect(subAfterFull.body.data.status).toBe('refunded');

    // Verify payment_transactions reflects cumulative 19900 paise
    const txCheck = await query<{ status: string; refunded_amount_paise: number }>(
      'SELECT status, refunded_amount_paise FROM payment_transactions WHERE id = $1',
      [transactionId]
    );
    expect(txCheck.rows[0].status).toBe('refunded');
    expect(Number(txCheck.rows[0].refunded_amount_paise)).toBe(19900);
  });

  it('P0-5D/E: Enforces admin lockout, blocks admin self-delete via /auth/account, writes audit logs, and closes paywall bypasses', async () => {
    // Seed super_admin
    const adminEmail = 'p0.superadmin@rideassist.in';
    const adminPhone = '+919999988001';
    const adminPw = 'SuperSecureAdmin!2026';
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
      [adminPhone, hashPhoneNumber(adminPhone), adminEmail, await hashPassword(adminPw)]
    );

    // 4 wrong passwords -> 401, 5th wrong password -> 429 ADMIN_ACCOUNT_LOCKED
    for (let i = 0; i < 4; i++) {
      const bad = await request(app)
        .post('/api/v1/auth/admin-login')
        .send({ email: adminEmail, password: 'WrongPassword123!' });
      expect(bad.status).toBe(401);
      expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
    }
    const locked = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: adminEmail, password: 'WrongPassword123!' });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('ADMIN_ACCOUNT_LOCKED');

    // Even correct password is blocked while locked
    const blockedValid = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: adminEmail, password: adminPw });
    expect(blockedValid.status).toBe(429);

    // Unlock admin in DB and sign in
    await query(
      `UPDATE users SET admin_failed_login_attempts = 0, admin_locked_until = NULL WHERE LOWER(email) = $1`,
      [adminEmail]
    );
    const loginOk = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: adminEmail, password: adminPw });
    expect(loginOk.status).toBe(200);
    const adminToken = loginOk.body.data.accessToken;

    // Admin MUST be blocked from driver-facing DELETE /api/v1/auth/account
    const selfDeleteAttempt = await request(app)
      .delete('/api/v1/auth/account')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(selfDeleteAttempt.status).toBe(403);
    expect(selfDeleteAttempt.body.error.code).toBe('FORBIDDEN');

    // Create a driver, complete profile, expire trial, then verify paywall blocks all premium mutations
    const phone = '9876588009';
    const dOtp = await request(app).post('/api/v1/auth/request-otp').send({ phoneNumber: phone, purpose: 'register' });
    const dAuth = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: phone, otp: dOtp.body.data.devOtp, purpose: 'register' });
    const dToken = dAuth.body.data.accessToken;
    const dUserId = dAuth.body.data.user.id;

    await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${dToken}`)
      .send({ fullName: 'Paywall Test Driver', city: 'Bengaluru', vehicleType: 'auto' });

    await query(
      `UPDATE user_subscriptions SET starts_at = NOW() - INTERVAL '30 hours', expires_at = NOW() - INTERVAL '1 hour' WHERE user_id = $1`,
      [dUserId]
    );

    // Expired driver cannot mutate fareComparisonMethod, notificationDelaySeconds, or locationFilterEnabled
    const prefBypass1 = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${dToken}`)
      .send({ fareComparisonMethod: 'gt' });
    expect(prefBypass1.status).toBe(403);
    expect(prefBypass1.body.error.code).toBe('SUBSCRIPTION_REQUIRED');

    const prefBypass2 = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${dToken}`)
      .send({ locationFilterEnabled: true, fromLocation: 'Majestic', toLocation: 'Airport' });
    expect(prefBypass2.status).toBe(403);

    // Expired driver cannot bypass platform paywall via PUT /auth/profile
    const platformBypass = await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${dToken}`)
      .send({
        fullName: 'Paywall Test Driver',
        city: 'Bengaluru',
        vehicleType: 'auto',
        preferredPlatformSlugs: ['uber', 'ola'],
      });
    expect(platformBypass.status).toBe(403);
    expect(platformBypass.body.error.code).toBe('SUBSCRIPTION_REQUIRED');

    // Admin suspends driver -> audit log recorded & retrievable by super_admin
    const suspRes = await request(app)
      .patch(`/api/v1/admin/drivers/${dUserId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(suspRes.status).toBe(200);

    const logsRes = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.data.some((l: { action: string; targetId: string }) => l.action === 'driver.suspended' && l.targetId === dUserId)).toBe(true);
  });

  it('P0-5C: Blocks concurrent/over-balance admin refunds accurately using payment_refunds ledger', async () => {
    const phone = '9876588010';
    const otp = await request(app).post('/api/v1/auth/request-otp').send({ phoneNumber: phone, purpose: 'register' });
    const auth = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: phone, otp: otp.body.data.devOtp, purpose: 'register' });
    const dToken = auth.body.data.accessToken;

    const ord = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${dToken}`)
      .send({ planCode: 'monthly_199', explicitConsent: true });
    const { orderId, transactionId } = ord.body.data;
    const payId = 'pay_p0_concurrent_ref';
    mockPayments.set(payId, { id: payId, order_id: orderId, amount: 19900, currency: 'INR', status: 'captured' });

    const verify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${dToken}`)
      .send({
        razorpayOrderId: orderId,
        razorpayPaymentId: payId,
        razorpaySignature: computeRazorpayOrderSignature(orderId, payId, TEST_KEY_SECRET),
      });
    expect(verify.status).toBe(200);

    // Sign in super_admin
    const adminLogin = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: 'p0.superadmin@rideassist.in', password: 'SuperSecureAdmin!2026' });
    const adminToken = adminLogin.body.data.accessToken;

    // Two concurrent ₹120 refunds on a ₹199 payment (240 > 199): strictly ONE succeeds, second MUST fail!
    const concurrentRefunds = await Promise.all([
      request(app)
        .post(`/api/v1/admin/payments/${transactionId}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ amountPaise: 12000, reason: 'Partial refund A' }),
      request(app)
        .post(`/api/v1/admin/payments/${transactionId}/refund`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ amountPaise: 12000, reason: 'Partial refund B' }),
    ]);

    expect(concurrentRefunds.filter((r) => r.status === 200).length).toBe(1);
    expect(concurrentRefunds.filter((r) => r.status === 400).length).toBe(1);

    // Remaining balance is exactly 7900 paise -> refunding 7900 completes full refund & revokes subscription
    const finalRef = await request(app)
      .post(`/api/v1/admin/payments/${transactionId}/refund`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amountPaise: 7900, reason: 'Remaining balance refund' });
    expect(finalRef.status).toBe(200);
    expect(finalRef.body.data.status).toBe('refunded');
    expect(finalRef.body.data.refundedAmountPaise).toBe(19900);
    expect(finalRef.body.data.subscriptionRevoked).toBe(true);
  });
});
