import { sha256Hex } from './crypto';

export interface PlatformIdentity {
  slug: string;
  name: string;
  packageName: string;
  notificationFormatVerified: false;
}

const KNOWN_PLATFORMS: PlatformIdentity[] = [
  {
    slug: 'uber',
    name: 'Uber Driver',
    packageName: 'com.ubercab.driver',
    notificationFormatVerified: false,
  },
  {
    slug: 'rapido',
    name: 'Rapido Captain',
    packageName: 'com.rapido.rider',
    notificationFormatVerified: false,
  },
  {
    slug: 'namma_yatri',
    name: 'Namma Yatri Driver',
    packageName: 'in.juspay.nammayatripartner',
    notificationFormatVerified: false,
  },
  {
    slug: 'ola',
    name: 'Ola Driver',
    packageName: 'com.olacabs.oladriver',
    notificationFormatVerified: false,
  },
  {
    slug: 'indrive',
    name: 'inDrive Driver',
    packageName: 'sinet.startup.inDriver',
    notificationFormatVerified: false,
  },
];

const PACKAGE_ALIASES: Record<string, string> = {
  'com.ubercab.driver': 'uber',
  'com.rapido.rider': 'rapido',
  'com.rapido.captain': 'rapido',
  'in.juspay.nammayatripartner': 'namma_yatri',
  'com.olacabs.oladriver': 'ola',
  'sinet.startup.indriver': 'indrive',
};

const NON_RIDE_NOTIFICATION_PATTERNS: RegExp[] = [
  /\b(bonus|incentive|quest|streak|referral|refer\s+and\s+earn|cashback|promo|offer\s+unlocked)\b/i,
  /\b(today'?s\s+earnings|daily\s+earnings|weekly\s+earnings|weekly\s+summary|payout|credited\s+to\s+bank|wallet\s+balance|settled)\b/i,
  /\b(trip\s+completed|ride\s+completed|payment\s+received|rating\s+updated|document\s+expir|kyc|account\s+verified)\b/i,
];

export function identifyPlatform(input: {
  packageName?: string;
  platformSlug?: string;
  platformName?: string;
}): PlatformIdentity | null {
  if (input.packageName) {
    const slug = PACKAGE_ALIASES[input.packageName.trim().toLowerCase()];
    if (slug) {
      return KNOWN_PLATFORMS.find((p) => p.slug === slug) ?? null;
    }
  }
  if (input.platformSlug) {
    const normalized = input.platformSlug.trim().toLowerCase();
    const match = KNOWN_PLATFORMS.find((p) => p.slug === normalized);
    if (match) return match;
  }
  if (input.platformName) {
    const lower = input.platformName.trim().toLowerCase();
    const match = KNOWN_PLATFORMS.find(
      (p) => p.name.toLowerCase() === lower || lower.includes(p.slug.replace('_', ' '))
    );
    if (match) return match;
  }
  return null;
}

export function isNonRideNotification(title?: string, body?: string): boolean {
  const combined = `${title ?? ''} ${body ?? ''}`.trim();
  if (!combined) return false;
  return NON_RIDE_NOTIFICATION_PATTERNS.some((re) => re.test(combined));
}

function parseIndianNumber(raw: string): number | null {
  const normalized = raw.replace(/,/g, '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    return null;
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0 || value > 50000) {
    return null;
  }
  return Math.round(value * 100) / 100;
}

export interface FareExtractionResult {
  valid: boolean;
  fareInr: number | null;
  reason?: string;
}

/**
 * Extracts Indian Rupee ride fares from permitted notification text while ignoring
 * distances (500m, 12 km), ETAs (5 min), sector numbers (Sector 45), promo bonuses,
 * and standalone surge add-ons (+₹50) when a total/fare amount is present.
 */
export function extractFareFromNotificationText(title?: string, body?: string): FareExtractionResult {
  const text = `${title ?? ''} ${body ?? ''}`.replace(/\s+/g, ' ').trim();
  if (!text) {
    return { valid: false, fareInr: null, reason: 'EMPTY_NOTIFICATION_TEXT' };
  }

  if (isNonRideNotification(title, body)) {
    return { valid: false, fareInr: null, reason: 'NON_RIDE_PROMO_OR_SUMMARY_NOTIFICATION' };
  }

  // 1. Highest priority: explicitly labeled total/fare/offer amounts (e.g., "Total ₹350", "Est. fare: Rs. 300.50")
  const labeledRegex =
    /\b(?:total|est\.?\s*fare|estimated\s*fare|trip\s*fare|ride\s*fare|fare|payout\s*est\.?|offer)\s*[:\-]?\s*(?:₹|(?<![a-zA-Z])(?:rs\.|rs\b|inr\b))?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:km|m|min|mins|hr|hrs)\b)/gi;
  const labeledMatches: number[] = [];
  for (const m of text.matchAll(labeledRegex)) {
    const val = parseIndianNumber(m[1]);
    if (val !== null) labeledMatches.push(val);
  }
  if (labeledMatches.length > 0) {
    // Prefer the largest labeled total when both a component and total appear
    return { valid: true, fareInr: Math.max(...labeledMatches) };
  }

  // 2. Explicit currency-prefixed amounts (₹, Rs., Rs, INR), requiring non-letter before Rs/INR so "Drivers 500m" never matches
  const currencyRegex =
    /(?<![a-zA-Z])([+-])?\s*(?:₹|(?:rs\.|rs\b|inr\b))\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\s*(?:km|m|min|mins|hr|hrs)\b)/gi;
  const primaryCurrencyMatches: number[] = [];
  const plusDeltaMatches: number[] = [];

  for (const m of text.matchAll(currencyRegex)) {
    const sign = m[1];
    const val = parseIndianNumber(m[2]);
    if (val === null) continue;
    if (sign === '+') {
      plusDeltaMatches.push(val);
    } else if (sign !== '-') {
      primaryCurrencyMatches.push(val);
    }
  }

  if (primaryCurrencyMatches.length > 0) {
    return { valid: true, fareInr: Math.max(...primaryCurrencyMatches) };
  }

  // 3. Explicit "rupees" suffix (e.g., "1,250 rupees")
  const rupeesSuffixRegex =
    /(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:rupees|rs\.?|inr)\b/gi;
  const suffixMatches: number[] = [];
  for (const m of text.matchAll(rupeesSuffixRegex)) {
    const val = parseIndianNumber(m[1]);
    if (val !== null) suffixMatches.push(val);
  }
  if (suffixMatches.length > 0) {
    return { valid: true, fareInr: Math.max(...suffixMatches) };
  }

  // Never treat standalone "+₹50 surge" without a base fare or bare numbers like "500m" / "Sector 45" as a valid ride fare
  if (plusDeltaMatches.length > 0) {
    return { valid: false, fareInr: null, reason: 'SURGE_DELTA_WITHOUT_BASE_FARE' };
  }

  return { valid: false, fareInr: null, reason: 'NO_VALID_FARE_FOUND' };
}

