import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * P0-6: Real PostgreSQL 15+ Migration & Row Level Security (RLS) Verification Suite.
 *
 * Executes ONLY against a real PostgreSQL instance configured via TEST_DATABASE_URL
 * (or REAL_DATABASE_URL). Never uses pg-mem and never fakes RLS results when no live
 * PostgreSQL server is available.
 *
 * To run locally or in CI:
 *   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/rideassist_test npx vitest run tests/p0.realPostgresRls.test.ts
 */
const REAL_PG_URL = process.env.TEST_DATABASE_URL || process.env.REAL_DATABASE_URL || '';

const describeRealPg = REAL_PG_URL ? describe : describe.skip;

const MIGRATION_FILES = [
  '001_initial_schema.sql',
  '002_rls_policies.sql',
  '003_seed_data.sql',
  '004_phase2_indexes_and_constraints.sql',
  '005_home_fare_location_vehicles.sql',
  '006_rls_driver_vehicles.sql',
  '007_p0_security_and_rls_hardening.sql',
  '008_p0_rls_hardening.sql',
  '009_p0_rls_role_grant.sql',
  '010_phase1_porter_and_defaults.sql',
  '011_phase2_payment_audit.sql',
  '012_phase2_rls_payment_audit.sql',
  '013_phase3_smart_opportunities.sql',
  '014_phase3_rls_smart_opportunities.sql',
  '015_phase4_platform_workflow_and_alerts.sql',
  '016_phase4_rls_and_retention.sql',
  '017_pin_auth.sql',
  '018_guest_device_auth.sql',
] as const;

const ALL_RLS_TABLES = [
  'users',
  'driver_profiles',
  'otp_verifications',
  'user_sessions',
  'ride_preferences',
  'supported_platforms',
  'user_platform_preferences',
  'ride_notifications',
  'ride_activity',
  'subscription_plans',
  'trial_redemptions',
  'user_subscriptions',
  'payment_transactions',
  'razorpay_webhook_events',
  'notification_logs',
  'support_tickets',
  'driver_vehicles',
  'payment_refunds',
  'admin_audit_logs',
  'payment_audit_logs',
  'ride_opportunities',
  'opportunity_decision_events',
  'notification_delivery_logs',
  'platform_health_metrics',
] as const;

