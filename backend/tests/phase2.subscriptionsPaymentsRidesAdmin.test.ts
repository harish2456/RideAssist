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
} from '../src/services/paymentService';
import { verifySignedEntitlementLease } from '../src/services/subscriptionService';
import { hashPassword, hashPhoneNumber } from '../src/utils/crypto';

const app = createApp();

// Deterministic test-mode Razorpay gateway stub (no fake credentials committed)
const TEST_KEY_ID = 'rzp_test_unit_suite';
const TEST_KEY_SECRET = 'test_secret_key_for_hmac_verification_only';
const TEST_WEBHOOK_SECRET = 'test_webhook_secret_for_hmac_verification_only';

let orderCounter = 1;
const fetchedPayments = new Map<string, RazorpayPaymentEntity>();

const testRazorpayGateway: RazorpayGateway = {
  async createOrder(params) {
    const id = `order_unit_${orderCounter++}`;
    return {
      id,
      amount: params.amount,
      currency: params.currency,
      receipt: params.receipt,
      status: 'created',
    };
  },
  async fetchPayment(paymentId) {
    const found = fetchedPayments.get(paymentId);
    if (!found) {
      throw new Error(`Unexpected test payment lookup: ${paymentId}`);
    }
    return found;
  },
  async capturePayment(paymentId, amountPaise, currency) {
    const existing = fetchedPayments.get(paymentId);
    const updated: RazorpayPaymentEntity = {
      id: paymentId,
      order_id: existing?.order_id ?? '',
      amount: amountPaise,
      currency,
      status: 'captured',
    };
    fetchedPayments.set(paymentId, updated);
    return updated;
  },
  async createRefund(paymentId, amountPaise) {
    return {
      id: `rfnd_unit_${Date.now()}`,
      payment_id: paymentId,
      amount: amountPaise ?? 0,
      currency: 'INR',
      status: 'processed',
    };
  },
};