export type FareComparisonMethod = 'gte' | 'gt' | 'eq';
export type RouteMatchStatus = 'not_applicable' | 'matched' | 'mismatch' | 'route_info_unavailable';

export interface FareEvaluationResult {
  valid: boolean;
  isEligible: boolean;
  detectedFareInr: number | null;
  minimumFareInr: number;
  comparisonMethod: FareComparisonMethod;
  reason: string;
}

export function evaluateFareThreshold(
  detectedFareInr: number | null | undefined,
  minimumFareInr: number,
  comparisonMethod: FareComparisonMethod = 'gte'
): FareEvaluationResult {
  if (
    detectedFareInr === null ||
    detectedFareInr === undefined ||
    typeof detectedFareInr !== 'number' ||
    !Number.isFinite(detectedFareInr) ||
    detectedFareInr <= 0 ||
    detectedFareInr > 50000
  ) {
    return {
      valid: false,
      isEligible: false,
      detectedFareInr: null,
      minimumFareInr,
      comparisonMethod,
      reason: 'INVALID_FARE_VALUE',
    };
  }

  if (!Number.isFinite(minimumFareInr) || minimumFareInr < 0) {
    return {
      valid: false,
      isEligible: false,
      detectedFareInr,
      minimumFareInr,
      comparisonMethod,
      reason: 'INVALID_MINIMUM_FARE',
    };
  }

  const normalizedFare = Math.round(detectedFareInr * 100) / 100;
  let isEligible = false;
  if (comparisonMethod === 'gt') {
    isEligible = normalizedFare > minimumFareInr;
  } else if (comparisonMethod === 'eq') {
    isEligible = Math.abs(normalizedFare - minimumFareInr) < 0.005;
  } else {
    isEligible = normalizedFare >= minimumFareInr;
  }

  return {
    valid: true,
    isEligible,
    detectedFareInr: normalizedFare,
    minimumFareInr,
    comparisonMethod,
    reason: isEligible ? 'MEETS_FARE_FILTER' : 'DOES_NOT_MEET_FARE_FILTER',
  };
}

function normalizeLocationTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3);
}

function textMatchesLocation(haystack: string, target: string): boolean {
  const cleanHaystack = haystack.toLowerCase().trim();
  const cleanTarget = target.toLowerCase().trim();
  if (!cleanHaystack || !cleanTarget) return false;
  if (cleanHaystack.includes(cleanTarget)) return true;
  const tokens = normalizeLocationTokens(cleanTarget);
  if (tokens.length === 0) return false;
  return tokens.every((t) => cleanHaystack.includes(t));
}

/**
 * Evaluates configured From/To location filtering honestly.
 * Never falsely claims a route match when source notifications do not provide route details.
 */
export function evaluateRouteMatch(params: {
  locationFilterEnabled: boolean;
  fromLocation?: string | null;
  toLocation?: string | null;
  pickupInfo?: string | null;
  dropInfo?: string | null;
  rawText?: string | null;
}): { status: RouteMatchStatus; passes: boolean } {
  if (!params.locationFilterEnabled) {
    return { status: 'not_applicable', passes: true };
  }

  const wantFrom = (params.fromLocation ?? '').trim();
  const wantTo = (params.toLocation ?? '').trim();
  if (!wantFrom && !wantTo) {
    return { status: 'not_applicable', passes: true };
  }

  const pickup = (params.pickupInfo ?? '').trim();
  const drop = (params.dropInfo ?? '').trim();
  const raw = (params.rawText ?? '').trim();

  if (wantFrom && !pickup && !raw) {
    return { status: 'route_info_unavailable', passes: false };
  }
  if (wantTo && !drop && !raw) {
    return { status: 'route_info_unavailable', passes: false };
  }

  // If both From and To are configured, require drop or arrow/to delimiter in raw text to avoid false matches
  if (wantFrom && wantTo && !drop) {
    const hasDestinationDelimiter = /\bto\b|→|->/i.test(raw);
    if (!hasDestinationDelimiter) {
      return { status: 'route_info_unavailable', passes: false };
    }
  }

  const fromHaystack = pickup || raw;
  const toHaystack = drop || raw;

  const fromOk = !wantFrom || textMatchesLocation(fromHaystack, wantFrom);
  const toOk = !wantTo || textMatchesLocation(toHaystack, wantTo);

  if (fromOk && toOk) {
    return { status: 'matched', passes: true };
  }
  return { status: 'mismatch', passes: false };
}

export function validateNotificationTimestamp(
  isoTimestamp?: string,
  nowMs = Date.now(),
  maxAgeMs = 10 * 60 * 1000,
  maxFutureSkewMs = 2 * 60 * 1000
): { valid: boolean; timestamp: Date; reason?: string } {
  if (!isoTimestamp) {
    return { valid: true, timestamp: new Date(nowMs) };
  }
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return { valid: false, timestamp: new Date(nowMs), reason: 'INVALID_TIMESTAMP' };
  }
  const diff = nowMs - parsed.getTime();
  if (diff > maxAgeMs) {
    return { valid: false, timestamp: parsed, reason: 'STALE_NOTIFICATION_TIMESTAMP' };
  }
  if (diff < -maxFutureSkewMs) {
    return { valid: false, timestamp: parsed, reason: 'FUTURE_NOTIFICATION_TIMESTAMP' };
  }
  return { valid: true, timestamp: parsed };
}

export function computeNotificationDedupeKey(params: {
  platformKey: string;
  detectedFareInr: number;
  pickupInfo?: string | null;
  timestampMs: number;
  windowSeconds?: number;
}): string {
  const windowSec = params.windowSeconds ?? 30;
  const bucket = Math.floor(params.timestampMs / (windowSec * 1000));
  const normalizedPickup = (params.pickupInfo ?? '').trim().toLowerCase().slice(0, 60);
  const raw = `${params.platformKey.toLowerCase()}|${params.detectedFareInr.toFixed(2)}|${normalizedPickup}|${bucket}`;
  return sha256Hex(raw).slice(0, 48);
}
