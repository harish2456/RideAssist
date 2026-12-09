import { FareComparisonMethod, RouteMatchStatus } from '../types';

export function isFareEligible(
  detectedFareInr: number | null | undefined,
  minimumFareInr: number,
  comparisonMethod: FareComparisonMethod = 'gte'
): boolean {
  if (
    detectedFareInr === null ||
    detectedFareInr === undefined ||
    !Number.isFinite(detectedFareInr) ||
    !Number.isFinite(minimumFareInr) ||
    detectedFareInr <= 0 ||
    minimumFareInr < 0
  ) {
    return false;
  }
  const normalized = Math.round(detectedFareInr * 100) / 100;
  if (comparisonMethod === 'gt') {
    return normalized > minimumFareInr;
  }
  if (comparisonMethod === 'eq') {
    return Math.abs(normalized - minimumFareInr) < 0.005;
  }
  return normalized >= minimumFareInr;
}

export function formatComparisonSymbol(method: FareComparisonMethod): string {
  if (method === 'gt') return '>';
  if (method === 'eq') return '=';
  return '≥';
}

export function formatComparisonExample(method: FareComparisonMethod, minFare: number): string {
  const formatted = formatInr(minFare);
  if (method === 'gt') {
    return `Only fares strictly above ${formatted} (e.g., ${formatInr(minFare + 1)} or more) qualify.`;
  }
  if (method === 'eq') {
    return `Only fares equal to exactly ${formatted} qualify.`;
  }
  return `Only fares of ${formatted} or above qualify.`;
}

function normalizeLocationTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3);
}

function textMatchesLocation(haystack: string, target: string): boolean {
  const h = haystack.toLowerCase().trim();
  const t = target.toLowerCase().trim();
  if (!h || !t) return false;
  if (h.includes(t)) return true;
  const tokens = normalizeLocationTokens(t);
  return tokens.length > 0 && tokens.every((tok) => h.includes(tok));
}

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
  if (wantFrom && wantTo && !drop && !/\bto\b|→|->/i.test(raw)) {
    return { status: 'route_info_unavailable', passes: false };
  }

  const fromOk = !wantFrom || textMatchesLocation(pickup || raw, wantFrom);
  const toOk = !wantTo || textMatchesLocation(drop || raw, wantTo);
  return fromOk && toOk
    ? { status: 'matched', passes: true }
    : { status: 'mismatch', passes: false };
}

export function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return 'N/A';
  }
  const rounded = Math.round(amount * 100) / 100;
  return `₹${rounded.toLocaleString('en-IN')}`;
}

export function formatCountdown(remainingSeconds: number): string {
  if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) {
    return 'Expired';
  }
  const days = Math.floor(remainingSeconds / 86400);
  const hours = Math.floor((remainingSeconds % 86400) / 3600);
  const minutes = Math.floor((remainingSeconds % 3600) / 60);
  const seconds = Math.floor(remainingSeconds % 60);

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m`;
  }
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function normalizeIndianPhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return digits;
}
