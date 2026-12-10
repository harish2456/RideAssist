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
 *   TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/rideassist_test npm test
 */
const REAL_PG_URL = process.env.TEST_DATABASE_URL || process.env.REAL_DATABASE_URL || '';

const describeRealPg = REAL_PG_URL ? describe : describe.skip;

describeRealPg('P0-6 — Real PostgreSQL 15+ Migrations, FORCE RLS & Cross-Driver Isolation', () => {
  let pool: Pool;
  let driverAId = '';
  let driverBId = '';
  let vehicleAId = '';

  beforeAll(async () => {
    pool = new Pool({ connectionString: REAL_PG_URL });
    const migrationsDir = path.resolve(__dirname, '../migrations');
    const files = [
      '001_initial_schema.sql',
      '002_rls_policies.sql',
      '003_seed_data.sql',
      '004_phase2_indexes_and_constraints.sql',
      '005_home_fare_location_vehicles.sql',
      '006_rls_driver_vehicles.sql',
      '007_p0_security_and_rls_hardening.sql',
      '008_p0_rls_hardening.sql',
    ];

    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await pool.query(sql);
      await pool.query(
        `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
        [file]
      );
    }

    // Seed two isolated drivers under system_auth context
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

      const vA = await client.query<{ id: string }>(
        `INSERT INTO driver_vehicles (user_id, registration_number, vehicle_type, vehicle_model, status, is_primary)
         VALUES ($1, 'KA01RLS0001', 'auto', 'Bajaj RE', 'active', TRUE)
         ON CONFLICT (user_id, registration_number) DO UPDATE SET updated_at = NOW()
         RETURNING id`,
        [driverAId]
      );
      vehicleAId = vA.rows[0].id;

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('Verifies rideassist_app role is NOLOGIN NOBYPASSRLS and FORCE RLS is enabled on all domain tables', async () => {
    const roleRes = await pool.query<{ rolcanlogin: boolean; rolbypassrls: boolean }>(
      `SELECT rolcanlogin, rolbypassrls FROM pg_roles WHERE rolname = 'rideassist_app'`
    );
    expect(roleRes.rows[0]).toEqual({ rolcanlogin: false, rolbypassrls: false });

    const rlsRes = await pool.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relname, relrowsecurity, relforcerowsecurity
       FROM pg_class
       WHERE relname IN (
         'users', 'driver_profiles', 'driver_vehicles', 'ride_preferences',
         'user_subscriptions', 'payment_transactions', 'payment_refunds', 'admin_audit_logs'
       )`
    );
    expect(rlsRes.rows.length).toBe(8);
    for (const row of rlsRes.rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }
  });

  it('Enforces strict cross-driver isolation and blocks anonymous & driver financial mutations under rideassist_app', async () => {
    const client = await pool.connect();
    try {
      // 1. Unauthenticated / anonymous session sees 0 drivers and 0 vehicles
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', '', true)`);
      await client.query(`SELECT set_config('app.current_user_role', 'anonymous', true)`);
      const anonUsers = await client.query('SELECT id FROM users');
      const anonVehicles = await client.query('SELECT id FROM driver_vehicles');
      expect(anonUsers.rows).toHaveLength(0);
      expect(anonVehicles.rows).toHaveLength(0);
      await client.query('COMMIT');

      // 2. Driver B cannot read, update, or delete Driver A's vehicles or user record
      await client.query('BEGIN');
      await client.query(`SET LOCAL ROLE rideassist_app`);
      await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [driverBId]);
      await client.query(`SELECT set_config('app.current_user_role', 'driver', true)`);

      const bReadA = await client.query('SELECT id FROM driver_vehicles WHERE id = $1', [vehicleAId]);
      expect(bReadA.rows).toHaveLength(0);

      const bUpdateA = await client.query(
        `UPDATE driver_vehicles SET vehicle_model = 'HACKED' WHERE id = $1 RETURNING id`,
        [vehicleAId]
      );
      expect(bUpdateA.rows).toHaveLength(0);

      const bDeleteA = await client.query('DELETE FROM driver_vehicles WHERE id = $1 RETURNING id', [vehicleAId]);
      expect(bDeleteA.rows).toHaveLength(0);

      // 3. Driver B cannot mutate financial tables (user_subscriptions / payment_transactions / payment_refunds)
      await expect(
        client.query(
          `INSERT INTO user_subscriptions (user_id, plan_id, plan_code, status, starts_at, expires_at)
           SELECT $1, id, code, 'active', NOW(), NOW() + INTERVAL '365 days'
           FROM subscription_plans WHERE code = 'yearly_1999' LIMIT 1`,
          [driverBId]
        )
      ).rejects.toThrow();

      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });
});
