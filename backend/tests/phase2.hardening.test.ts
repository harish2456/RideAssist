import fs from 'fs';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { env } from '../src/config/env';
import { RazorpayGateway, RazorpayPaymentEntity, setRazorpayGatewayForTesting } from '../src/config/razorpay';
import {
  computeRazorpayOrderSignature,
  computeRazorpayWebhookSignature,
  initiateAdminRefund,
} from '../src/services/paymentService';
import { redactSensitiveMeta } from '../src/utils/logger';

const app = createApp();

const TEST_KEY_ID = 'rzp_test_phase2_suite';
const TEST_KEY_SECRET = 'phase2_test_razorpay_key_secret_hmac';
const TEST_WEBHOOK_SECRET = 'phase2_test_razorpay_webhook_secret_hmac';

let orderSeq = 500;
let refundSeq = 50;
const mockPayments = new Map<string, RazorpayPaymentEntity>();

const phase2Gateway: RazorpayGateway = {
  async createOrder(params) {
    return {
      id: `order_p2_${orderSeq++}`,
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
      id: `rfnd_p2_${refundSeq++}`,
      payment_id: paymentId,
      amount: amountPaise,
      status: 'processed',
    };
  },
};

async function registerDriver(phone: string, deviceLabel = 'POCO F6') {
  const reqRes = await request(app)
    .post('/api/v1/auth/request-otp')
    .send({ phoneNumber: phone, purpose: 'register' });
  expect(reqRes.status).toBe(200);
  const otp = reqRes.body.data.devOtp as string;

  const verRes = await request(app)
    .post('/api/v1/auth/verify-otp')
    .send({ phoneNumber: phone, otp, purpose: 'register', deviceLabel });
  expect(verRes.status).toBe(200);
  return {
    accessToken: verRes.body.data.accessToken as string,
    refreshToken: verRes.body.data.refreshToken as string,
    sessionId: verRes.body.data.sessionId as string,
    userId: verRes.body.data.user.id as string,
    trialGranted: verRes.body.data.trialGranted as boolean,
    subscription: verRes.body.data.subscription,
  };
}

