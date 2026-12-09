import {
  evaluateRouteMatch,
  formatComparisonExample,
  formatComparisonSymbol,
  formatCountdown,
  formatInr,
  isFareEligible,
  normalizeIndianPhoneInput,
} from '../src/utils/fareFilter';
import { SecureTokenVault } from '../src/storage/secureVault';
import { useAppStore } from '../src/store/useAppStore';

describe('RideAssist Mobile Unit & Store Verification', () => {
  it('Evaluates all three fare comparison methods (≥, >, =) accurately', () => {
    // Greater than or equal to (gte)
    expect(isFareEligible(100, 300, 'gte')).toBe(false);
    expect(isFareEligible(299.99, 300, 'gte')).toBe(false);
    expect(isFareEligible(300, 300, 'gte')).toBe(true);
    expect(isFareEligible(301, 300, 'gte')).toBe(true);
    expect(isFareEligible(500, 300, 'gte')).toBe(true);

    // Greater than (gt)
    expect(isFareEligible(300, 300, 'gt')).toBe(false);
    expect(isFareEligible(300.5, 300, 'gt')).toBe(true);

    // Equal to (eq)
    expect(isFareEligible(299, 300, 'eq')).toBe(false);
    expect(isFareEligible(300, 300, 'eq')).toBe(true);
    expect(isFareEligible(301, 300, 'eq')).toBe(false);

    expect(isFareEligible(null, 300)).toBe(false);
    expect(isFareEligible(Number.NaN, 300)).toBe(false);
    expect(formatComparisonSymbol('gte')).toBe('≥');
    expect(formatComparisonSymbol('gt')).toBe('>');
    expect(formatComparisonSymbol('eq')).toBe('=');
    expect(formatComparisonExample('gte', 300)).toContain('₹300');
  });

  it('Evaluates From/To location filtering honestly without false matches', () => {
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: false,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
      })
    ).toEqual({ status: 'not_applicable', passes: true });

    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        pickupInfo: 'Bengaluru Majestic',
        dropInfo: 'Electronic City Phase 1',
      })
    ).toEqual({ status: 'matched', passes: true });

    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        pickupInfo: 'Indiranagar',
        dropInfo: 'Whitefield',
      })
    ).toEqual({ status: 'mismatch', passes: false });

    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        rawText: 'Est. fare ₹450 • 7 km',
      })
    ).toEqual({ status: 'route_info_unavailable', passes: false });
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
    AsyncStorage.setItem.mockClear();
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

  it('Validates Fare/Location config, activates assistant, and manages multiple vehicles in Zustand store', async () => {
    const store = useAppStore.getState();

    // Rejects location-enabled activation when both From and To are empty
    const invalidLoc = await store.confirmAndActivateAssistant({
      minimumFareInr: 300,
      fareComparisonMethod: 'gte',
      notificationDelaySeconds: 2,
      locationFilterEnabled: true,
      fromLocation: '',
      toLocation: '',
    });
    expect(invalidLoc.ok).toBe(false);
    expect(invalidLoc.code).toBe('LOCATION_REQUIRED');

    // Valid confirmation saves settings and activates assistant
    const okAct = await store.confirmAndActivateAssistant({
      minimumFareInr: 350,
      fareComparisonMethod: 'gt',
      notificationDelaySeconds: 4,
      locationFilterEnabled: true,
      fromLocation: 'Bengaluru Majestic',
      toLocation: 'Electronic City',
    });
    expect(okAct.ok).toBe(true);
    expect(useAppStore.getState().preferences.minimumFareInr).toBe(350);
    expect(useAppStore.getState().preferences.fareComparisonMethod).toBe('gt');
    expect(useAppStore.getState().preferences.notificationDelaySeconds).toBe(4);
    expect(useAppStore.getState().preferences.fromLocation).toBe('Bengaluru Majestic');
    expect(useAppStore.getState().preferences.toLocation).toBe('Electronic City');
    expect(useAppStore.getState().preferences.assistantActive).toBe(true);

    // Add, edit, and delete vehicles
    const added = await store.addVehicle({
      registrationNumber: 'ka01ab1234',
      vehicleType: 'auto',
      vehicleModel: 'Bajaj RE',
      status: 'active',
    });
    expect(added.registrationNumber).toBe('KA01AB1234');
    expect(useAppStore.getState().vehicles).toHaveLength(1);

    await store.updateVehicle(added.id, { vehicleModel: 'Bajaj Maxima', status: 'maintenance' });
    expect(useAppStore.getState().vehicles[0].vehicleModel).toBe('Bajaj Maxima');
    expect(useAppStore.getState().vehicles[0].status).toBe('maintenance');

    await store.deleteVehicle(added.id);
    expect(useAppStore.getState().vehicles).toHaveLength(0);
  });
});
