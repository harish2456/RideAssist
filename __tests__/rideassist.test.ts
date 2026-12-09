import {
  formatCountdown,
  formatInr,
  isFareEligible,
  normalizeIndianPhoneInput,
} from '../src/utils/fareFilter';
import { SecureTokenVault } from '../src/storage/secureVault';

describe('RideAssist Mobile Phase 3 Unit Tests', () => {
  it('Evaluates exact ₹300 minimum fare threshold boundaries', () => {
    expect(isFareEligible(100, 300)).toBe(false);
    expect(isFareEligible(150, 300)).toBe(false);
    expect(isFareEligible(200, 300)).toBe(false);
    expect(isFareEligible(250, 300)).toBe(false);
    expect(isFareEligible(299, 300)).toBe(false);
    expect(isFareEligible(299.99, 300)).toBe(false);
    expect(isFareEligible(300, 300)).toBe(true);
    expect(isFareEligible(301, 300)).toBe(true);
    expect(isFareEligible(350, 300)).toBe(true);
    expect(isFareEligible(500, 300)).toBe(true);
    expect(isFareEligible(null, 300)).toBe(false);
    expect(isFareEligible(Number.NaN, 300)).toBe(false);
  });

  it('Formats INR currency, countdowns, and Indian phone numbers cleanly', () => {
    expect(formatInr(1999)).toBe('₹1,999');
    expect(formatInr(null)).toBe('N/A');
    expect(formatCountdown(0)).toBe('Expired');
    expect(formatCountdown(3661)).toBe('01h 01m 01s');
    expect(normalizeIndianPhoneInput('9876543210')).toBe('+919876543210');
  });

  it('Stores, loads, and wipes tokens via SecureTokenVault without touching plaintext AsyncStorage', async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    await SecureTokenVault.saveTokens('access_tok_123', 'refresh_tok_456');
    const loaded = await SecureTokenVault.loadTokens();
    expect(loaded.accessToken).toBe('access_tok_123');
    expect(loaded.refreshToken).toBe('refresh_tok_456');
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();

    await SecureTokenVault.clearTokens();
    const afterClear = await SecureTokenVault.loadTokens();
    expect(afterClear.accessToken).toBeNull();
    expect(afterClear.refreshToken).toBeNull();
  });
});