describe('Phase 2 Hardening — Payment Integrity, Audit Trail, Session Revocation, Account Lifecycle & PII Redaction', () => {
  beforeAll(async () => {
    (env as { RAZORPAY_KEY_ID?: string }).RAZORPAY_KEY_ID = TEST_KEY_ID;
    (env as { RAZORPAY_KEY_SECRET?: string }).RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
    (env as { RAZORPAY_WEBHOOK_SECRET?: string }).RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    (env as { OTP_RESEND_COOLDOWN_SECONDS: number }).OTP_RESEND_COOLDOWN_SECONDS = 0;
    setRazorpayGatewayForTesting(phase2Gateway);
    await resetTestDatabase();
  });

  afterAll(() => {
    setRazorpayGatewayForTesting(null);
  });

  it('Reuses fresh pending orders without idempotencyKey, enforces order-status ownership, and writes append-only payment_audit_logs across full lifecycle', async () => {
    const driverA = await registerDriver('+919876541001');
    const driverB = await registerDriver('+919876541002');

    // 1. Duplicate pending-order protection (no idempotencyKey passed)
    const ord1 = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverA.accessToken}`)
      .send({ planCode: 'monthly_199', explicitConsent: true });
    expect(ord1.status).toBe(201);
    expect(ord1.body.data.idempotentReplay).toBe(false);

    const ord2 = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverA.accessToken}`)
      .send({ planCode: 'monthly_199', explicitConsent: true });
    expect(ord2.status).toBe(201);
    expect(ord2.body.data.idempotentReplay).toBe(true);
    expect(ord2.body.data.orderId).toBe(ord1.body.data.orderId);
    expect(ord2.body.data.transactionId).toBe(ord1.body.data.transactionId);

    const orderId = ord1.body.data.orderId as string;
    const transactionId = ord1.body.data.transactionId as string;

    // 2. Order status lookup: owner succeeds, Driver B is denied (404)
    const ownStatus = await request(app)
      .get(`/api/v1/payments/orders/${encodeURIComponent(orderId)}/status`)
      .set('Authorization', `Bearer ${driverA.accessToken}`);
    expect(ownStatus.status).toBe(200);
    expect(ownStatus.body.data.orderId).toBe(orderId);
    expect(ownStatus.body.data.status).toBe('created');
    expect(ownStatus.body.data.amountPaise).toBe(19900);

    const crossAccountStatus = await request(app)
      .get(`/api/v1/payments/orders/${encodeURIComponent(orderId)}/status`)
      .set('Authorization', `Bearer ${driverB.accessToken}`);
    expect(crossAccountStatus.status).toBe(404);

    // 3. Invalid signature writes signature_failed audit record without granting access
    const paymentId = 'pay_p2_monthly_001';
    const badSigRes = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverA.accessToken}`)
      .send({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: '0'.repeat(64),
      });
    expect(badSigRes.status).toBe(400);

    // 4. Genuine server-verified capture activates Monthly plan & logs payment_captured
    mockPayments.set(paymentId, {
      id: paymentId,
      order_id: orderId,
      amount: 19900,
      currency: 'INR',
      status: 'captured',
    });
    const validSig = computeRazorpayOrderSignature(orderId, paymentId, TEST_KEY_SECRET);
    const verRes = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverA.accessToken}`)
      .send({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        razorpaySignature: validSig,
      });
    expect(verRes.status).toBe(200);
    expect(verRes.body.data.verified).toBe(true);
    expect(verRes.body.data.subscription.planCode).toBe('monthly_199');
    expect(verRes.body.data.subscription.hasAccess).toBe(true);

    // Order status reflects server-verified capture
    const capturedStatus = await request(app)
      .get(`/api/v1/payments/orders/${encodeURIComponent(orderId)}/status`)
      .set('Authorization', `Bearer ${driverA.accessToken}`);
    expect(capturedStatus.status).toBe(200);
    expect(capturedStatus.body.data.status).toBe('captured');
    expect(capturedStatus.body.data.verifiedServerSide).toBe(true);

    // 5. Webhook payment.dispute.created is verified, deduplicated, and audited
    const disputeBody = JSON.stringify({
      event: 'payment.dispute.created',
      payload: {
        dispute: {
          entity: {
            id: 'disp_p2_001',
            payment_id: paymentId,
            amount: 19900,
            reason_code: 'fraud',
            status: 'open',
          },
        },
      },
    });
    const disputeSig = computeRazorpayWebhookSignature(disputeBody, TEST_WEBHOOK_SECRET);
    const disputeRes = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', disputeSig)
      .set('x-razorpay-event-id', 'evt_p2_dispute_001')
      .send(disputeBody);
    expect(disputeRes.status).toBe(200);
    expect(disputeRes.body.data.duplicate).toBe(false);

    // 6. Full refund revokes subscription and logs refund_initiated + refund_processed
    const refundResult = await initiateAdminRefund(transactionId, 19900, 'Customer requested full refund');
    expect(refundResult.status).toBe('refunded');
    expect(refundResult.subscriptionRevoked).toBe(true);

    // Verify complete append-only payment_audit_logs trail
    const auditRes = await query<{ event_type: string }>(
      `SELECT event_type FROM payment_audit_logs WHERE transaction_id = $1 ORDER BY created_at ASC`,
      [transactionId]
    );
    const events = auditRes.rows.map((r) => r.event_type);
    expect(events).toEqual([
      'order_created',
      'signature_failed',
      'payment_captured',
      'dispute_created',
      'refund_initiated',
      'refund_processed',
    ]);
  });

  it('Revokes all active sessions immediately via POST /api/v1/auth/logout-all across devices', async () => {
    const session1 = await registerDriver('+919876541003', 'Phone A');
    // Second login creates a second concurrent session for the same driver
    const req2 = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '+919876541003', purpose: 'login' });
    const ver2 = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({
        phoneNumber: '+919876541003',
        otp: req2.body.data.devOtp,
        purpose: 'login',
        deviceLabel: 'Phone B',
      });
    expect(ver2.status).toBe(200);
    const session2Access = ver2.body.data.accessToken as string;
    const session2Refresh = ver2.body.data.refreshToken as string;

    const logoutAllRes = await request(app)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${session1.accessToken}`);
    expect(logoutAllRes.status).toBe(200);
    expect(logoutAllRes.body.data.loggedOut).toBe(true);
    expect(logoutAllRes.body.data.allDevices).toBe(true);
    expect(logoutAllRes.body.data.revokedCount).toBeGreaterThanOrEqual(2);

    // Both access tokens and both refresh tokens are now rejected
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${session1.accessToken}`)).status
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${session2Access}`)).status
    ).toBe(401);
    expect(
      (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: session1.refreshToken })).status
    ).toBe(401);
    expect(
      (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: session2Refresh })).status
    ).toBe(401);
  });

  it('Enforces soft delete, revokes sessions/subscription/vehicles, preserves financial audit records, and blocks trial/data inheritance on re-registration', async () => {
    const phone = '+919876541004';
    const first = await registerDriver(phone);
    expect(first.trialGranted).toBe(true);

    // Add a vehicle & purchase a paid Monthly subscription
    const vehRes = await request(app)
      .post('/api/v1/vehicles')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .send({
        registrationNumber: 'KA01PH2001',
        vehicleType: 'auto',
        vehicleModel: 'Bajaj RE',
      });
    expect(vehRes.status).toBe(201);

    const ord = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .send({ planCode: 'monthly_199', explicitConsent: true });
    const orderId = ord.body.data.orderId as string;
    const payId = 'pay_p2_lifecycle_001';
    mockPayments.set(payId, {
      id: payId,
      order_id: orderId,
      amount: 19900,
      currency: 'INR',
      status: 'captured',
    });
    const sig = computeRazorpayOrderSignature(orderId, payId, TEST_KEY_SECRET);
    const ver = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${first.accessToken}`)
      .send({ razorpayOrderId: orderId, razorpayPaymentId: payId, razorpaySignature: sig });
    expect(ver.status).toBe(200);

    // Delete account
    const delRes = await request(app)
      .delete('/api/v1/auth/account')
      .set('Authorization', `Bearer ${first.accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);

    // Old access & refresh tokens are immediately rejected
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${first.accessToken}`)).status
    ).toBe(401);
    expect(
      (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken })).status
    ).toBe(401);

    // Financial records preserved for legal/audit obligations, while old subscription is cancelled & old vehicle is inactive
    const txCheck = await query<{ status: string }>(
      `SELECT status FROM payment_transactions WHERE razorpay_order_id = $1`,
      [orderId]
    );
    expect(txCheck.rows).toHaveLength(1);
    expect(txCheck.rows[0].status).toBe('captured');

    const oldSubCheck = await query<{ status: string }>(
      `SELECT status FROM user_subscriptions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [first.userId]
    );
    expect(oldSubCheck.rows[0].status).toBe('cancelled');

    const oldVehCheck = await query<{ status: string }>(
      `SELECT status FROM driver_vehicles WHERE user_id = $1`,
      [first.userId]
    );
    expect(oldVehCheck.rows[0].status).toBe('inactive');

    // Re-register with the exact same phone number -> brand new identity, NO free trial, NO inherited subscription or vehicles
    const rereg = await registerDriver(phone);
    expect(rereg.userId).not.toBe(first.userId);
    expect(rereg.trialGranted).toBe(false);
    expect(rereg.subscription.hasAccess).toBe(false);

    const reregVehicles = await request(app)
      .get('/api/v1/vehicles')
      .set('Authorization', `Bearer ${rereg.accessToken}`);
    expect(reregVehicles.status).toBe(200);
    expect(reregVehicles.body.data).toEqual([]);
  });

  it('Redacts PII and sensitive infrastructure/auth credentials in structured logger metadata', () => {
    const sanitized = redactSensitiveMeta({
      userId: 'user-123',
      phoneNumber: '+919876543210',
      email: 'driver@example.com',
      ipAddress: '192.168.1.50',
      cookie: 'rideassist_admin_refresh=secret',
      apiKey: 'sk_live_123',
      redis_url: 'redis://:pass@host:6379',
      database_url: 'postgresql://user:pass@host/db',
      signature: 'deadbeef',
      nested: {
        otp: '123456',
        authorization: 'Bearer abc.def.ghi',
        safeField: 'visible',
      },
    }) as Record<string, unknown>;

    expect(sanitized.userId).toBe('user-123');
    expect(sanitized.phoneNumber).toBe('[REDACTED]');
    expect(sanitized.email).toBe('[REDACTED]');
    expect(sanitized.ipAddress).toBe('[REDACTED]');
    expect(sanitized.cookie).toBe('[REDACTED]');
    expect(sanitized.apiKey).toBe('[REDACTED]');
    expect(sanitized.redis_url).toBe('[REDACTED]');
    expect(sanitized.database_url).toBe('[REDACTED]');
    expect(sanitized.signature).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).otp).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).authorization).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).safeField).toBe('visible');
  });

  it('Enforces hardened Android release network security, narrow ProGuard rules, and resource shrinking', () => {
    const repoRoot = path.resolve(__dirname, '../..');
    const proguard = fs.readFileSync(path.join(repoRoot, 'android/app/proguard-rules.pro'), 'utf8');
    expect(proguard).not.toContain('-keep class com.rideassist.app.**');
    expect(proguard).toContain('-keep class com.rideassist.app.RideAssistModule');

    const releaseNetSec = fs.readFileSync(
      path.join(repoRoot, 'android/app/src/main/res/xml/network_security_config.xml'),
      'utf8'
    );
    expect(releaseNetSec).toContain('cleartextTrafficPermitted="false"');
    expect(releaseNetSec).toContain('<certificates src="system" />');

    const appGradle = fs.readFileSync(path.join(repoRoot, 'android/app/build.gradle'), 'utf8');
    expect(appGradle).toContain('shrinkResources enableProguardInReleaseBuilds');
  });
});