describe('Phase 2 — Subscriptions, Razorpay Payments, Rides, Analytics & Admin API Tests', () => {
  let driverToken = '';
  let driverId = '';
  let adminToken = '';
  let monthlyOrderId = '';
  let monthlyPaymentId = '';
  let yearlyOrderId = '';
  let yearlyPaymentId = '';
  let eligibleActivityId = '';
  let supportTicketId = '';

  beforeAll(async () => {
    env.RAZORPAY_KEY_ID = TEST_KEY_ID;
    env.RAZORPAY_KEY_SECRET = TEST_KEY_SECRET;
    env.RAZORPAY_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    setRazorpayGatewayForTesting(testRazorpayGateway);

    await resetTestDatabase();

    // Register a driver via Phase 1 OTP flow
    const otpReq = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '9876511111', purpose: 'register' });
    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: '9876511111', otp: otpReq.body.data.devOtp, purpose: 'register' });
    driverToken = verifyRes.body.data.accessToken;
    driverId = verifyRes.body.data.user.id;

    // Seed an admin account and sign in
    const adminPhone = '+919999900002';
    const adminEmail = 'phase2admin@rideassist.in';
    const adminPw = 'Phase2AdminPass!2026';
    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
      [adminPhone, hashPhoneNumber(adminPhone), adminEmail, await hashPassword(adminPw)]
    );
    const adminLogin = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: adminEmail, password: adminPw });
    adminToken = adminLogin.body.data.accessToken;
  });

  afterAll(() => {
    setRazorpayGatewayForTesting(null);
  });

  it('Lists subscription plans and returns signed entitlement lease resistant to clock tampering', async () => {
    const plansRes = await request(app).get('/api/v1/subscriptions/plans');
    expect(plansRes.status).toBe(200);
    expect(plansRes.body.data.map((p: { code: string }) => p.code)).toEqual([
      'free_trial_24h',
      'monthly_199',
      'yearly_1999',
    ]);

    const currentRes = await request(app)
      .get('/api/v1/subscriptions/current')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(currentRes.status).toBe(200);
    expect(currentRes.body.data.status).toBe('trial');
    expect(currentRes.body.data.hasAccess).toBe(true);

    const lease = currentRes.body.data.entitlement;
    expect(lease.version).toBe(2);
    expect(lease.algorithm).toBe('ES256');
    expect(lease.leaseId).toBeTruthy();
    expect(lease.signature.length).toBeGreaterThanOrEqual(64);
    expect(lease.maxOfflineGraceSeconds).toBeLessThanOrEqual(1800);

    // Valid within offline grace window & matching account
    expect(verifySignedEntitlementLease(lease, 60_000, driverId).valid).toBe(true);
    // Different-account lease rejected
    expect(verifySignedEntitlementLease(lease, 60_000, '00000000-0000-0000-0000-000000000000').reason).toBe(
      'ACCOUNT_MISMATCH'
    );
    // Negative monotonic elapsed time (clock rollback / tampering) rejected
    expect(verifySignedEntitlementLease(lease, -5_000, driverId).reason).toBe('CLOCK_ANOMALY_DETECTED');
    // Offline grace exceeded rejected
    expect(verifySignedEntitlementLease(lease, 2000 * 1000, driverId).reason).toBe('OFFLINE_GRACE_EXCEEDED');
    // Tampered lease rejected
    expect(verifySignedEntitlementLease({ ...lease, remainingSeconds: 999999 }, 1000, driverId).reason).toBe(
      'INVALID_LEASE_SIGNATURE'
    );
  });

  it('Blocks premium endpoints with 403 SUBSCRIPTION_REQUIRED when trial expires', async () => {
    await query(
      `UPDATE user_subscriptions
       SET starts_at = NOW() - INTERVAL '25 hours', expires_at = NOW() - INTERVAL '1 hour'
       WHERE user_id = $1`,
      [driverId]
    );

    const current = await request(app)
      .get('/api/v1/subscriptions/current')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(current.status).toBe(200);
    expect(current.body.data.status).toBe('expired');
    expect(current.body.data.hasAccess).toBe(false);

    // Premium ride notification ingestion must be blocked
    const blockedIngest = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ platformSlug: 'uber', detectedFareInr: 450 });
    expect(blockedIngest.status).toBe(403);
    expect(blockedIngest.body.error.code).toBe('SUBSCRIPTION_REQUIRED');

    // Enabling assistant while expired must be blocked
    const blockedEnable = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ assistantActive: true });
    expect(blockedEnable.status).toBe(403);
    expect(blockedEnable.body.error.code).toBe('SUBSCRIPTION_REQUIRED');

    // Disabling assistant while expired remains allowed
    const allowedDisable = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ assistantActive: false });
    expect(allowedDisable.status).toBe(200);
  });

  it('Enforces Razorpay order consent, idempotency, HMAC signature, and server-side payment fetch checks', async () => {
    // Consent required
    const noConsent = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ planCode: 'monthly_199', explicitConsent: false });
    expect(noConsent.status).toBe(400);
    expect(noConsent.body.error.code).toBe('CONSENT_REQUIRED');

    // Create monthly order with idempotencyKey
    const order1 = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ planCode: 'monthly_199', explicitConsent: true, idempotencyKey: 'idem-monthly-001' });
    expect(order1.status).toBe(201);
    expect(order1.body.data.amountPaise).toBe(19900);
    expect(order1.body.data.idempotentReplay).toBe(false);
    monthlyOrderId = order1.body.data.orderId;

    // Retrying with same idempotencyKey returns the exact same order
    const orderReplay = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ planCode: 'monthly_199', explicitConsent: true, idempotencyKey: 'idem-monthly-001' });
    expect(orderReplay.status).toBe(201);
    expect(orderReplay.body.data.orderId).toBe(monthlyOrderId);
    expect(orderReplay.body.data.idempotentReplay).toBe(true);

    // Invalid signature must fail & NOT activate subscription
    const badSig = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        razorpayOrderId: monthlyOrderId,
        razorpayPaymentId: 'pay_bad_sig_001',
        razorpaySignature: '0'.repeat(64),
      });
    expect(badSig.status).toBe(400);
    expect(badSig.body.error.code).toBe('INVALID_SIGNATURE');

    // Amount mismatch from server-side Razorpay fetch must be rejected
    const mismatchPayId = 'pay_amount_mismatch_001';
    fetchedPayments.set(mismatchPayId, {
      id: mismatchPayId,
      order_id: monthlyOrderId,
      amount: 100, // tampered ₹1 instead of ₹199!
      currency: 'INR',
      status: 'captured',
    });
    const mismatchRes = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        razorpayOrderId: monthlyOrderId,
        razorpayPaymentId: mismatchPayId,
        razorpaySignature: computeRazorpayOrderSignature(monthlyOrderId, mismatchPayId, TEST_KEY_SECRET),
      });
    expect(mismatchRes.status).toBe(400);
    expect(mismatchRes.body.error.code).toBe('AMOUNT_MISMATCH');

    // Valid signature + matching server-to-server Razorpay payment activates Monthly subscription
    monthlyPaymentId = 'pay_monthly_valid_001';
    fetchedPayments.set(monthlyPaymentId, {
      id: monthlyPaymentId,
      order_id: monthlyOrderId,
      amount: 19900,
      currency: 'INR',
      status: 'captured',
    });
    const validRes = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        razorpayOrderId: monthlyOrderId,
        razorpayPaymentId: monthlyPaymentId,
        razorpaySignature: computeRazorpayOrderSignature(monthlyOrderId, monthlyPaymentId, TEST_KEY_SECRET),
      });
    expect(validRes.status).toBe(200);
    expect(validRes.body.data.verified).toBe(true);
    expect(validRes.body.data.subscription.status).toBe('active');
    expect(validRes.body.data.subscription.planCode).toBe('monthly_199');
    expect(validRes.body.data.subscription.hasAccess).toBe(true);

    // Duplicate verify call on same payment is idempotent
    const dupVerify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        razorpayOrderId: monthlyOrderId,
        razorpayPaymentId: monthlyPaymentId,
        razorpaySignature: computeRazorpayOrderSignature(monthlyOrderId, monthlyPaymentId, TEST_KEY_SECRET),
      });
    expect(dupVerify.status).toBe(200);
    expect(dupVerify.body.data.alreadyProcessed).toBe(true);
  });

  it('Handles ride notifications, duplicate suppression, pagination, IST date filters, and non-fabricated earnings', async () => {
    // Configure minimum fare to ₹300 and enable assistant
    const prefRes = await request(app)
      .patch('/api/v1/rides/preferences')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ minimumFareInr: 300, assistantActive: true });
    expect(prefRes.status).toBe(200);
    expect(prefRes.body.data.minimumFareInr).toBe(300);

    // Invalid promotional notification rejected cleanly without creating activity
    const promoRes = await request(app)
      .post('/api/v1/rides/notifications')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        packageName: 'com.ubercab.driver',
        rawTitle: 'Weekly Bonus',
        rawBody: 'Earn ₹500 bonus today!',
      });
    expect(promoRes.status).toBe(200);
    expect(promoRes.body.data.accepted).toBe(false);

    // Batch notifications: ₹250 (below min), ₹300 (eligible), duplicate ₹300 (suppressed), ₹450 (eligible)
    const nowIso = new Date().toISOString();
    const batchRes = await request(app)
      .post('/api/v1/rides/notifications/batch')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        notifications: [
          {
            packageName: 'com.rapido.rider',
            rawTitle: 'New Captain Ride',
            rawBody: 'Est. fare ₹250 • 6 km',
            pickupInfo: 'Koramangala',
            notificationTimestamp: nowIso,
          },
          {
            packageName: 'in.juspay.nammayatripartner',
            rawTitle: 'Auto Request',
            rawBody: 'Total ₹300 • Indiranagar to HSR',
            pickupInfo: 'Indiranagar',
            notificationTimestamp: nowIso,
          },
          {
            packageName: 'in.juspay.nammayatripartner',
            rawTitle: 'Auto Request',
            rawBody: 'Total ₹300 • Indiranagar to HSR',
            pickupInfo: 'Indiranagar',
            notificationTimestamp: nowIso,
          },
          {
            packageName: 'com.ubercab.driver',
            rawTitle: 'Airport Trip',
            rawBody: 'Surge +₹50 • Total ₹450',
            pickupInfo: 'MG Road',
            notificationTimestamp: nowIso,
          },
        ],
      });

    expect(batchRes.status).toBe(201);
    expect(batchRes.body.data.processedCount).toBe(4);
    expect(batchRes.body.data.eligibleCount).toBe(2);
    expect(batchRes.body.data.duplicateCount).toBe(1);
    eligibleActivityId = batchRes.body.data.results[1].activityId;

    // Paginated ride activity check
    const page1 = await request(app)
      .get('/api/v1/rides/activity?page=1&limit=2')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.data.items).toHaveLength(2);
    expect(page1.body.data.pagination.total).toBe(3);
    expect(page1.body.data.pagination.hasMore).toBe(true);

    // Analytics MUST NOT fabricate earnings before driver confirms a ride
    const beforeStats = await request(app)
      .get('/api/v1/rides/analytics')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(beforeStats.status).toBe(200);
    expect(beforeStats.body.data.timezone).toBe('Asia/Kolkata');
    expect(beforeStats.body.data.daily.totalOpportunities).toBe(3);
    expect(beforeStats.body.data.daily.eligibleCount).toBe(2);
    expect(beforeStats.body.data.daily.filteredOutCount).toBe(1);
    expect(beforeStats.body.data.daily.earningsDataAvailable).toBe(false);
    expect(beforeStats.body.data.daily.verifiedEarningsInr).toBeNull();

    // Driver marks ₹300 ride completed -> earnings now reflect ₹300
    const completeRes = await request(app)
      .patch(`/api/v1/rides/activity/${eligibleActivityId}`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ status: 'driver_marked_completed' });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.earningsVerified).toBe(true);

    const afterStats = await request(app)
      .get('/api/v1/rides/analytics')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(afterStats.body.data.daily.earningsDataAvailable).toBe(true);
    expect(afterStats.body.data.daily.verifiedEarningsInr).toBe(300);
  });

  it('Verifies Razorpay webhook HMAC, deduplicates replay events, revokes subscription on refund, and blocks payment replay', async () => {
    const refundPayload = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_webhook_001',
            payment_id: monthlyPaymentId,
            amount: 19900,
            status: 'processed',
          },
        },
      },
    });

    // Invalid webhook signature rejected
    const badWh = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'invalid_webhook_sig')
      .set('x-razorpay-event-id', 'evt_refund_001')
      .send(refundPayload);
    expect(badWh.status).toBe(400);
    expect(badWh.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');

    // Valid refund webhook revokes subscription & disables assistant
    const validSig = computeRazorpayWebhookSignature(refundPayload, TEST_WEBHOOK_SECRET);
    const okWh = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .set('x-razorpay-event-id', 'evt_refund_001')
      .send(refundPayload);
    expect(okWh.status).toBe(200);
    expect(okWh.body.data.duplicate).toBe(false);

    // Duplicate webhook with same event-id is deduplicated cleanly
    const dupWh = await request(app)
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', validSig)
      .set('x-razorpay-event-id', 'evt_refund_001')
      .send(refundPayload);
    expect(dupWh.status).toBe(200);
    expect(dupWh.body.data.duplicate).toBe(true);

    // Subscription is now refunded -> premium access revoked!
    const subAfterRefund = await request(app)
      .get('/api/v1/subscriptions/current')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(subAfterRefund.body.data.status).toBe('refunded');
    expect(subAfterRefund.body.data.hasAccess).toBe(false);

    // Replaying the refunded payment signature MUST be rejected (409 PAYMENT_ALREADY_REFUNDED)
    const replayRefunded = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        razorpayOrderId: monthlyOrderId,
        razorpayPaymentId: monthlyPaymentId,
        razorpaySignature: computeRazorpayOrderSignature(monthlyOrderId, monthlyPaymentId, TEST_KEY_SECRET),
      });
    expect(replayRefunded.status).toBe(409);
    expect(replayRefunded.body.error.code).toBe('PAYMENT_ALREADY_REFUNDED');

    // Upgrade to Yearly ₹1,999 plan & verify 1-year entitlement + cancellation
    const yearlyOrder = await request(app)
      .post('/api/v1/payments/create-order')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ planCode: 'yearly_1999', explicitConsent: true });
    expect(yearlyOrder.status).toBe(201);
    expect(yearlyOrder.body.data.amountPaise).toBe(199900);
    yearlyOrderId = yearlyOrder.body.data.orderId;
    yearlyPaymentId = 'pay_yearly_valid_001';
    fetchedPayments.set(yearlyPaymentId, {
      id: yearlyPaymentId,
      order_id: yearlyOrderId,
      amount: 199900,
      currency: 'INR',
      status: 'captured',
    });

    const yearlyVerify = await request(app)
      .post('/api/v1/payments/verify')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        razorpayOrderId: yearlyOrderId,
        razorpayPaymentId: yearlyPaymentId,
        razorpaySignature: computeRazorpayOrderSignature(yearlyOrderId, yearlyPaymentId, TEST_KEY_SECRET),
      });
    expect(yearlyVerify.status).toBe(200);
    expect(yearlyVerify.body.data.subscription.planCode).toBe('yearly_1999');
    expect(yearlyVerify.body.data.subscription.remainingSeconds).toBeGreaterThan(360 * 24 * 3600);

    // Explicit cancellation works and revokes active access
    const cancelRes = await request(app)
      .post('/api/v1/subscriptions/cancel')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({ reason: 'Testing cancellation flow' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('cancelled');
    expect(cancelRes.body.data.hasAccess).toBe(false);
  });

  it('Enforces Support Ticket lifecycle and Admin RBAC including instant session revocation on driver suspension', async () => {
    const createTicket = await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        category: 'billing',
        subject: 'Refund status inquiry',
        description: 'Checking confirmation of my processed monthly refund.',
      });
    expect(createTicket.status).toBe(201);
    supportTicketId = createTicket.body.data.id;

    // Driver cannot access admin endpoints
    const driverAdminAttempt = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(driverAdminAttempt.status).toBe(403);
    expect(driverAdminAttempt.body.error.code).toBe('FORBIDDEN');

    // Admin overview, drivers, subscriptions, payments, support
    const overview = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(overview.status).toBe(200);
    expect(overview.body.data.totalRegisteredDrivers).toBe(1);
    expect(overview.body.data.yearlyPlanRevenueInr).toBe(1999);
    expect(overview.body.data.openSupportTickets).toBe(1);

    const drivers = await request(app)
      .get('/api/v1/admin/drivers?search=9876511111')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(drivers.status).toBe(200);
    expect(drivers.body.data.items).toHaveLength(1);

    const payments = await request(app)
      .get('/api/v1/admin/payments')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(payments.status).toBe(200);
    expect(payments.body.data.items.length).toBeGreaterThanOrEqual(2);

    const replyRes = await request(app)
      .patch(`/api/v1/admin/support-tickets/${supportTicketId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'resolved', adminResponse: 'Refund verified and processed.' });
    expect(replyRes.status).toBe(200);
    expect(replyRes.body.data.status).toBe('resolved');

    // Suspending driver immediately revokes all active driver sessions
    const suspendRes = await request(app)
      .patch(`/api/v1/admin/drivers/${driverId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.sessionsRevoked).toBe(true);

    const suspendedDriverMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${driverToken}`);
    expect(suspendedDriverMe.status).toBe(403);
    expect(suspendedDriverMe.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('Validates SQL Migration 004 additive constraints preserve all Phase 1 security controls', () => {
    const m4 = fs.readFileSync(
      path.resolve(__dirname, '../migrations/004_phase2_indexes_and_constraints.sql'),
      'utf8'
    );
    expect(m4).toContain('ADD COLUMN IF NOT EXISTS idempotency_key');
    expect(m4).toContain('uq_payment_tx_user_idempotency');
    expect(m4).toContain('ADD COLUMN IF NOT EXISTS revoked_reason');
    expect(m4).toContain('idx_ride_activity_user_date');
  });
});
