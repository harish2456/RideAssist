import crypto from 'crypto';
import { isUsingInMemoryDb, query, withTransaction } from '../config/database';
import {
  getRazorpayGateway,
  getRazorpayKeyId,
  getRazorpayKeySecret,
  getRazorpayWebhookSecret,
} from '../config/razorpay';
import { hmacSha256, sha256Hex, timingSafeEqualHex } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';
import {
  activatePaidSubscriptionInTx,
  getAuthoritativeSubscription,
  revokeSubscriptionForRefundInTx,
} from './subscriptionService';

// Per-order / per-transaction mutex to serialize concurrent payment verification, webhook & refund transitions
const paymentLocks = new Map<string, Promise<unknown>>();
async function withPaymentLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = paymentLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  paymentLocks.set(key, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (paymentLocks.get(key) === chained) {
      paymentLocks.delete(key);
    }
  }
}

export function computeRazorpayOrderSignature(
  orderId: string,
  paymentId: string,
  secret = getRazorpayKeySecret()
): string {
  return hmacSha256(`${orderId}|${paymentId}`, secret);
}

export function verifyRazorpayOrderSignature(
  orderId: string,
  paymentId: string,
  signature: string,
  secret = getRazorpayKeySecret()
): boolean {
  const expected = computeRazorpayOrderSignature(orderId, paymentId, secret);
  return timingSafeEqualHex(expected, signature);
}

export function computeRazorpayWebhookSignature(
  rawBody: Buffer | string,
  secret = getRazorpayWebhookSecret()
): string {
  const payload = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody;
  return hmacSha256(payload, secret);
}

export function verifyRazorpayWebhookSignature(
  rawBody: Buffer | string,
  signature: string,
  secret = getRazorpayWebhookSecret()
): boolean {
  const expected = computeRazorpayWebhookSignature(rawBody, secret);
  return timingSafeEqualHex(expected, signature);
}

