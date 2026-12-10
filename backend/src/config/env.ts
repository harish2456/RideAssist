import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3000'),

  DATABASE_URL: z.string().optional().default(''),
  DB_SSL: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  DB_SSL_REJECT_UNAUTHORIZED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  DB_ENFORCE_RLS: z
    .string()
    .optional(),
  DB_RLS_ROLE: z.string().default('rideassist_app'),
  USE_IN_MEMORY_DB: z
    .string()
    .optional()
    .transform((v) => v === 'true'),

  JWT_ACCESS_SECRET: z.string().optional().default(''),
  JWT_REFRESH_SECRET: z.string().optional().default(''),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('30d'),
  OTP_HMAC_SECRET: z.string().optional().default(''),
  ENTITLEMENT_SIGNING_SECRET: z.string().optional().default(''),
  ENTITLEMENT_SIGNING_PRIVATE_KEY: z.string().optional().default(''),
  ENTITLEMENT_SIGNING_PUBLIC_KEY: z.string().optional().default(''),
  ENTITLEMENT_OFFLINE_GRACE_SECONDS: z.coerce.number().int().min(60).max(7200).default(1800),
  REDIS_URL: z.string().optional().default(''),
  ADMIN_LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(15).default(5),
  ADMIN_LOGIN_LOCKOUT_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),

  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),

  OTP_MODE: z.enum(['dev', 'supabase', 'sms_webhook', 'msg91', 'twilio']).default('dev'),
  OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(10).default(5),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).max(300).default(30),
  OTP_LOCKOUT_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),

  MSG91_AUTH_KEY: z.string().optional().default(''),
  MSG91_TEMPLATE_ID: z.string().optional().default(''),
  TWILIO_ACCOUNT_SID: z.string().optional().default(''),
  TWILIO_AUTH_TOKEN: z.string().optional().default(''),
  TWILIO_FROM_NUMBER: z.string().optional().default(''),
  SMS_WEBHOOK_URL: z.string().optional().default(''),
  SMS_WEBHOOK_API_KEY: z.string().optional().default(''),

  SUPABASE_URL: z.string().optional().default(''),
  SUPABASE_ANON_KEY: z.string().optional().default(''),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional().default(''),

  INITIAL_ADMIN_EMAIL: z.string().optional().default(''),
  INITIAL_ADMIN_PHONE: z.string().optional().default(''),
  INITIAL_ADMIN_PASSWORD: z.string().optional().default(''),
});

export interface AppEnv {
  NODE_ENV: 'development' | 'test' | 'staging' | 'production';
  PORT: number;
  CORS_ALLOWED_ORIGINS: string[];
  DATABASE_URL: string;
  DB_SSL: boolean;
  DB_SSL_REJECT_UNAUTHORIZED: boolean;
  DB_ENFORCE_RLS: boolean;
  DB_RLS_ROLE: string;
  USE_IN_MEMORY_DB: boolean;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  JWT_ACCESS_TTL: string;
  JWT_REFRESH_TTL: string;
  OTP_HMAC_SECRET: string;
  ENTITLEMENT_SIGNING_SECRET: string;
  ENTITLEMENT_SIGNING_PRIVATE_KEY: string;
  ENTITLEMENT_SIGNING_PUBLIC_KEY: string;
  ENTITLEMENT_OFFLINE_GRACE_SECONDS: number;
  REDIS_URL: string;
  ADMIN_LOGIN_MAX_ATTEMPTS: number;
  ADMIN_LOGIN_LOCKOUT_SECONDS: number;
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  RAZORPAY_WEBHOOK_SECRET: string;
  OTP_MODE: 'dev' | 'supabase' | 'sms_webhook' | 'msg91' | 'twilio';
  OTP_TTL_SECONDS: number;
  OTP_MAX_ATTEMPTS: number;
  OTP_RESEND_COOLDOWN_SECONDS: number;
  OTP_LOCKOUT_SECONDS: number;
  MSG91_AUTH_KEY: string;
  MSG91_TEMPLATE_ID: string;
  TWILIO_ACCOUNT_SID: string;
  TWILIO_AUTH_TOKEN: string;
  TWILIO_FROM_NUMBER: string;
  SMS_WEBHOOK_URL: string;
  SMS_WEBHOOK_API_KEY: string;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  INITIAL_ADMIN_EMAIL: string;
  INITIAL_ADMIN_PHONE: string;
  INITIAL_ADMIN_PASSWORD: string;
}

const PLACEHOLDER_MARKERS = ['replace', 'changeme', 'example', 'placeholder', 'dev-only'];

function looksLikePlaceholder(value: string): boolean {
  const lower = value.toLowerCase();
  return PLACEHOLDER_MARKERS.some((m) => lower.includes(m));
}