async function applyMigrationsIdempotently(pool: Pool): Promise<string[]> {
  const migrationsDir = path.resolve(__dirname, '../migrations');
  let appliedSet = new Set<string>();
  try {
    const existing = await pool.query<{ version: string }>('SELECT version FROM schema_migrations');
    appliedSet = new Set(existing.rows.map((r) => r.version));
  } catch {
    appliedSet = new Set<string>();
  }

  const newlyApplied: string[] = [];
  for (const file of MIGRATION_FILES) {
    if (appliedSet.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await pool.query(sql);
    await pool.query(
      `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
      [file]
    );
    newlyApplied.push(file);
  }
  return newlyApplied;
}

describeRealPg('P0-6 — Real PostgreSQL 15+ Migrations, FORCE RLS & Cross-Driver Isolation', () => {
  let pool: Pool;
  let driverAId = '';
  let driverBId = '';
  let vehicleAId = '';
  let subscriptionAId = '';
  let paymentAId = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: REAL_PG_URL });
    await applyMigrationsIdempotently(pool);

    // Seed two isolated drivers + Driver A's profile, vehicle, subscription, and payment under system_auth context
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_role', 'system_auth', true)`);

      const a = await client.query<{ id: string }>(
        `INSERT INTO users (phone_number, phone_hash, role, is_phone_verified, is_active)
         VALUES ('+919876599001', 'hash_rls_driver_a', 'driver', TRUE, TRUE)
         ON CONFLICT (phone_number) WHERE deleted_at IS NULL DO UPDATE SET updated_at = NOW()
         RETURNING id`
      );
      driverAId = a.rows[0].id;

      const b = await client.query<{ id: string }>(
        `INSERT INTO users (phone_number, phone_hash, role, is_phone_verified, is_active)
         VALUES ('+919876599002', 'hash_rls_driver_b', 'driver', TRUE, TRUE)
         ON CONFLICT (phone_number) WHERE deleted_at IS NULL DO UPDATE SET updated_at = NOW()
         RETURNING id`
      );
      driverBId = b.rows[0].id;

      await client.query(
        `INSERT INTO driver_profiles (user_id, full_name, city, vehicle_type, vehicle_number)
         VALUES ($1, 'RLS Driver A', 'Bengaluru', 'auto', 'KA01RLS0001')
         ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name`,
        [driverAId]
      );

      const vA = await client.query<{ id: string }>(
        `INSERT INTO driver_vehicles (user_id, registration_number, vehicle_type, vehicle_model, status, is_primary)
         VALUES ($1, 'KA01RLS0001', 'auto', 'Bajaj RE', 'active', TRUE)
         ON CONFLICT (user_id, registration_number) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [driverAId]
      );
      vehicleAId = vA.rows[0].id;

      const planRes = await client.query<{ id: string }>(
        `SELECT id FROM subscription_plans WHERE code = 'monthly_199' LIMIT 1`
      );
      const planId = planRes.rows[0].id;

      const existingSub = await client.query<{ id: string }>(
        `SELECT id FROM user_subscriptions WHERE user_id = $1 LIMIT 1`,
        [driverAId]
      );
      if (existingSub.rows[0]) {
        subscriptionAId = existingSub.rows[0].id;
      } else {
        const subA = await client.query<{ id: string }>(
          `INSERT INTO user_subscriptions (user_id, plan_id, plan_code, status, starts_at, expires_at)
           VALUES ($1, $2, 'monthly_199', 'active', NOW(), NOW() + INTERVAL '30 days')
           RETURNING id`,
          [driverAId, planId]
        );
        subscriptionAId = subA.rows[0].id;
      }

      const txA = await client.query<{ id: string }>(
        `INSERT INTO payment_transactions
          (user_id, plan_id, subscription_id, razorpay_order_id, razorpay_payment_id, amount_paise, currency, status, verified_server_side)
         VALUES ($1, $2, $3, 'order_rls_test_a', 'pay_rls_test_a', 19900, 'INR', 'captured', TRUE)
         ON CONFLICT (razorpay_order_id) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [driverAId, planId, subscriptionAId]
      );
      paymentAId = txA.rows[0].id;

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }, 60_000);

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('Verifies migrations 001–014 are repeatable, rideassist_app is NOLOGIN NOBYPASSRLS, and FORCE RLS is active on all 21 domain tables', async () => {
    // Repeatability check: second pass applies 0 new migrations
    const reApplied = await applyMigrationsIdempotently(pool);
    expect(reApplied).toEqual([]);

    const migRes = await pool.query<{ version: string }>('SELECT version FROM schema_migrations');
    const recorded = new Set(migRes.rows.map((r) => r.version));
    for (const file of MIGRATION_FILES) {
      expect(recorded.has(file)).toBe(true);
    }

    const roleRes = await pool.query<{ rolcanlogin: boolean; rolbypassrls: boolean }>(
      `SELECT rolcanlogin, rolbypassrls FROM pg_roles WHERE rolname = 'rideassist_app'`
    );
    expect(roleRes.rows[0]).toEqual({ rolcanlogin: false, rolbypassrls: false });

    const rlsRes = await pool.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity
       FROM pg_class
       WHERE relname = ANY($1::text[])`,
      [ALL_RLS_TABLES]
    );
    expect(rlsRes.rows.length).toBe(ALL_RLS_TABLES.length);
    for (const row of rlsRes.rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }

    // Verify every RLS-protected table defines at least one active policy in pg_policies
    const polRes = await pool.query<{ tablename: string; cnt: string }>(
      `SELECT tablename, COUNT(*)::text AS cnt
       FROM pg_policies
       WHERE schemaname = 'public' AND tablename = ANY($1::text[])
       GROUP BY tablename`,
      [ALL_RLS_TABLES]
    );
    expect(polRes.rows.length).toBe(ALL_RLS_TABLES.length);
    for (const row of polRes.rows) {
      expect(Number(row.cnt)).toBeGreaterThanOrEqual(1);
    }
  }, 60_000);

  it('Enforces strict cross-driver isolation, denies anonymous access, protects financial tables, and honors explicit admin policies under rideassist_app', async () => {
    const client = await pool.connect();
    try {
      // 1. Anonymous context sees 0 private records across all sensitive tables
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', '', true)`);
      await client.query(`SELECT set_config('app.current_user_role', 'anonymous', true)`);

      expect((await client.query('SELECT id FROM users')).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM driver_profiles')).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM driver_vehicles')).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM user_subscriptions')).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM payment_transactions')).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM payment_refunds')).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM admin_audit_logs')).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM payment_audit_logs')).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM ride_opportunities')).rows).toHaveLength(0);
      await client.query('COMMIT');

      // 2. Driver A CAN read own profile, vehicle, subscription, and payment
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [driverAId]);
      await client.query(`SELECT set_config('app.current_user_role', 'driver', true)`);

      expect((await client.query('SELECT id FROM driver_vehicles WHERE id = $1', [vehicleAId])).rows).toHaveLength(1);
      expect((await client.query('SELECT id FROM user_subscriptions WHERE id = $1', [subscriptionAId])).rows).toHaveLength(1);
      expect((await client.query('SELECT id FROM payment_transactions WHERE id = $1', [paymentAId])).rows).toHaveLength(1);
      await client.query('COMMIT');

      // 3. Driver B CANNOT read, update, or delete Driver A's records across all tables
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [driverBId]);
      await client.query(`SELECT set_config('app.current_user_role', 'driver', true)`);

      expect((await client.query('SELECT id FROM users WHERE id = $1', [driverAId])).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM driver_profiles WHERE user_id = $1', [driverAId])).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM driver_vehicles WHERE id = $1', [vehicleAId])).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM user_subscriptions WHERE id = $1', [subscriptionAId])).rows).toHaveLength(0);
      expect((await client.query('SELECT id FROM payment_transactions WHERE id = $1', [paymentAId])).rows).toHaveLength(0);

      expect(
        (await client.query(`UPDATE driver_vehicles SET vehicle_model = 'HACKED' WHERE id = $1 RETURNING id`, [vehicleAId]))
          .rows
      ).toHaveLength(0);
      expect(
        (await client.query(`DELETE FROM driver_vehicles WHERE id = $1 RETURNING id`, [vehicleAId])).rows
      ).toHaveLength(0);

      // 4. Ordinary driver sessions CANNOT mutate financial tables or admin_audit_logs
      await expect(
        client.query(
          `INSERT INTO user_subscriptions (user_id, plan_id, plan_code, status, starts_at, expires_at)
           SELECT $1, id, code, 'active', NOW(), NOW() + INTERVAL '365 days'
           FROM subscription_plans WHERE code = 'yearly_1999' LIMIT 1`,
          [driverBId]
        )
      ).rejects.toThrow();
      await client.query('ROLLBACK');

      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [driverBId]);
      await client.query(`SELECT set_config('app.current_user_role', 'driver', true)`);
      await expect(
        client.query(
          `INSERT INTO payment_transactions (user_id, plan_id, razorpay_order_id, amount_paise, currency, status)
           SELECT $1, id, 'order_forged_by_driver', 19900, 'INR', 'captured'
           FROM subscription_plans WHERE code = 'monthly_199' LIMIT 1`,
          [driverBId]
        )
      ).rejects.toThrow();
      await client.query('ROLLBACK');

      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [driverBId]);
      await client.query(`SELECT set_config('app.current_user_role', 'driver', true)`);
      await expect(
        client.query(
          `INSERT INTO payment_refunds (transaction_id, user_id, amount_paise, status)
           VALUES ($1, $2, 100, 'processed')`,
          [paymentAId, driverBId]
        )
      ).rejects.toThrow();
      await client.query('ROLLBACK');

      // 5. Explicit admin context CAN read driver records and append admin_audit_logs, but cannot delete audit logs
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', '', true)`);
      await client.query(`SELECT set_config('app.current_user_role', 'admin', true)`);

      expect((await client.query('SELECT id FROM users WHERE id = $1', [driverAId])).rows).toHaveLength(1);
      const auditIns = await client.query<{ id: string }>(
        `INSERT INTO admin_audit_logs (actor_admin_id, action, target_type, target_id, details)
         VALUES (NULL, 'rls_verification_probe', 'system', 'p0-6', '{"verified":true}'::jsonb)
         RETURNING id`
      );
      expect(auditIns.rows).toHaveLength(1);
      // Append-only: rideassist_app has only SELECT, INSERT on admin_audit_logs (no DELETE privilege)
      await expect(
        client.query('DELETE FROM admin_audit_logs WHERE id = $1', [auditIns.rows[0].id])
      ).rejects.toThrow();
      await client.query('ROLLBACK');

      // 6. Phase 2 payment_audit_logs: ordinary driver CANNOT insert/update/delete; admin/system_auth can INSERT & SELECT, CANNOT UPDATE or DELETE (append-only)
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [driverBId]);
      await client.query(`SELECT set_config('app.current_user_role', 'driver', true)`);
      await expect(
        client.query(
          `INSERT INTO payment_audit_logs (transaction_id, user_id, event_type, actor_type, new_status)
           VALUES ($1, $2, 'order_created', 'driver', 'created')`,
          [paymentAId, driverBId]
        )
      ).rejects.toThrow();
      await client.query('ROLLBACK');

      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', '', true)`);
      await client.query(`SELECT set_config('app.current_user_role', 'admin', true)`);
      const payAuditIns = await client.query<{ id: string }>(
        `INSERT INTO payment_audit_logs (transaction_id, user_id, event_type, actor_type, new_status)
         VALUES ($1, $2, 'order_created', 'system', 'created')
         RETURNING id`,
        [paymentAId, driverAId]
      );
      expect(payAuditIns.rows).toHaveLength(1);
      await expect(
        client.query(`UPDATE payment_audit_logs SET new_status = 'tampered' WHERE id = $1`, [payAuditIns.rows[0].id])
      ).rejects.toThrow();
      await client.query('ROLLBACK');

      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', '', true)`);
      await client.query(`SELECT set_config('app.current_user_role', 'admin', true)`);
      const payAuditIns2 = await client.query<{ id: string }>(
        `INSERT INTO payment_audit_logs (transaction_id, user_id, event_type, actor_type, new_status)
         VALUES ($1, $2, 'order_created', 'system', 'created')
         RETURNING id`,
        [paymentAId, driverAId]
      );
      await expect(
        client.query('DELETE FROM payment_audit_logs WHERE id = $1', [payAuditIns2.rows[0].id])
      ).rejects.toThrow();
      await client.query('ROLLBACK');

      // 7. Verify soft-deleted driver's payment & subscription history remain intact in PostgreSQL
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', '', true)`);
      await client.query(`SELECT set_config('app.current_user_role', 'system_auth', true)`);
      await client.query(
        `UPDATE users SET deleted_at = NOW(), is_active = FALSE WHERE id = $1`,
        [driverAId]
      );
      expect(
        (await client.query('SELECT id FROM payment_transactions WHERE id = $1', [paymentAId])).rows
      ).toHaveLength(1);
      expect(
        (await client.query('SELECT id FROM user_subscriptions WHERE id = $1', [subscriptionAId])).rows
      ).toHaveLength(1);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  }, 60_000);
});