export async function createPaymentOrder(
  userId: string,
  input: {
    planCode: 'monthly_199' | 'yearly_1999';
    explicitConsent: boolean;
    idempotencyKey?: string;
  }
) {
  if (!input.explicitConsent) {
    throw new AppError(
      'Explicit payment consent is required before initiating Razorpay checkout.',
      400,
      'CONSENT_REQUIRED'
    );
  }

  // Idempotency check: reuse existing pending order for the same user + idempotencyKey
  if (input.idempotencyKey) {
    const existing = await query<{
      id: string;
      razorpay_order_id: string;
      amount_paise: number;
      currency: string;
      status: string;
      plan_code: string;
      plan_name: string;
    }>(
      `SELECT pt.id, pt.razorpay_order_id, pt.amount_paise, pt.currency, pt.status,
              sp.code AS plan_code, sp.name AS plan_name
       FROM payment_transactions pt
       JOIN subscription_plans sp ON sp.id = pt.plan_id
       WHERE pt.user_id = $1 AND pt.idempotency_key = $2
       LIMIT 1`,
      [userId, input.idempotencyKey],
      { userId, role: 'system_auth' }
    );

    if (existing.rows[0]) {
      const row = existing.rows[0];
      if (row.plan_code !== input.planCode) {
        throw new AppError(
          'Idempotency key was already used for a different subscription plan.',
          409,
          'IDEMPOTENCY_KEY_CONFLICT'
        );
      }
      if (row.status !== 'created' && row.status !== 'authorized') {
        throw new AppError(
          `Idempotency key belongs to a finalized payment order (status: ${row.status}).`,
          409,
          'IDEMPOTENCY_ORDER_FINALIZED'
        );
      }
      return {
        transactionId: row.id,
        razorpayKeyId: getRazorpayKeyId(),
        orderId: row.razorpay_order_id,
        amountPaise: Number(row.amount_paise),
        amountInr: Number(row.amount_paise) / 100,
        currency: row.currency,
        planCode: row.plan_code,
        planName: row.plan_name,
        idempotentReplay: true,
      };
    }
  }

  const planRes = await query<{
    id: string;
    code: string;
    name: string;
    price_inr: number;
    price_paise: number;
  }>(
    `SELECT id, code, name, price_inr, price_paise
     FROM subscription_plans
     WHERE code = $1 AND is_active = TRUE
     LIMIT 1`,
    [input.planCode]
  );

  const plan = planRes.rows[0];
  if (!plan || Number(plan.price_paise) <= 0) {
    throw new AppError('Invalid or unavailable paid subscription plan.', 404, 'PLAN_NOT_FOUND');
  }

  const keyId = getRazorpayKeyId();
  const receipt = `ra_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const gateway = getRazorpayGateway();

  const razorpayOrder = await gateway.createOrder({
    amount: Number(plan.price_paise),
    currency: 'INR',
    receipt,
    notes: {
      user_id: userId,
      plan_code: plan.code,
    },
  });

  if (Number(razorpayOrder.amount) !== Number(plan.price_paise) || razorpayOrder.currency !== 'INR') {
    throw new AppError('Razorpay returned an unexpected order amount or currency.', 502, 'ORDER_MISMATCH');
  }

  const txRes = await query<{ id: string }>(
    `INSERT INTO payment_transactions
      (user_id, plan_id, razorpay_order_id, amount_paise, currency, status, idempotency_key, metadata)
     VALUES ($1, $2, $3, $4, 'INR', 'created', $5, $6::jsonb)
     RETURNING id`,
    [
      userId,
      plan.id,
      razorpayOrder.id,
      Number(plan.price_paise),
      input.idempotencyKey ?? null,
      JSON.stringify({ receipt, planCode: plan.code }),
    ],
    { userId, role: 'system_auth' }
  );

  logger.info('Created Razorpay order', {
    transactionId: txRes.rows[0].id,
    orderId: razorpayOrder.id,
    planCode: plan.code,
    amountPaise: Number(plan.price_paise),
  });

  return {
    transactionId: txRes.rows[0].id,
    razorpayKeyId: keyId,
    orderId: razorpayOrder.id,
    amountPaise: Number(plan.price_paise),
    amountInr: Number(plan.price_inr),
    currency: 'INR',
    planCode: plan.code,
    planName: plan.name,
    idempotentReplay: false,
  };
}

export async function verifyAndCapturePayment(
  userId: string,
  payload: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }
) {
  // 1. Verify HMAC-SHA256 signature with timing-safe comparison BEFORE touching subscription state
  const signatureValid = verifyRazorpayOrderSignature(
    payload.razorpayOrderId,
    payload.razorpayPaymentId,
    payload.razorpaySignature
  );

  if (!signatureValid) {
    await query(
      `UPDATE payment_transactions
       SET status = CASE WHEN status IN ('created', 'authorized') THEN 'failed' ELSE status END,
           failure_reason = CASE WHEN status IN ('created', 'authorized') THEN 'Invalid Razorpay payment signature' ELSE failure_reason END,
           updated_at = NOW()
       WHERE razorpay_order_id = $1 AND user_id = $2`,
      [payload.razorpayOrderId, userId],
      { userId, role: 'system_auth' }
    );
    throw new AppError('Payment signature verification failed.', 400, 'INVALID_SIGNATURE');
  }

  // 2. Pre-check order ownership, replay-after-refund, and duplicate payment IDs
  const txLookup = await query<{
    id: string;
    user_id: string;
    plan_id: string;
    amount_paise: number;
    currency: string;
    status: string;
    razorpay_payment_id: string | null;
    subscription_id: string | null;
  }>(
    `SELECT id, user_id, plan_id, amount_paise, currency, status, razorpay_payment_id, subscription_id
     FROM payment_transactions
     WHERE razorpay_order_id = $1 AND user_id = $2
     LIMIT 1`,
    [payload.razorpayOrderId, userId],
    { userId, role: 'system_auth' }
  );

  const tx = txLookup.rows[0];
  if (!tx) {
    throw new AppError('Payment order not found for this account.', 404, 'ORDER_NOT_FOUND');
  }

  if (tx.status === 'refunded' || tx.status === 'partially_refunded') {
    throw new AppError(
      'This payment has already been refunded and cannot be replayed.',
      409,
      'PAYMENT_ALREADY_REFUNDED'
    );
  }

  if (tx.status === 'captured') {
    if (tx.razorpay_payment_id && tx.razorpay_payment_id !== payload.razorpayPaymentId) {
      throw new AppError('Order was already captured with a different payment ID.', 409, 'ORDER_ALREADY_CAPTURED');
    }
    const sub = await getAuthoritativeSubscription(userId);
    return {
      verified: true,
      alreadyProcessed: true,
      transactionId: tx.id,
      subscriptionId: tx.subscription_id,
      razorpayOrderId: payload.razorpayOrderId,
      razorpayPaymentId: payload.razorpayPaymentId,
      amountInr: Number(tx.amount_paise) / 100,
      subscription: sub,
    };
  }

  // Ensure this Razorpay payment ID has not already been bound to another order
  const duplicatePay = await query<{ id: string }>(
    `SELECT id FROM payment_transactions WHERE razorpay_payment_id = $1 AND id <> $2 LIMIT 1`,
    [payload.razorpayPaymentId, tx.id],
    { userId, role: 'system_auth' }
  );
  if (duplicatePay.rows.length > 0) {
    throw new AppError('This payment ID has already been processed.', 409, 'DUPLICATE_PAYMENT_ID');
  }

  // 3. Server-to-server payment fetch from official Razorpay API (never trust client-side payment status)
  const gateway = getRazorpayGateway();
  let fetched = await gateway.fetchPayment(payload.razorpayPaymentId);

  if (fetched.order_id !== payload.razorpayOrderId) {
    throw new AppError(
      'Fetched Razorpay payment does not match the expected order ID.',
      400,
      'ORDER_MISMATCH'
    );
  }

  if (Number(fetched.amount) !== Number(tx.amount_paise)) {
    throw new AppError(
      'Fetched Razorpay payment amount does not match the subscription plan price.',
      400,
      'AMOUNT_MISMATCH'
    );
  }

  if (fetched.currency !== tx.currency) {
    throw new AppError(
      'Fetched Razorpay payment currency does not match INR.',
      400,
      'CURRENCY_MISMATCH'
    );
  }

  if (fetched.status === 'authorized') {
    fetched = await gateway.capturePayment(payload.razorpayPaymentId, Number(tx.amount_paise), 'INR');
  }

  if (fetched.status !== 'captured') {
    await query(
      `UPDATE payment_transactions
       SET status = 'failed', failure_reason = $1, updated_at = NOW()
       WHERE id = $2 AND status IN ('created', 'authorized')`,
      [`Payment status is '${fetched.status}' instead of 'captured'`, tx.id],
      { userId, role: 'system_auth' }
    );
    throw new AppError(
      `Payment is not captured (current status: ${fetched.status}).`,
      400,
      'PAYMENT_NOT_CAPTURED'
    );
  }

  // 4. Atomically capture transaction and activate paid subscription (serialized with webhooks)
  const forUpdateClause = isUsingInMemoryDb() ? '' : ' FOR UPDATE';
  const activated = await withPaymentLock(`order:${payload.razorpayOrderId}`, () =>
    withTransaction(async (client) => {
      const freshRes = await client.query<{ status: string; subscription_id: string | null }>(
        `SELECT status, subscription_id FROM payment_transactions WHERE id = $1 LIMIT 1${forUpdateClause}`,
        [tx.id]
      );
      const fresh = freshRes.rows[0];
      if (fresh.status === 'refunded' || fresh.status === 'partially_refunded') {
        throw new AppError('Payment was refunded before activation.', 409, 'PAYMENT_ALREADY_REFUNDED');
      }
      if (fresh.status === 'captured' && fresh.subscription_id) {
        return { subscriptionId: fresh.subscription_id, alreadyProcessed: true };
      }

      const subActivation = await activatePaidSubscriptionInTx(client, userId, tx.plan_id);

      const updated = await client.query<{ id: string }>(
        `UPDATE payment_transactions
         SET razorpay_payment_id = $1,
             razorpay_signature = $2,
             status = 'captured',
             verified_server_side = TRUE,
             subscription_id = $3,
             paid_at = NOW(),
             updated_at = NOW()
         WHERE id = $4 AND status IN ('created', 'authorized', 'failed')
         RETURNING id`,
        [payload.razorpayPaymentId, payload.razorpaySignature, subActivation.subscriptionId, tx.id]
      );
      if (updated.rows.length === 0) {
        throw new AppError('Payment state changed concurrently; retry verification.', 409, 'CONCURRENT_PAYMENT_UPDATE');
      }

      await client.query(
        `INSERT INTO notification_logs (user_id, channel, title, body, delivery_status, metadata)
         VALUES ($1, 'subscription_reminder', 'Subscription Activated', $2, 'sent', $3::jsonb)`,
        [
          userId,
          `${subActivation.planName} is now active until ${subActivation.expiresAt}.`,
          JSON.stringify({ subscriptionId: subActivation.subscriptionId, orderId: payload.razorpayOrderId }),
        ]
      );

      return { subscriptionId: subActivation.subscriptionId, alreadyProcessed: false };
    }, { userId, role: 'system_auth' })
  );

  const authoritativeSub = await getAuthoritativeSubscription(userId);

  logger.info('Payment verified server-to-server and subscription activated', {
    transactionId: tx.id,
    subscriptionId: activated.subscriptionId,
    amountPaise: Number(tx.amount_paise),
  });

  return {
    verified: true,
    alreadyProcessed: activated.alreadyProcessed,
    transactionId: tx.id,
    subscriptionId: activated.subscriptionId,
    razorpayOrderId: payload.razorpayOrderId,
    razorpayPaymentId: payload.razorpayPaymentId,
    amountInr: Number(tx.amount_paise) / 100,
    subscription: authoritativeSub,
  };
}

export async function recordPaymentFailure(userId: string, orderId: string, reason: string) {
  const res = await query<{ id: string; status: string }>(
    `UPDATE payment_transactions
     SET status = 'failed', failure_reason = $1, updated_at = NOW()
     WHERE razorpay_order_id = $2 AND user_id = $3 AND status IN ('created', 'authorized')
     RETURNING id, status`,
    [reason.slice(0, 500), orderId, userId],
    { userId, role: 'system_auth' }
  );
  if (res.rows.length === 0) {
    throw new AppError('Pending payment order not found or already finalized.', 404, 'ORDER_NOT_FOUND');
  }
  return { transactionId: res.rows[0].id, status: res.rows[0].status };
}

export async function initiateAdminRefund(
  transactionId: string,
  amountPaise: number | undefined,
  reason: string,
  actorAdminId?: string,
  idempotencyKey?: string
) {
  return withPaymentLock(`refund:${transactionId}`, async () => {
    const forUpdateClause = isUsingInMemoryDb() ? '' : ' FOR UPDATE';

    // Reserve refundable balance atomically BEFORE calling external Razorpay API
    const reservation = await withTransaction(async (client) => {
      const txRes = await client.query<{
        id: string;
        user_id: string;
        subscription_id: string | null;
        razorpay_payment_id: string | null;
        amount_paise: number;
        refunded_amount_paise: number;
        status: string;
      }>(
        `SELECT id, user_id, subscription_id, razorpay_payment_id, amount_paise, refunded_amount_paise, status
         FROM payment_transactions WHERE id = $1 LIMIT 1${forUpdateClause}`,
        [transactionId]
      );

      const tx = txRes.rows[0];
      if (!tx) {
        throw new AppError('Payment transaction not found.', 404, 'TRANSACTION_NOT_FOUND');
      }
      if (!tx.razorpay_payment_id || (tx.status !== 'captured' && tx.status !== 'partially_refunded')) {
        throw new AppError('Only captured payments can be refunded.', 400, 'INVALID_REFUND_STATE');
      }

      if (idempotencyKey) {
        const replayRes = await client.query<{
          id: string;
          razorpay_refund_id: string | null;
          amount_paise: number;
          status: string;
        }>(
          `SELECT id, razorpay_refund_id, amount_paise, status
           FROM payment_refunds
           WHERE transaction_id = $1 AND idempotency_key = $2
           LIMIT 1`,
          [tx.id, idempotencyKey]
        );
        if (replayRes.rows[0] && replayRes.rows[0].status === 'processed') {
          const totalRefunded = Number(tx.refunded_amount_paise);
          const isFullRefund = totalRefunded >= Number(tx.amount_paise);
          return {
            replay: true as const,
            result: {
              transactionId: tx.id,
              refundId: replayRes.rows[0].razorpay_refund_id ?? replayRes.rows[0].id,
              refundedAmountPaise: totalRefunded,
              status: isFullRefund ? 'refunded' : 'partially_refunded',
              subscriptionRevoked: isFullRefund,
            },
          };
        }
      }

      // Compute exact reserved + processed total from payment_refunds ledger (fallback to tx.refunded_amount_paise)
      const ledgerRes = await client.query<{ total: string | null }>(
        `SELECT COALESCE(SUM(amount_paise), 0)::text AS total
         FROM payment_refunds
         WHERE transaction_id = $1 AND status IN ('pending', 'processed')`,
        [tx.id]
      );
      const ledgerSum = Number(ledgerRes.rows[0]?.total ?? 0);
      const alreadyCommitted = Math.max(Number(tx.refunded_amount_paise), ledgerSum);
      const remainingRefundable = Number(tx.amount_paise) - alreadyCommitted;

      if (remainingRefundable <= 0) {
        throw new AppError('No remaining refundable balance for this transaction.', 409, 'REFUND_BALANCE_EXHAUSTED');
      }

      const refundAmount = amountPaise ?? remainingRefundable;
      if (refundAmount <= 0 || refundAmount > remainingRefundable) {
        throw new AppError(
          `Refund amount must be between 1 and ${remainingRefundable} paise.`,
          400,
          'INVALID_REFUND_AMOUNT'
        );
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO payment_refunds
          (transaction_id, user_id, idempotency_key, amount_paise, status, reason, initiated_by_admin_id)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6)
         RETURNING id`,
        [tx.id, tx.user_id, idempotencyKey ?? null, refundAmount, reason, actorAdminId ?? null]
      );

      return {
        replay: false as const,
        refundRowId: inserted.rows[0].id,
        refundAmount,
        tx,
      };
    }, { role: 'system_auth' });

    if (reservation.replay) {
      return reservation.result;
    }

    const { refundRowId, refundAmount, tx } = reservation;
    const gateway = getRazorpayGateway();

    let refund;
    try {
      refund = await gateway.createRefund(tx.razorpay_payment_id!, refundAmount, {
        reason,
        transaction_id: tx.id,
        refund_ledger_id: refundRowId,
      });
    } catch (err) {
      await query(
        `UPDATE payment_refunds SET status = 'failed', updated_at = NOW() WHERE id = $1`,
        [refundRowId],
        { role: 'system_auth' }
      );
      throw err;
    }

    const finalized = await withTransaction(async (client) => {
      await client.query(
        `UPDATE payment_refunds
         SET razorpay_refund_id = $1, status = 'processed', updated_at = NOW()
         WHERE id = $2`,
        [refund.id, refundRowId]
      );

      const processedSumRes = await client.query<{ total: string | null }>(
        `SELECT COALESCE(SUM(amount_paise), 0)::text AS total
         FROM payment_refunds
         WHERE transaction_id = $1 AND status = 'processed'`,
        [tx.id]
      );
      const totalRefunded = Math.min(
        Number(tx.amount_paise),
        Math.max(Number(tx.refunded_amount_paise) + refundAmount, Number(processedSumRes.rows[0]?.total ?? 0))
      );
      const isFullRefund = totalRefunded >= Number(tx.amount_paise);

      await client.query(
        `UPDATE payment_transactions
         SET refunded_amount_paise = $1,
             status = $2,
             refund_status = 'processed',
             refund_id = $3,
             updated_at = NOW()
         WHERE id = $4`,
        [totalRefunded, isFullRefund ? 'refunded' : 'partially_refunded', refund.id, tx.id]
      );

      if (isFullRefund) {
        await revokeSubscriptionForRefundInTx(client, tx.user_id, tx.subscription_id, reason);
      }

      if (actorAdminId) {
        await client.query(
          `INSERT INTO admin_audit_logs (actor_admin_id, action, target_type, target_id, details)
           VALUES ($1, 'payment.refund_initiated', 'payment_transaction', $2, $3::jsonb)`,
          [
            actorAdminId,
            tx.id,
            JSON.stringify({
              refundId: refund.id,
              refundAmountPaise: refundAmount,
              totalRefundedPaise: totalRefunded,
              isFullRefund,
              reason,
            }),
          ]
        );
      }

      return { totalRefunded, isFullRefund };
    }, { userId: tx.user_id, role: 'system_auth' });

    return {
      transactionId: tx.id,
      refundId: refund.id,
      refundedAmountPaise: finalized.totalRefunded,
      status: finalized.isFullRefund ? 'refunded' : 'partially_refunded',
      subscriptionRevoked: finalized.isFullRefund,
    };
  });
}

