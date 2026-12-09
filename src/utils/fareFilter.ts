export function isFareEligible(detectedFareInr: number | null | undefined, minimumFareInr: number): boolean {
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
  return Math.round(detectedFareInr * 100) / 100 >= minimumFareInr;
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
