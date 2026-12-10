import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { query, resetTestDatabase } from '../src/config/database';
import { parseEnv } from '../src/config/env';
import { hashPassword, hashPhoneNumber } from '../src/utils/crypto';

const app = createApp();

describe('RideAssist Phase 1 — Backend Architecture, Schema & Auth Tests', () => {
  let driverAccessToken = '';
  let driverRefreshToken = '';
  let secondDriverAccessToken = '';

  beforeAll(async () => {
    await resetTestDatabase();
  });

  it('GET /health returns Phase 1 healthy response', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.service).toBe('rideassist-backend');
    expect(res.body.phase).toBeGreaterThanOrEqual(1);
  });

  it('CORS policy rejects untrusted origins with 403 and accepts allowlisted origins', async () => {
    const blocked = await request(app)
      .get('/health')
      .set('Origin', 'https://malicious.example.com');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('CORS_ORIGIN_DENIED');

    const allowed = await request(app)
      .options('/api/v1/auth/request-otp')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');
    expect(allowed.status).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('parseEnv() enforces strict fail-fast validation in production mode', () => {
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/rideassist',
        JWT_ACCESS_SECRET: 'short',
        JWT_REFRESH_SECRET: 'short2',
        OTP_HMAC_SECRET: 'short3',
        OTP_MODE: 'msg91',
        CORS_ALLOWED_ORIGINS: 'https://admin.rideassist.in',
      })
    ).toThrow(/JWT_ACCESS_SECRET/);

    const strongA = 'a'.repeat(40);
    const strongB = 'b'.repeat(40);
    const strongC = 'c'.repeat(40);
    const strongD = 'd'.repeat(40);
    const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const strongEcKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/rideassist',
        JWT_ACCESS_SECRET: strongA,
        JWT_REFRESH_SECRET: strongA, // identical must fail
        OTP_HMAC_SECRET: strongC,
        ENTITLEMENT_SIGNING_SECRET: strongD,
        ENTITLEMENT_SIGNING_PRIVATE_KEY: strongEcKeyPem,
        OTP_MODE: 'msg91',
        RAZORPAY_KEY_ID: 'rzp_live_1234567890',
        RAZORPAY_KEY_SECRET: 'live_secret_1234567890',
        RAZORPAY_WEBHOOK_SECRET: 'live_webhook_1234567890',
        CORS_ALLOWED_ORIGINS: 'https://admin.rideassist.in',
      })
    ).toThrow(/distinct/);

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/rideassist',
        JWT_ACCESS_SECRET: strongA,
        JWT_REFRESH_SECRET: strongB,
        OTP_HMAC_SECRET: strongC,
        ENTITLEMENT_SIGNING_SECRET: strongD,
        ENTITLEMENT_SIGNING_PRIVATE_KEY: strongEcKeyPem,
        OTP_MODE: 'dev',
        RAZORPAY_KEY_ID: 'rzp_live_1234567890',
        RAZORPAY_KEY_SECRET: 'live_secret_1234567890',
        RAZORPAY_WEBHOOK_SECRET: 'live_webhook_1234567890',
        CORS_ALLOWED_ORIGINS: 'https://admin.rideassist.in',
      })
    ).toThrow(/OTP_MODE=dev/);

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/rideassist',
        JWT_ACCESS_SECRET: strongA,
        JWT_REFRESH_SECRET: strongB,
        OTP_HMAC_SECRET: strongC,
        ENTITLEMENT_SIGNING_SECRET: strongD,
        ENTITLEMENT_SIGNING_PRIVATE_KEY: strongEcKeyPem,
        OTP_MODE: 'msg91',
        RAZORPAY_KEY_ID: 'rzp_test_not_allowed_in_prod',
        RAZORPAY_KEY_SECRET: 'secret_1234567890',
        RAZORPAY_WEBHOOK_SECRET: 'webhook_1234567890',
        CORS_ALLOWED_ORIGINS: 'https://admin.rideassist.in',
      })
    ).toThrow(/rzp_test/);

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/rideassist',
        JWT_ACCESS_SECRET: strongA,
        JWT_REFRESH_SECRET: strongB,
        OTP_HMAC_SECRET: strongC,
        ENTITLEMENT_SIGNING_SECRET: strongD,
        // Missing ENTITLEMENT_SIGNING_PRIVATE_KEY must fail in production
        OTP_MODE: 'msg91',
        RAZORPAY_KEY_ID: 'rzp_live_1234567890',
        RAZORPAY_KEY_SECRET: 'live_secret_1234567890',
        RAZORPAY_WEBHOOK_SECRET: 'live_webhook_1234567890',
        CORS_ALLOWED_ORIGINS: 'https://admin.rideassist.in',
      })
    ).toThrow(/ENTITLEMENT_SIGNING_PRIVATE_KEY/);

    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/rideassist',
        JWT_ACCESS_SECRET: strongA,
        JWT_REFRESH_SECRET: strongB,
        OTP_HMAC_SECRET: strongC,
        ENTITLEMENT_SIGNING_SECRET: strongD,
        ENTITLEMENT_SIGNING_PRIVATE_KEY: strongEcKeyPem,
        // Missing REDIS_URL must fail in production (no silent MemoryStore fallback)
        OTP_MODE: 'msg91',
        RAZORPAY_KEY_ID: 'rzp_live_1234567890',
        RAZORPAY_KEY_SECRET: 'live_secret_1234567890',
        RAZORPAY_WEBHOOK_SECRET: 'live_webhook_1234567890',
        CORS_ALLOWED_ORIGINS: 'https://admin.rideassist.in',
      })
    ).toThrow(/REDIS_URL/);

    const validProd = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/rideassist',
      JWT_ACCESS_SECRET: strongA,
      JWT_REFRESH_SECRET: strongB,
      OTP_HMAC_SECRET: strongC,
      ENTITLEMENT_SIGNING_SECRET: strongD,
      ENTITLEMENT_SIGNING_PRIVATE_KEY: strongEcKeyPem,
      REDIS_URL: 'rediss://default:secret@redis.internal:6379/0',
      OTP_MODE: 'msg91',
      RAZORPAY_KEY_ID: 'rzp_live_1234567890',
      RAZORPAY_KEY_SECRET: 'live_secret_1234567890',
      RAZORPAY_WEBHOOK_SECRET: 'live_webhook_1234567890',
      CORS_ALLOWED_ORIGINS: 'https://admin.rideassist.in',
    });
    expect(validProd.NODE_ENV).toBe('production');
    expect(validProd.CORS_ALLOWED_ORIGINS).toEqual(['https://admin.rideassist.in']);
  });

  it('Rejects invalid Indian phone numbers on OTP request', async () => {
    const res = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '1234567890', purpose: 'register' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_PHONE');
  });

  it('Enforces OTP resend cooldown, purpose binding, wrong-attempt lockout, and expiry', async () => {
    const phone = '9876500001';
    const first = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: phone, purpose: 'register' });
    expect(first.status).toBe(200);
    expect(first.body.data.phoneNumber).toBe('+919876500001');
    expect(first.body.data.devOtp).toMatch(/^\d{6}$/);

    // Immediate resend must hit cooldown
    const resend = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: phone, purpose: 'register' });
    expect(resend.status).toBe(429);
    expect(resend.body.error.code).toBe('OTP_RESEND_COOLDOWN');

    // Wrong purpose must fail
    const wrongPurpose = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: phone, otp: first.body.data.devOtp, purpose: 'login' });
    expect(wrongPurpose.status).toBe(400);
    expect(wrongPurpose.body.error.code).toBe('OTP_NOT_FOUND');

    // 4 wrong OTP attempts -> INVALID_OTP; 5th attempt -> OTP_ACCOUNT_LOCKED
    const badCode = first.body.data.devOtp === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 4; i++) {
      const attempt = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ phoneNumber: phone, otp: badCode, purpose: 'register' });
      expect(attempt.status).toBe(400);
      expect(attempt.body.error.code).toBe('INVALID_OTP');
      expect(attempt.body.error.details.attemptsRemaining).toBe(5 - i);
    }

    const fifth = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: phone, otp: badCode, purpose: 'register' });
    expect(fifth.status).toBe(429);
    expect(fifth.body.error.code).toBe('OTP_ACCOUNT_LOCKED');

    // Requesting a new OTP while locked must also be rejected
    const whileLocked = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: phone, purpose: 'register' });
    expect(whileLocked.status).toBe(429);
    expect(whileLocked.body.error.code).toBe('OTP_ACCOUNT_LOCKED');

    // Expired OTP rejection check on a separate number
    const expPhone = '9876500002';
    const expReq = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: expPhone, purpose: 'login' });
    expect(expReq.status).toBe(200);
    await query(
      `UPDATE otp_verifications SET expires_at = NOW() - INTERVAL '1 minute' WHERE phone_number = $1`,
      ['+919876500002']
    );
    const expVerify = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: expPhone, otp: expReq.body.data.devOtp, purpose: 'login' });
    expect(expVerify.status).toBe(400);
    expect(expVerify.body.error.code).toBe('OTP_EXPIRED');
  });

  it('Completes registration -> OTP verify -> 24h free trial -> profile creation & editing', async () => {
    const phone = '9876543210';
    const otpRes = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: phone, purpose: 'register' });
    expect(otpRes.status).toBe(200);

    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({
        phoneNumber: phone,
        otp: otpRes.body.data.devOtp,
        purpose: 'register',
        deviceLabel: 'Pixel 8 Emulator',
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.trialGranted).toBe(true);
    expect(verifyRes.body.data.subscription.status).toBe('trial');
    expect(verifyRes.body.data.subscription.hasAccess).toBe(true);
    expect(verifyRes.body.data.subscription.remainingSeconds).toBeGreaterThan(23 * 3600);

    driverAccessToken = verifyRes.body.data.accessToken;
    driverRefreshToken = verifyRes.body.data.refreshToken;

    // Create profile
    const profileRes = await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${driverAccessToken}`)
      .send({
        fullName: 'Ramesh Kumar',
        city: 'Bengaluru',
        vehicleType: 'auto',
        vehicleNumber: 'KA01AB1234',
        preferredPlatformSlugs: ['uber', 'rapido', 'namma_yatri'],
      });
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.profileCompleted).toBe(true);
    expect(profileRes.body.data.profile.fullName).toBe('Ramesh Kumar');
    expect(profileRes.body.data.preferredPlatforms.length).toBe(6);
    expect(
      profileRes.body.data.preferredPlatforms.every(
        (p: { notificationFormatVerified: boolean }) => p.notificationFormatVerified === false
      )
    ).toBe(true);

    // Edit profile & verify persistence via GET /me
    const editRes = await request(app)
      .put('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${driverAccessToken}`)
      .send({
        fullName: 'Ramesh K.',
        city: 'Mysuru',
        vehicleType: 'cab_sedan',
        vehicleNumber: 'KA09CD5678',
        preferredPlatformSlugs: ['uber', 'namma_yatri'],
      });
    expect(editRes.status).toBe(200);

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${driverAccessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.profile.city).toBe('Mysuru');
    expect(meRes.body.data.profile.vehicleType).toBe('cab_sedan');
  });

  it('Rotates refresh tokens and revokes all sessions on refresh token reuse attack', async () => {
    const oldAccess = driverAccessToken;
    const oldRefresh = driverRefreshToken;

    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: oldRefresh });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.accessToken).toBeTruthy();
    expect(refreshed.body.data.refreshToken).not.toBe(oldRefresh);

    const newAccess = refreshed.body.data.accessToken;

    // Old access token from rotated session is immediately revoked
    const staleMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccess}`);
    expect(staleMe.status).toBe(401);
    expect(staleMe.body.error.code).toBe('SESSION_REVOKED');

    // New access token works
    const activeMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${newAccess}`);
    expect(activeMe.status).toBe(200);

    // Replaying the already-rotated old refresh token triggers reuse detection & revokes the new session too!
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: oldRefresh });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    const revokedAfterReplay = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${newAccess}`);
    expect(revokedAfterReplay.status).toBe(401);
    expect(revokedAfterReplay.body.error.code).toBe('SESSION_REVOKED');
  });

  it('Logout immediately revokes existing access token', async () => {
    const phone = '9876500099';
    const otpReq = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: phone, purpose: 'login' });
    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: phone, otp: otpReq.body.data.devOtp, purpose: 'login' });
    secondDriverAccessToken = verifyRes.body.data.accessToken;

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${secondDriverAccessToken}`)
      .send({ allDevices: false });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.data.loggedOut).toBe(true);

    const afterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${secondDriverAccessToken}`);
    expect(afterLogout.status).toBe(401);
    expect(afterLogout.body.error.code).toBe('SESSION_REVOKED');
  });

  it('Blocks admin accounts from driver OTP login and enforces RBAC on admin routes', async () => {
    const adminPhone = '+919999900001';
    const adminEmail = 'admin@rideassist.in';
    const adminPassword = 'StrongAdminPassword!2026';
    const pwHash = await hashPassword(adminPassword);

    await query(
      `INSERT INTO users (phone_number, phone_hash, email, password_hash, role, is_phone_verified, is_active)
       VALUES ($1, $2, $3, $4, 'super_admin', TRUE, TRUE)`,
      [adminPhone, hashPhoneNumber(adminPhone), adminEmail, pwHash]
    );

    // Admin phone must be rejected on driver OTP endpoint
    const adminOtpAttempt = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: adminPhone, purpose: 'login' });
    expect(adminOtpAttempt.status).toBe(403);
    expect(adminOtpAttempt.body.error.code).toBe('ADMIN_OTP_FORBIDDEN');

    // Admin password login succeeds
    const adminLoginRes = await request(app)
      .post('/api/v1/auth/admin-login')
      .send({ email: adminEmail, password: adminPassword });
    expect(adminLoginRes.status).toBe(200);
    expect(adminLoginRes.body.data.admin.role).toBe('super_admin');

    const adminPing = await request(app)
      .get('/api/v1/auth/admin/me')
      .set('Authorization', `Bearer ${adminLoginRes.body.data.accessToken}`);
    expect(adminPing.status).toBe(200);
    expect(adminPing.body.data.role).toBe('super_admin');

    // Fresh driver session must be rejected from admin route with 403
    const driverOtp = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '9876500077', purpose: 'login' });
    const driverAuth = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: '9876500077', otp: driverOtp.body.data.devOtp, purpose: 'login' });

    const forbidden = await request(app)
      .get('/api/v1/auth/admin/me')
      .set('Authorization', `Bearer ${driverAuth.body.data.accessToken}`);
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });

  it('Account deletion revokes access immediately and prevents free-trial abuse on re-registration', async () => {
    const phone = '9876500055';
    const otp1 = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: phone, purpose: 'register' });
    const auth1 = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: phone, otp: otp1.body.data.devOtp, purpose: 'register' });
    expect(auth1.body.data.trialGranted).toBe(true);
    expect(auth1.body.data.subscription.hasAccess).toBe(true);

    const token1 = auth1.body.data.accessToken;

    // Delete account
    const delRes = await request(app)
      .delete('/api/v1/auth/account')
      .set('Authorization', `Bearer ${token1}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);

    // Existing token is immediately rejected
    const afterDel = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`);
    expect(afterDel.status).toBe(401);
    expect(afterDel.body.error.code).toBe('ACCOUNT_DELETED');

    // Re-register with the exact same phone -> succeeds cleanly without 23505 AND grants NO second trial
    const otp2 = await request(app)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: phone, purpose: 'register' });
    expect(otp2.status).toBe(200);

    const auth2 = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ phoneNumber: phone, otp: otp2.body.data.devOtp, purpose: 'register' });
    expect(auth2.status).toBe(200);
    expect(auth2.body.data.trialGranted).toBe(false);
    expect(auth2.body.data.subscription.hasAccess).toBe(false);
  });

  it('PostgreSQL schema & RLS migrations enforce FORCE RLS on all 16 tables and restrict billing deletions', () => {
    const migrationsDir = path.resolve(__dirname, '../migrations');
    const schemaSql = fs.readFileSync(path.join(migrationsDir, '001_initial_schema.sql'), 'utf8');
    const rlsSql = fs.readFileSync(path.join(migrationsDir, '002_rls_policies.sql'), 'utf8');

    const expectedTables = [
      'users',
      'otp_verifications',
      'user_sessions',
      'driver_profiles',
      'supported_platforms',
      'user_platform_preferences',
      'ride_preferences',
      'ride_notifications',
      'ride_activity',
      'subscription_plans',
      'trial_redemptions',
      'user_subscriptions',
      'payment_transactions',
      'razorpay_webhook_events',
      'notification_logs',
      'support_tickets',
    ];

    for (const tbl of expectedTables) {
      expect(schemaSql).toContain(`CREATE TABLE IF NOT EXISTS ${tbl}`);
      expect(rlsSql).toContain(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;`);
      expect(rlsSql).toContain(`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY;`);
    }

    expect(schemaSql).toContain('ON DELETE RESTRICT');
    expect(rlsSql).toContain('CREATE TRIGGER trg_users_guard_privileged_columns');
    expect(rlsSql).toContain('CREATE ROLE rideassist_app NOLOGIN NOBYPASSRLS;');
  });
});