export async function handleRazorpayWebhook(
  rawBody: Buffer,
  signatureHeader: string | undefined,
  eventIdHeader: string | undefined
) {
  if (!signatureHeader) {
    throw new AppError('Missing x-razorpay-signature header.', 400, 'MISSING_SIGNATURE');
  }

  const valid = verifyRazorpayWebhookSignature(rawBody, signatureHeader);
  if (!valid) {
    throw new AppError('Invalid Razorpay webhook signature.', 400, 'INVALID_WEBHOOK_SIGNATURE');
  }

  const payloadText = rawBody.toString('utf8');
  const payloadHash = sha256Hex(payloadText);

  let parsed: {
    event: string;
    payload?: {
      payment?: {
        entity?: {
          id?: string;
          order_id?: string;
          amount?: number;
          currency?: string;
          error_description?: string;
        };
      };
      refund?: {
        entity?: {
          id?: string;
          payment_id?: string;
          amount?: number;
          status?: string;
        };
      };
    };
  };

  try {
    parsed = JSON.parse(payloadText) as typeof parsed;
  } catch {
    throw new AppError('Malformed Razorpay webhook JSON payload.', 400, 'INVALID_JSON');
  }

  const eventType = parsed.event;
  const eventId = (eventIdHeader && eventIdHeader.trim()) || `hash_${payloadHash}`;
  const lockKey = parsed.payload?.payment?.entity?.order_id
    ? `order:${parsed.payload.payment.entity.order_id}`
    : `webhook:${eventId}`;
  const forUpdateClause = isUsingInMemoryDb() ? '' : ' FOR UPDATE';

  return withPaymentLock(lockKey, async () => {
    try {
      return await withTransaction(async (client) => {
        // Atomic idempotency insert on razorpay_webhook_events(event_id)
        const existingEvent = await client.query<{ id: string }>(
          'SELECT id FROM razorpay_webhook_events WHERE event_id = $1 LIMIT 1',
          [eventId]
        );
        if (existingEvent.rows.length > 0) {
          logger.info('Duplicate Razorpay webhook ignored', { eventId, eventType });
          return { received: true, duplicate: true, eventId, eventType };
        }

        await client.query(
          `INSERT INTO razorpay_webhook_events (event_id, event_type, payload_hash)
           VALUES ($1, $2, $3)`,
          [eventId, eventType, payloadHash]
        );

        const paymentEntity = parsed.payload?.payment?.entity;
        const refundEntity = parsed.payload?.refund?.entity;

        if (eventType === 'payment.captured' && paymentEntity?.order_id && paymentEntity?.id) {
          const txRes = await client.query<{
            id: string;
            user_id: string;
            plan_id: string;
            amount_paise: number;
            currency: string;
            status: string;
            subscription_id: string | null;
          }>(
            `SELECT id, user_id, plan_id, amount_paise, currency, status, subscription_id
             FROM payment_transactions WHERE razorpay_order_id = $1 LIMIT 1${forUpdateClause}`,
            [paymentEntity.order_id]
          );
          const tx = txRes.rows[0];
          if (tx) {
            // Validate amount & currency on webhook
            if (
              paymentEntity.amount !== undefined &&
              Number(paymentEntity.amount) !== Number(tx.amount_paise)
            ) {
              throw new AppError('Webhook payment amount mismatch.', 400, 'WEBHOOK_AMOUNT_MISMATCH');
            }
            if (paymentEntity.currency && paymentEntity.currency !== tx.currency) {
              throw new AppError('Webhook payment currency mismatch.', 400, 'WEBHOOK_CURRENCY_MISMATCH');
            }

            // Never regress a refunded order back to captured
            if (tx.status === 'refunded' || tx.status === 'partially_refunded') {
              await client.query(
                'UPDATE payment_transactions SET webhook_verified = TRUE, updated_at = NOW() WHERE id = $1',
                [tx.id]
              );
            } else if (tx.status !== 'captured') {
              const activated = await activatePaidSubscriptionInTx(client, tx.user_id, tx.plan_id);
              await client.query(
                `UPDATE payment_transactions
                 SET razorpay_payment_id = $1,
                     status = 'captured',
                     webhook_verified = TRUE,
                     subscription_id = $2,
                     paid_at = COALESCE(paid_at, NOW()),
                     updated_at = NOW()
                 WHERE id = $3 AND status IN ('created', 'authorized', 'failed')`,
                [paymentEntity.id, activated.subscriptionId, tx.id]
              );
            } else {
              await client.query(
                'UPDATE payment_transactions SET webhook_verified = TRUE, updated_at = NOW() WHERE id = $1',
                [tx.id]
              );
            }
          }
        } else if (eventType === 'payment.failed' && paymentEntity?.order_id) {
          await client.query(
            `UPDATE payment_transactions
             SET status = 'failed',
                 webhook_verified = TRUE,
                 failure_reason = COALESCE($1, 'Payment failed via Razorpay webhook'),
                 updated_at = NOW()
             WHERE razorpay_order_id = $2 AND status IN ('created', 'authorized')`,
            [paymentEntity.error_description ?? null, paymentEntity.order_id]
          );
        } else if (
          (eventType === 'refund.created' || eventType === 'refund.processed' || eventType === 'refund.failed') &&
          refundEntity?.payment_id
        ) {
          const txRes = await client.query<{
            id: string;
            user_id: string;
            subscription_id: string | null;
            amount_paise: number;
            refunded_amount_paise: number;
          }>(
            `SELECT id, user_id, subscription_id, amount_paise, refunded_amount_paise
             FROM payment_transactions WHERE razorpay_payment_id = $1 LIMIT 1${forUpdateClause}`,
            [refundEntity.payment_id]
          );
          const tx = txRes.rows[0];
          if (tx) {
            const refundAmt =
              refundEntity.amount !== undefined ? Number(refundEntity.amount) : Number(tx.amount_paise);
            const refundId = refundEntity.id ?? `wh_ref_${eventId}`;
            const refundLedgerStatus =
              eventType === 'refund.processed'
                ? 'processed'
                : eventType === 'refund.failed'
                  ? 'failed'
                  : 'pending';

            // Upsert per-refund ledger row so multiple partial refunds accumulate accurately
            const existingRefund = await client.query<{ id: string }>(
              'SELECT id FROM payment_refunds WHERE razorpay_refund_id = $1 LIMIT 1',
              [refundId]
            );
            if (existingRefund.rows.length > 0) {
              await client.query(
                `UPDATE payment_refunds
                 SET amount_paise = $1, status = $2, updated_at = NOW()
                 WHERE id = $3`,
                [Math.max(1, refundAmt), refundLedgerStatus, existingRefund.rows[0].id]
              );
            } else {
              await client.query(
                `INSERT INTO payment_refunds (transaction_id, user_id, razorpay_refund_id, amount_paise, status, reason)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [tx.id, tx.user_id, refundId, Math.max(1, refundAmt), refundLedgerStatus, `Razorpay webhook: ${eventType}`]
              );
            }

            // Recompute cumulative refunded total across all distinct processed refunds
            const sumRes = await client.query<{ total: string | null }>(
              `SELECT COALESCE(SUM(amount_paise), 0)::text AS total
               FROM payment_refunds
               WHERE transaction_id = $1 AND status = 'processed'`,
              [tx.id]
            );
            const cumulativeProcessed = Number(sumRes.rows[0]?.total ?? 0);
            const nextRefunded = Math.min(Number(tx.amount_paise), cumulativeProcessed);
            const isProcessed = eventType === 'refund.processed';
            const isFullRefund = nextRefunded >= Number(tx.amount_paise);
            const nextStatus = isProcessed
              ? isFullRefund
                ? 'refunded'
                : 'partially_refunded'
              : null;

            await client.query(
              `UPDATE payment_transactions
               SET refunded_amount_paise = $1,
                   status = COALESCE($2, status),
                   refund_status = $3,
                   refund_id = COALESCE($4, refund_id),
                   webhook_verified = TRUE,
                   updated_at = NOW()
               WHERE id = $5`,
              [
                nextRefunded,
                nextStatus,
                refundLedgerStatus,
                refundEntity.id ?? null,
                tx.id,
              ]
            );

            // Revoke active subscription when cumulative processed refunds reach full payment amount
            if (isProcessed && isFullRefund) {
              await revokeSubscriptionForRefundInTx(
                client,
                tx.user_id,
                tx.subscription_id,
                `Full refund processed (${refundEntity.id ?? 'webhook'})`
              );
            }
          }
        }

        logger.info('Processed Razorpay webhook event', { eventId, eventType });
        return { received: true, duplicate: false, eventId, eventType };
      }, { role: 'system_auth' });
    } catch (err) {
      const pgErr = err as { code?: string };
      if (pgErr?.code === '23505') {
        logger.info('Concurrent duplicate Razorpay webhook ignored cleanly', { eventId, eventType });
        return { received: true, duplicate: true, eventId, eventType };
      }
      throw err;
    }
  });
}

export async function getDriverPaymentHistory(userId: string, page = 1, limit = 20) {
  const safePage = Math.max(1, page);
  const safeLimit = Math.min(Math.max(1, limit), 100);
  const offset = (safePage - 1) * safeLimit;

  const countRes = await query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM payment_transactions WHERE user_id = $1',
    [userId]
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const res = await query<{
    id: string;
    razorpay_order_id: string;
    razorpay_payment_id: string | null;
    amount_paise: number;
    refunded_amount_paise: number;
    currency: string;
    status: string;
    refund_status: string;
    refund_id: string | null;
    failure_reason: string | null;
    verified_server_side: boolean;
    webhook_verified: boolean;
    paid_at: Date | null;
    created_at: Date;
    plan_name: string;
    plan_code: string;
  }>(
    `SELECT pt.id, pt.razorpay_order_id, pt.razorpay_payment_id, pt.amount_paise, pt.refunded_amount_paise,
            pt.currency, pt.status, pt.refund_status, pt.refund_id, pt.failure_reason,
            pt.verified_server_side, pt.webhook_verified, pt.paid_at, pt.created_at,
            sp.name AS plan_name, sp.code AS plan_code
     FROM payment_transactions pt
     JOIN subscription_plans sp ON sp.id = pt.plan_id
     WHERE pt.user_id = $1
     ORDER BY pt.created_at DESC
     LIMIT $2 OFFSET $3`,
    [userId, safeLimit, offset]
  );

  return {
    items: res.rows.map((r) => ({
      id: r.id,
      orderId: r.razorpay_order_id,
      paymentId: r.razorpay_payment_id,
      amountPaise: Number(r.amount_paise),
      amountInr: Number(r.amount_paise) / 100,
      refundedAmountPaise: Number(r.refunded_amount_paise),
      refundedAmountInr: Number(r.refunded_amount_paise) / 100,
      currency: r.currency,
      status: r.status,
      refundStatus: r.refund_status,
      refundId: r.refund_id,
      failureReason: r.failure_reason,
      verifiedServerSide: r.verified_server_side,
      webhookVerified: r.webhook_verified,
      planName: r.plan_name,
      planCode: r.plan_code,
      paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      hasMore: offset + res.rows.length < total,
    },
  };
}
