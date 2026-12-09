import { query, withTransaction } from '../config/database';
import { AppError } from '../utils/errors';

export async function getAdminOverview() {
  const driversRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM users WHERE role = 'driver' AND deleted_at IS NULL`
  );

  const subsRes = await query<{ status: string; expires_at: Date }>(
    'SELECT status, expires_at FROM user_subscriptions'
  );

  const nowMs = Date.now();
  let activeSubscriptions = 0;
  let freeTrialUsers = 0;
  let expiredSubscriptions = 0;
  let cancelledSubscriptions = 0;
  let refundedSubscriptions = 0;

  for (const s of subsRes.rows) {
    const expired = new Date(s.expires_at).getTime() <= nowMs;
    if (s.status === 'active' && !expired) activeSubscriptions += 1;
    else if (s.status === 'trial' && !expired) freeTrialUsers += 1;
    else if (s.status === 'cancelled') cancelledSubscriptions += 1;
    else if (s.status === 'refunded') refundedSubscriptions += 1;
    else expiredSubscriptions += 1;
  }

  const paymentsRes = await query<{
    amount_paise: number;
    refunded_amount_paise: number;
    plan_code: string;
    created_at: Date;
  }>(
    `SELECT pt.amount_paise, pt.refunded_amount_paise, sp.code AS plan_code, pt.created_at
     FROM payment_transactions pt
     JOIN subscription_plans sp ON sp.id = pt.plan_id
     WHERE pt.status IN ('captured', 'partially_refunded')`
  );

  const thirtyDaysAgo = nowMs - 30 * 24 * 3600 * 1000;
  const yearAgo = nowMs - 365 * 24 * 3600 * 1000;

  let monthlyRevenueInr = 0;
  let yearlyRevenueInr = 0;
  let totalNetRevenueInr = 0;
  let monthlyPlanRevenueInr = 0;
  let yearlyPlanRevenueInr = 0;

  for (const p of paymentsRes.rows) {
    const netInr = (Number(p.amount_paise) - Number(p.refunded_amount_paise)) / 100;
    const ts = new Date(p.created_at).getTime();
    totalNetRevenueInr += netInr;
    if (ts >= thirtyDaysAgo) monthlyRevenueInr += netInr;
    if (ts >= yearAgo) yearlyRevenueInr += netInr;
    if (p.plan_code === 'monthly_199') monthlyPlanRevenueInr += netInr;
    if (p.plan_code === 'yearly_1999') yearlyPlanRevenueInr += netInr;
  }

  const ticketsRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM support_tickets WHERE status IN ('open', 'in_progress')`
  );

  const ridesRes = await query<{ is_eligible: boolean }>('SELECT is_eligible FROM ride_notifications');

  return {
    totalRegisteredDrivers: Number(driversRes.rows[0]?.count ?? 0),
    activeSubscriptions,
    freeTrialUsers,
    expiredSubscriptions,
    cancelledSubscriptions,
    refundedSubscriptions,
    monthlyRevenueInr: Math.round(monthlyRevenueInr * 100) / 100,
    yearlyRevenueInr: Math.round(yearlyRevenueInr * 100) / 100,
    totalNetRevenueInr: Math.round(totalNetRevenueInr * 100) / 100,
    monthlyPlanRevenueInr: Math.round(monthlyPlanRevenueInr * 100) / 100,
    yearlyPlanRevenueInr: Math.round(yearlyPlanRevenueInr * 100) / 100,
    openSupportTickets: Number(ticketsRes.rows[0]?.count ?? 0),
    totalRideOpportunitiesProcessed: ridesRes.rows.length,
    totalEligibleRideAlerts: ridesRes.rows.filter((r) => r.is_eligible).length,
  };
}

