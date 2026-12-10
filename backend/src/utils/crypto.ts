import crypto from 'crypto';
import { promisify } from 'util';
import { env } from '../config/env';
import { AppError } from './errors';

const scryptAsync = promisify(crypto.scrypt);

export function normalizeIndianPhone(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[\s\-()]/g, '');
  if (/^\+91[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  throw new AppError(
    'Please enter a valid 10-digit Indian mobile number (starting with 6–9).',
    400,
    'INVALID_PHONE'
  );
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hmacSha256(data: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(data, 'utf8').digest('hex');
}

export function sha256Hex(data: string): string {
  return crypto.createHash('sha256').update(data, 'utf8').digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashOtp(phoneNumber: string, purpose: 'login' | 'register', otpCode: string): string {
  return hmacSha256(`${phoneNumber}:${purpose}:${otpCode}`, env.OTP_HMAC_SECRET);
}

export function hashPhoneNumber(phoneNumber: string): string {
  return hmacSha256(`phone:${phoneNumber}`, env.OTP_HMAC_SECRET);
}

export function hashDeviceId(deviceId: string): string {
  return hmacSha256(`device:${deviceId.trim().toLowerCase()}`, env.OTP_HMAC_SECRET);
}

export function hashRefreshToken(token: string): string {
  return hmacSha256(`refresh:${token}`, env.JWT_REFRESH_SECRET);
}

export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(plainPassword, salt, 64)) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(plainPassword: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexKey] = parts;
  const derived = (await scryptAsync(plainPassword, salt, 64)) as Buffer;
  const expected = Buffer.from(hexKey, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}
