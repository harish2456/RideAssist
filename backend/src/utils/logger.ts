const SENSITIVE_KEYS = new Set([
  'password',
  'password_hash',
  'otp',
  'devotp',
  'otp_hash',
  'authorization',
  'token',
  'accesstoken',
  'refreshtoken',
  'refresh_token_hash',
  'secret',
  'jwt_access_secret',
  'jwt_refresh_secret',
  'otp_hmac_secret',
  'razorpay_signature',
  'razorpay_key_secret',
  'razorpay_webhook_secret',
]);

function redact(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (typeof input !== 'object') return input;
  if (Array.isArray(input)) return input.map(redact);

  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      out[key] = redact(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    console.log(
      JSON.stringify({
        level: 'info',
        ts: new Date().toISOString(),
        message,
        ...(meta ? { meta: redact(meta) } : {}),
      })
    );
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    console.warn(
      JSON.stringify({
        level: 'warn',
        ts: new Date().toISOString(),
        message,
        ...(meta ? { meta: redact(meta) } : {}),
      })
    );
  },
  error(message: string, meta?: Record<string, unknown>): void {
    console.error(
      JSON.stringify({
        level: 'error',
        ts: new Date().toISOString(),
        message,
        ...(meta ? { meta: redact(meta) } : {}),
      })
    );
  },
};