export async function listDriversForAdmin(options: { search?: string; page?: number; limit?: number }) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100);

  const res = await query<{
    id: string;
    phone_number: string;
    email: string | null;
    is_active: boolean;
    is_phone_verified: boolean;
    created_at: Date;
    full_name: string | null;
    city: string | null;
    vehicle_type: string | null;
    minimum_fare_inr: number | null;
    assistant_active: boolean | null;
  }>(
    `SELECT u.id, u.phone_number, u.email, u.is_active, u.is_phone_verified, u.created_at,
            dp.full_name, dp.city, dp.vehicle_type,
            rp.minimum_fare_inr, rp.assistant_active
     FROM users u
     LEFT JOIN driver_profiles dp ON dp.user_id = u.id
     LEFT JOIN ride_preferences rp ON rp.user_id = u.id
     WHERE u.role = 'driver' AND u.deleted_at IS NULL
     ORDER BY u.created_at DESC`
  );

  const subsRes = await query<{
    user_id: string;
    plan_code: string;
    status: string;
    expires_at: Date;
  }>(
    `SELECT user_id, plan_code, status, expires_at
     FROM user_subscriptions
     ORDER BY created_at DESC`
  );

  const latestSub = new Map<string, { planCode: string; status: string; expiresAt: string }>();
  for (const s of subsRes.rows) {
    if (!latestSub.has(s.user_id)) {
      const expired = new Date(s.expires_at).getTime() <= Date.now();
      latestSub.set(s.user_id, {
        planCode: s.plan_code,
        status: (s.status === 'trial' || s.status === 'active') && expired ? 'expired' : s.status,
        expiresAt: new Date(s.expires_at).toISOString(),
      });
    }
  }

  let items = res.rows.map((r) => ({
    id: r.id,
    phoneNumber: r.phone_number,
    email: r.email,
    isActive: r.is_active,
    isPhoneVerified: r.is_phone_verified,
    fullName: r.full_name ?? 'Profile Incomplete',
    city: r.city ?? '-',
    vehicleType: r.vehicle_type ?? '-',
    minimumFareInr: r.minimum_fare_inr ?? 200,
    assistantActive: Boolean(r.assistant_active),
    subscription: latestSub.get(r.id) ?? { planCode: 'none', status: 'expired', expiresAt: '' },
    createdAt: new Date(r.created_at).toISOString(),
  }));

  if (options.search && options.search.trim()) {
    const q = options.search.trim().toLowerCase();
    items = items.filter(
      (i) =>
        i.fullName.toLowerCase().includes(q) ||
        i.phoneNumber.toLowerCase().includes(q) ||
        i.city.toLowerCase().includes(q)
    );
  }

  const total = items.length;
  const offset = (page - 1) * limit;
  const paged = items.slice(offset, offset + limit);

  return {
    items: paged,
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + paged.length < total,
    },
  };
}