export function parseEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = rawEnvSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Environment validation failed: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
  }
  const d = parsed.data;
  const isStrictEnv = d.NODE_ENV === 'production' || d.NODE_ENV === 'staging';

  // Local dev/test defaults are allowed strictly outside staging/production
  const jwtAccessSecret =
    d.JWT_ACCESS_SECRET ||
    (!isStrictEnv ? 'dev-only-access-secret-rideassist-phase1-local-key-32bytes' : '');
  const jwtRefreshSecret =
    d.JWT_REFRESH_SECRET ||
    (!isStrictEnv ? 'dev-only-refresh-secret-rideassist-phase1-local-key-32bytes' : '');
  const otpHmacSecret =
    d.OTP_HMAC_SECRET ||
    (!isStrictEnv ? 'dev-only-otp-hmac-secret-rideassist-phase1-local-key-32bytes' : '');
  const entitlementSigningSecret =
    d.ENTITLEMENT_SIGNING_SECRET ||
    (!isStrictEnv ? 'dev-only-entitlement-signing-secret-rideassist-phase2-32bytes' : '');
  const databaseUrl =
    d.DATABASE_URL ||
    (!isStrictEnv ? 'postgresql://postgres:postgres@localhost:5432/rideassist' : '');

  const corsOrigins = d.CORS_ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0 && o !== '*');

  const dbEnforceRls =
    d.DB_ENFORCE_RLS === undefined || d.DB_ENFORCE_RLS === ''
      ? isStrictEnv
      : d.DB_ENFORCE_RLS === 'true';

  if (isStrictEnv) {
    if (!databaseUrl || d.USE_IN_MEMORY_DB) {
      throw new Error('DATABASE_URL must be configured and USE_IN_MEMORY_DB must be false in staging/production.');
    }
    if (jwtAccessSecret.length < 32 || looksLikePlaceholder(jwtAccessSecret)) {
      throw new Error('JWT_ACCESS_SECRET must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (jwtRefreshSecret.length < 32 || looksLikePlaceholder(jwtRefreshSecret)) {
      throw new Error('JWT_REFRESH_SECRET must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (jwtAccessSecret === jwtRefreshSecret) {
      throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct.');
    }
    if (otpHmacSecret.length < 32 || looksLikePlaceholder(otpHmacSecret)) {
      throw new Error('OTP_HMAC_SECRET must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (entitlementSigningSecret.length < 32 || looksLikePlaceholder(entitlementSigningSecret)) {
      throw new Error('ENTITLEMENT_SIGNING_SECRET must be a non-placeholder secret of at least 32 characters in staging/production.');
    }
    if (
      entitlementSigningSecret === jwtAccessSecret ||
      entitlementSigningSecret === jwtRefreshSecret
    ) {
      throw new Error('ENTITLEMENT_SIGNING_SECRET must be distinct from JWT secrets.');
    }
    if (d.NODE_ENV === 'production') {
      if (!d.RAZORPAY_KEY_ID || !d.RAZORPAY_KEY_SECRET || !d.RAZORPAY_WEBHOOK_SECRET) {
        throw new Error('RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET are required in production.');
      }
      if (d.RAZORPAY_KEY_ID.startsWith('rzp_test_')) {
        throw new Error('Razorpay Test Mode keys (rzp_test_*) are forbidden in production.');
      }
    }
    if (d.OTP_MODE === 'dev') {
      throw new Error('OTP_MODE=dev is forbidden in staging/production.');
    }
    if (corsOrigins.length === 0) {
      throw new Error('CORS_ALLOWED_ORIGINS must specify at least one explicit origin in staging/production.');
    }
    if (d.NODE_ENV === 'production' && corsOrigins.some((o) => !o.startsWith('https://'))) {
      throw new Error('All CORS_ALLOWED_ORIGINS must use https:// in production.');
    }
    if (!dbEnforceRls) {
      throw new Error('DB_ENFORCE_RLS cannot be disabled in staging or production.');
    }
    if (!d.ENTITLEMENT_SIGNING_PRIVATE_KEY || looksLikePlaceholder(d.ENTITLEMENT_SIGNING_PRIVATE_KEY)) {
      throw new Error('ENTITLEMENT_SIGNING_PRIVATE_KEY (ECDSA P-256 PEM or base64 PKCS8) is required in staging/production.');
    }
    if (!d.REDIS_URL || looksLikePlaceholder(d.REDIS_URL)) {
      throw new Error('REDIS_URL is required in staging/production for distributed rate limiting.');
    }
  } else if (jwtAccessSecret === jwtRefreshSecret) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct.');
  }

  return {
    ...d,
    DB_ENFORCE_RLS: dbEnforceRls,
    CORS_ALLOWED_ORIGINS: corsOrigins,
    DATABASE_URL: databaseUrl,
    JWT_ACCESS_SECRET: jwtAccessSecret,
    JWT_REFRESH_SECRET: jwtRefreshSecret,
    OTP_HMAC_SECRET: otpHmacSecret,
    ENTITLEMENT_SIGNING_SECRET: entitlementSigningSecret,
  };
}

export const env: AppEnv = parseEnv();