export async function setDriverActiveStatus(userId: string, isActive: boolean) {
  return withTransaction(async (client) => {
    const res = await client.query<{ id: string; is_active: boolean }>(
      `UPDATE users SET is_active = $1, updated_at = NOW()
       WHERE id = $2 AND role = 'driver' AND deleted_at IS NULL
       RETURNING id, is_active`,
      [isActive, userId]
    );

    if (res.rows.length === 0) {
      throw new AppError('Driver account not found.', 404, 'USER_NOT_FOUND');
    }

    // Atomically revoke all active sessions and stop assistant when suspending a driver
    if (!isActive) {
      await client.query(
        `UPDATE user_sessions SET revoked_at = NOW(), updated_at = NOW()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId]
      );
      await client.query(
        `UPDATE ride_preferences
         SET assistant_active = FALSE, floating_overlay_enabled = FALSE, updated_at = NOW()
         WHERE user_id = $1`,
        [userId]
      );
    }

    return {
      id: res.rows[0].id,
      isActive: res.rows[0].is_active,
      sessionsRevoked: !isActive,
    };
  }, { role: 'system_auth' });
}

export async function listSubscriptionsForAdmin(options: { status?: string; page?: number; limit?: number }) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100);

  const res = await query<{
    id: string;
    user_id: string;
    phone_number: string;
    full_name: string | null;
    plan_code: string;
    plan_name: string;
    price_inr: number;
    status: string;
    starts_at: Date;
    expires_at: Date;
    revoked_reason: string | null;
    created_at: Date;
  }>(
    `SELECT us.id, us.user_id, u.phone_number, dp.full_name, us.plan_code,
            sp.name AS plan_name, sp.price_inr, us.status, us.starts_at, us.expires_at,
            us.revoked_reason, us.created_at
     FROM user_subscriptions us
     JOIN users u ON u.id = us.user_id
     LEFT JOIN driver_profiles dp ON dp.user_id = us.user_id
     JOIN subscription_plans sp ON sp.id = us.plan_id
     ORDER BY us.created_at DESC`
  );

  let items = res.rows.map((r) => {
    const expired = new Date(r.expires_at).getTime() <= Date.now();
    const effectiveStatus =
      (r.status === 'trial' || r.status === 'active') && expired ? 'expired' : r.status;
    return {
      id: r.id,
      userId: r.user_id,
      phoneNumber: r.phone_number,
      driverName: r.full_name ?? 'Profile Incomplete',
      planCode: r.plan_code,
      planName: r.plan_name,
      priceInr: Number(r.price_inr),
      status: effectiveStatus,
      startsAt: new Date(r.starts_at).toISOString(),
      expiresAt: new Date(r.expires_at).toISOString(),
      revokedReason: r.revoked_reason,
      createdAt: new Date(r.created_at).toISOString(),
    };
  });

  if (options.status && options.status !== 'all') {
    items = items.filter((i) => i.status === options.status);
  }

  const total = items.length;
  const offset = (page - 1) * limit;
  const paged = items.slice(offset, offset + limit);

  return {
    items: paged,
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + paged.length < total,
    },
  };
}

export async function updateSubscriptionByAdmin(
  subscriptionId: string,
  input: { status: 'active' | 'expired' | 'cancelled' | 'refunded'; extendDays?: number; reason?: string }
) {
  return withTransaction(async (client) => {
    const existing = await client.query<{ id: string; user_id: string; expires_at: Date }>(
      'SELECT id, user_id, expires_at FROM user_subscriptions WHERE id = $1 LIMIT 1',
      [subscriptionId]
    );
    const sub = existing.rows[0];
    if (!sub) {
      throw new AppError('Subscription not found.', 404, 'SUBSCRIPTION_NOT_FOUND');
    }

    let nextExpiry = new Date(sub.expires_at);
    if (input.extendDays && input.extendDays > 0) {
      const base = Math.max(Date.now(), nextExpiry.getTime());
      nextExpiry = new Date(base + input.extendDays * 24 * 3600 * 1000);
    }

    if (input.status === 'active') {
      await client.query(
        `UPDATE user_subscriptions SET status = 'expired', updated_at = NOW()
         WHERE user_id = $1 AND status = 'active' AND id <> $2`,
        [sub.user_id, subscriptionId]
      );
    }

    await client.query(
      `UPDATE user_subscriptions
       SET status = $1,
           expires_at = $2,
           revoked_reason = COALESCE($3, revoked_reason),
           updated_at = NOW()
       WHERE id = $4`,
      [input.status, nextExpiry, input.reason ?? null, subscriptionId]
    );

    if (input.status !== 'active') {
      await client.query(
        `UPDATE ride_preferences
         SET assistant_active = FALSE, floating_overlay_enabled = FALSE, updated_at = NOW()
         WHERE user_id = $1`,
        [sub.user_id]
      );
    }

    return {
      id: subscriptionId,
      status: input.status,
      expiresAt: nextExpiry.toISOString(),
    };
  }, { role: 'system_auth' });
}

export async function listPaymentsForAdmin(options: { status?: string; page?: number; limit?: number }) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100);
  const offset = (page - 1) * limit;

  const params: unknown[] = [];
  let where = '';
  if (options.status && options.status !== 'all') {
    params.push(options.status);
    where = 'WHERE pt.status = $1';
  }

  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM payment_transactions pt ${where}`,
    params
  );
  const total = Number(countRes.rows[0]?.count ?? 0);

  const pageParams = [...params, limit, offset];
  const res = await query<{
    id: string;
    user_id: string;
    phone_number: string;
    full_name: string | null;
    plan_name: string;
    plan_code: string;
    razorpay_order_id: string;
    razorpay_payment_id: string | null;
    amount_paise: number;
    refunded_amount_paise: number;
    currency: string;
    status: string;
    refund_status: string;
    verified_server_side: boolean;
    webhook_verified: boolean;
    paid_at: Date | null;
    created_at: Date;
  }>(
    `SELECT pt.id, pt.user_id, u.phone_number, dp.full_name, sp.name AS plan_name, sp.code AS plan_code,
            pt.razorpay_order_id, pt.razorpay_payment_id, pt.amount_paise, pt.refunded_amount_paise,
            pt.currency, pt.status, pt.refund_status, pt.verified_server_side, pt.webhook_verified,
            pt.paid_at, pt.created_at
     FROM payment_transactions pt
     JOIN users u ON u.id = pt.user_id
     LEFT JOIN driver_profiles dp ON dp.user_id = pt.user_id
     JOIN subscription_plans sp ON sp.id = pt.plan_id
     ${where}
     ORDER BY pt.created_at DESC
     LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
    pageParams
  );

  return {
    items: res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      phoneNumber: r.phone_number,
      driverName: r.full_name ?? 'Profile Incomplete',
      planName: r.plan_name,
      planCode: r.plan_code,
      orderId: r.razorpay_order_id,
      paymentId: r.razorpay_payment_id,
      amountPaise: Number(r.amount_paise),
      amountInr: Number(r.amount_paise) / 100,
      refundedAmountPaise: Number(r.refunded_amount_paise),
      refundedAmountInr: Number(r.refunded_amount_paise) / 100,
      currency: r.currency,
      status: r.status,
      refundStatus: r.refund_status,
      verifiedServerSide: r.verified_server_side,
      webhookVerified: r.webhook_verified,
      paidAt: r.paid_at ? new Date(r.paid_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    })),
    pagination: {
      page,
      limit,
      total,
      hasMore: offset + res.rows.length < total,
    },
  };
}

export async function listPlatformsForAdmin() {
  const res = await query<{
    id: string;
    slug: string;
    name: string;
    android_package_name: string;
    integration_mode: string;
    notification_format_verified: boolean;
    integration_disclosure: string;
    brand_color: string;
    is_active: boolean;
    display_order: number;
  }>(
    `SELECT id, slug, name, android_package_name, integration_mode,
            notification_format_verified, integration_disclosure, brand_color, is_active, display_order
     FROM supported_platforms
     ORDER BY display_order ASC, name ASC`
  );

  return res.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    androidPackageName: r.android_package_name,
    integrationMode: r.integration_mode,
    notificationFormatVerified: Boolean(r.notification_format_verified),
    integrationDisclosure: r.integration_disclosure,
    brandColor: r.brand_color,
    isActive: r.is_active,
    displayOrder: r.display_order,
  }));
}

export async function updatePlatformByAdmin(
  platformId: string,
  input: {
    name?: string;
    androidPackageName?: string;
    integrationDisclosure?: string;
    notificationFormatVerified?: boolean;
    isActive?: boolean;
  }
) {
  const existing = await query<{
    id: string;
    name: string;
    android_package_name: string;
    integration_disclosure: string;
    notification_format_verified: boolean;
    is_active: boolean;
  }>(
    `SELECT id, name, android_package_name, integration_disclosure,
            notification_format_verified, is_active
     FROM supported_platforms WHERE id = $1 LIMIT 1`,
    [platformId]
  );

  const cur = existing.rows[0];
  if (!cur) {
    throw new AppError('Platform not found.', 404, 'PLATFORM_NOT_FOUND');
  }

  await query(
    `UPDATE supported_platforms
     SET name = $1,
         android_package_name = $2,
         integration_disclosure = $3,
         notification_format_verified = $4,
         is_active = $5,
         updated_at = NOW()
     WHERE id = $6`,
    [
      input.name ?? cur.name,
      input.androidPackageName ?? cur.android_package_name,
      input.integrationDisclosure ?? cur.integration_disclosure,
      input.notificationFormatVerified ?? cur.notification_format_verified,
      input.isActive ?? cur.is_active,
      platformId,
    ]
  );

  return listPlatformsForAdmin();
}
