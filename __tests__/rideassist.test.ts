import AsyncStorage from '@react-native-async-storage/async-storage';
import { SUPPORTED_PLATFORM_CATALOG, UI_PREF_KEYS } from '../src/constants/config';
import { RideAssistNative } from '../src/android/RideAssistNative';
import {
  evaluateRouteMatch,
  extractRouteLocations,
  formatComparisonExample,
  formatComparisonSymbol,
  formatCountdown,
  formatInr,
  isFareEligible,
  normalizeIndianPhoneInput,
  toPaise,
} from '../src/utils/fareFilter';
import { SecureTokenVault } from '../src/storage/secureVault';
import { ApiError, rideAssistApi, setAuthTokens } from '../src/services/api';
import { useAppStore } from '../src/store/useAppStore';
import { DriverVehicle, RidePreferences, UserSubscription } from '../src/types';

const mockUser = {
  id: '11111111-1111-4111-8111-111111111111',
  phoneNumber: '+919876543210',
  email: null,
  role: 'driver' as const,
  isPhoneVerified: true,
  profileCompleted: true,
  profile: {
    fullName: 'Test Driver',
    city: 'Bengaluru',
    vehicleType: 'auto' as const,
    vehicleNumber: 'KA01AB1234',
  },
};

const mockSubscription: UserSubscription = {
  subscriptionId: '22222222-2222-4222-8222-222222222222',
  hasAccess: true,
  status: 'trial',
  planCode: 'free_trial_24h',
  planName: '24-Hour Free Trial',
  isTrial: true,
  startsAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
  remainingSeconds: 86400,
  autoRenew: false,
  entitlement: {
    version: 2,
    algorithm: 'ES256',
    leaseId: 'lease-test-1',
    userId: mockUser.id,
    subscriptionId: '22222222-2222-4222-8222-222222222222',
    planCode: 'free_trial_24h',
    status: 'trial',
    hasAccess: true,
    issuedAtMs: Date.now(),
    serverNowMs: Date.now(),
    expiresAtMs: Date.now() + 24 * 3600 * 1000,
    remainingSeconds: 86400,
    maxOfflineGraceSeconds: 1800,
    signature: 'dummy_es256_sig',
  },
};

describe('RideAssist Mobile Unit & P0 Store Verification', () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await SecureTokenVault.clearTokens();
    useAppStore.getState().resetSessionLocally();
  });

  it('Evaluates all three fare comparison methods (≥, >, =) accurately', () => {
    expect(isFareEligible(100, 300, 'gte')).toBe(false);
    expect(isFareEligible(299.99, 300, 'gte')).toBe(false);
    expect(isFareEligible(300, 300, 'gte')).toBe(true);
    expect(isFareEligible(301, 300, 'gte')).toBe(true);
    expect(isFareEligible(500, 300, 'gte')).toBe(true);

    expect(isFareEligible(300, 300, 'gt')).toBe(false);
    expect(isFareEligible(300.5, 300, 'gt')).toBe(true);

    expect(isFareEligible(299, 300, 'eq')).toBe(false);
    expect(isFareEligible(300, 300, 'eq')).toBe(true);
    expect(isFareEligible(301, 300, 'eq')).toBe(false);

    expect(isFareEligible(null, 300)).toBe(false);
    expect(isFareEligible(Number.NaN, 300)).toBe(false);
    expect(isFareEligible(0, 300, 'gte')).toBe(false);
    expect(isFareEligible(-50, 300, 'gte')).toBe(false);
    expect(isFareEligible(300, 0, 'gte')).toBe(false);
    expect(isFareEligible(300, -100, 'gte')).toBe(false);
    expect(isFareEligible(300, 50001, 'gte')).toBe(false);
    expect(toPaise(299.99)).toBe(29999);
    expect(toPaise(300.0)).toBe(30000);
    expect(isFareEligible(300.01, 300, 'gt')).toBe(true);
    expect(isFareEligible(300.01, 300, 'eq')).toBe(false);
    expect(SUPPORTED_PLATFORM_CATALOG.map((p) => p.slug)).toContain('porter');
    expect(formatComparisonSymbol('gte')).toBe('≥');
    expect(formatComparisonSymbol('gt')).toBe('>');
    expect(formatComparisonSymbol('eq')).toBe('=');
    expect(formatComparisonExample('gte', 300)).toContain('₹300');
  });

  it('Evaluates directional From/To location filtering and rejects reversed or partial routes', () => {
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

    // Arrow-separated forward match
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        rawText: 'New ride ₹450 • Bengaluru Majestic → Electronic City',
      })
    ).toEqual({ status: 'matched', passes: true });

    // P0-4: Reversed route MUST NOT match
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        rawText: 'New ride ₹450 • Electronic City → Bengaluru Majestic',
      })
    ).toEqual({ status: 'mismatch', passes: false });

    // Partial route (pickup only, no destination) must report route_info_unavailable
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'Bengaluru Majestic',
        toLocation: 'Electronic City',
        rawText: 'Pickup: Bengaluru Majestic • ₹380',
      })
    ).toEqual({ status: 'route_info_unavailable', passes: false });

    // 2-char token preservation ("MG Road" vs "Airport Road")
    expect(
      evaluateRouteMatch({
        locationFilterEnabled: true,
        fromLocation: 'MG Road',
        toLocation: 'Electronic City',
        pickupInfo: 'Airport Road',
        dropInfo: 'Electronic City',
      })
    ).toEqual({ status: 'mismatch', passes: false });

    expect(extractRouteLocations('Uber Driver', 'Bengaluru Majestic -> Electronic City')).toEqual({
      pickupLocation: 'Bengaluru Majestic',
      destinationLocation: 'Electronic City',
    });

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
    (AsyncStorage.setItem as jest.Mock).mockClear();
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

  it('P0-1: Denies unauthenticated access and NEVER generates an infinite local free trial on bootstrap', async () => {
    jest.spyOn(rideAssistApi, 'getSubscriptionPlans').mockResolvedValue([]);
    await useAppStore.getState().bootstrap();

    const state = useAppStore.getState();
    expect(state.isAuthenticated).toBe(false);
    expect(state.user).toBeNull();
    expect(state.subscription).toBeNull();

    const unauthAct = await state.confirmAndActivateAssistant({
      minimumFareInr: 300,
      fareComparisonMethod: 'gte',
      notificationDelaySeconds: 2,
      locationFilterEnabled: false,
      fromLocation: '',
      toLocation: '',
    });
    expect(unauthAct.ok).toBe(false);
    expect(unauthAct.code).toBe('AUTH_REQUIRED');

    await expect(
      state.addVehicle({
        registrationNumber: 'KA01AB1234',
        vehicleType: 'auto',
        vehicleModel: 'Bajaj RE',
      })
    ).rejects.toThrow(/Authentication required/i);
  });

  it('P0-1 & P0-3: Authenticates driver, safely syncs only owned vehicles, manages fare/vehicles, preserves overlay on keepOverlayOpen, and clears session on logout/delete', async () => {
    const serverVehicles: DriverVehicle[] = [];
    let currentPrefs: RidePreferences = {
      minimumFareInr: 300,
      fareComparisonMethod: 'gte',
      notificationDelaySeconds: 1,
      locationFilterEnabled: false,
      fromLocation: null,
      toLocation: null,
      filterConfigured: false,
      assistantActive: false,
      floatingOverlayEnabled: false,
      soundAlertsEnabled: true,
      vibrationAlertsEnabled: true,
      quietHoursEnabled: false,
      quietHoursStart: '23:00',
      quietHoursEnd: '06:00',
      themeMode: 'system',
    };

    jest.spyOn(rideAssistApi, 'getMe').mockResolvedValue({ ...mockUser, subscription: mockSubscription });
    jest.spyOn(rideAssistApi, 'getCurrentSubscription').mockResolvedValue(mockSubscription);
    jest.spyOn(rideAssistApi, 'getPreferences').mockImplementation(async () => ({ ...currentPrefs }));
    jest.spyOn(rideAssistApi, 'updatePreferences').mockImplementation(async (patch) => {
      currentPrefs = { ...currentPrefs, ...patch };
      return { ...currentPrefs };
    });
    jest.spyOn(rideAssistApi, 'getPlatforms').mockResolvedValue([]);
    jest.spyOn(rideAssistApi, 'listVehicles').mockImplementation(async () => [...serverVehicles]);
    jest.spyOn(rideAssistApi, 'createVehicle').mockImplementation(async (payload) => {
      const created: DriverVehicle = {
        id: `veh-${serverVehicles.length + 1}`,
        registrationNumber: payload.registrationNumber.toUpperCase(),
        vehicleType: payload.vehicleType,
        vehicleModel: payload.vehicleModel,
        status: payload.status ?? 'active',
        isPrimary: serverVehicles.length === 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      serverVehicles.push(created);
      return created;
    });
    jest.spyOn(rideAssistApi, 'updateVehicle').mockImplementation(async (id, patch) => {
      const idx = serverVehicles.findIndex((v) => v.id === id);
      serverVehicles[idx] = { ...serverVehicles[idx], ...patch };
      return serverVehicles[idx];
    });
    jest.spyOn(rideAssistApi, 'deleteVehicle').mockImplementation(async (id) => {
      const idx = serverVehicles.findIndex((v) => v.id === id);
      if (idx >= 0) serverVehicles.splice(idx, 1);
      return { deleted: true, id };
    });
    jest.spyOn(rideAssistApi, 'getSubscriptionHistory').mockResolvedValue([]);
    jest.spyOn(rideAssistApi, 'getRideActivity').mockResolvedValue({
      items: [],
      pagination: {
        page: 1,
        limit: 50,
        total: 0,
        hasMore: false,
      },
    });
    const emptyBucket = {
      totalOpportunities: 0,
      eligibleCount: 0,
      filteredOutCount: 0,
      openedInAppCount: 0,
      completedConfirmedCount: 0,
      verifiedEarningsInr: null,
      earningsDataAvailable: false,
      avgEligibleFareInr: 0,
    };
    jest.spyOn(rideAssistApi, 'getAnalytics').mockResolvedValue({
      timezone: 'Asia/Kolkata',
      todayDateIst: '2026-01-01',
      daily: emptyBucket,
      weekly: emptyBucket,
      monthly: emptyBucket,
      earningsDisclaimer: 'Estimated',
      platformBreakdown: [],
    });
    const logoutSpy = jest.spyOn(rideAssistApi, 'logout').mockResolvedValue({ loggedOut: true });
    const deleteSpy = jest.spyOn(rideAssistApi, 'deleteAccount').mockResolvedValue({ deleted: true });

    // 1. Verify anonymous/other-user cached vehicles are REJECTED (never adopted into authenticated account)
    (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) => {
      if (key === UI_PREF_KEYS.LOCAL_VEHICLES) {
        return JSON.stringify({
          ownerUserId: 'other-user-id',
          vehicles: [
            {
              registrationNumber: 'MH01ZZ9999',
              vehicleType: 'car',
              vehicleModel: 'Other Driver Car',
              status: 'active',
              isPrimary: true,
            },
          ],
        });
      }
      return null;
    });

    await useAppStore.getState().setSessionAfterAuth({
      accessToken: 'jwt_access_valid',
      refreshToken: 'jwt_refresh_valid',
      user: mockUser,
      subscription: mockSubscription,
    });
    expect(useAppStore.getState().vehicles).toHaveLength(0);

    // 2. Verify local vehicles explicitly scoped to mockUser.id ARE safely migrated without duplicates
    (AsyncStorage.getItem as jest.Mock).mockImplementation(async (key: string) => {
      if (key === UI_PREF_KEYS.LOCAL_VEHICLES) {
        return JSON.stringify({
          ownerUserId: mockUser.id,
          vehicles: [
            {
              registrationNumber: 'KA05CD5678',
              vehicleType: 'auto',
              vehicleModel: 'Owned Auto',
              status: 'active',
              isPrimary: true,
            },
          ],
        });
      }
      return null;
    });

    await useAppStore.getState().setSessionAfterAuth({
      accessToken: 'jwt_access_valid',
      refreshToken: 'jwt_refresh_valid',
      user: mockUser,
      subscription: mockSubscription,
    });

    // Only the vehicle owned by mockUser was migrated; other-user vehicle was NOT adopted!
    expect(useAppStore.getState().isAuthenticated).toBe(true);
    expect(useAppStore.getState().vehicles.map((v) => v.registrationNumber)).toEqual(['KA05CD5678']);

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

    // Turning assistant OFF from inside the floating overlay keeps overlay enabled
    useAppStore.setState((s) => ({
      preferences: { ...s.preferences, floatingOverlayEnabled: true },
    }));
    const keepRes = await useAppStore.getState().toggleAssistant(false, { keepOverlayOpen: true });
    expect(keepRes.ok).toBe(true);
    expect(useAppStore.getState().preferences.assistantActive).toBe(false);
    expect(useAppStore.getState().preferences.floatingOverlayEnabled).toBe(true);

    // Add, edit, and delete vehicles
    const added = await store.addVehicle({
      registrationNumber: 'ka01ab1234',
      vehicleType: 'auto',
      vehicleModel: 'Bajaj RE',
      status: 'active',
    });
    expect(added.registrationNumber).toBe('KA01AB1234');
    expect(useAppStore.getState().vehicles).toHaveLength(2);

    await store.updateVehicle(added.id, { vehicleModel: 'Bajaj Maxima', status: 'maintenance' });
    const updatedVeh = useAppStore.getState().vehicles.find((v) => v.id === added.id);
    expect(updatedVeh?.vehicleModel).toBe('Bajaj Maxima');
    expect(updatedVeh?.status).toBe('maintenance');

    await store.deleteVehicle(added.id);
    expect(useAppStore.getState().vehicles).toHaveLength(1);

    // Logout clears session, subscription, and vehicles
    await useAppStore.getState().logout();
    expect(logoutSpy).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(useAppStore.getState().user).toBeNull();
    expect(useAppStore.getState().subscription).toBeNull();
    expect(useAppStore.getState().vehicles).toHaveLength(0);

    // Re-authenticate & test deleteAccount
    await useAppStore.getState().setSessionAfterAuth({
      accessToken: 'jwt_access_2',
      refreshToken: 'jwt_refresh_2',
      user: mockUser,
      subscription: mockSubscription,
    });
    await useAppStore.getState().deleteAccount();
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(useAppStore.getState().user).toBeNull();
  });

  it('Phase 2: Recovers pending Razorpay payment across process death, preserves on network error, and clears on permanent 4xx', async () => {
    await setAuthTokens('jwt_access_phase2', 'jwt_refresh_phase2');
    jest.spyOn(RideAssistNative, 'isAvailable').mockReturnValue(true);
    const pendingPayload = {
      razorpayOrderId: 'order_p2_recover_1',
      razorpayPaymentId: 'pay_p2_recover_1',
      razorpaySignature: 'sig_p2_recover_1',
    };
    jest.spyOn(RideAssistNative, 'consumePendingPaymentResult').mockResolvedValue(pendingPayload);
    const clearSpy = jest.spyOn(RideAssistNative, 'clearPendingPaymentResult').mockResolvedValue(true);

    // 1. Transient network error preserves pending payment for later retry
    const verifySpy = jest
      .spyOn(rideAssistApi, 'verifyPayment')
      .mockRejectedValueOnce(new ApiError('Offline', 0, 'NETWORK_ERROR'));
    const netRes = await useAppStore.getState().recoverPendingPaymentIfAny();
    expect(netRes).toEqual({ recovered: false, orderId: 'order_p2_recover_1' });
    expect(clearSpy).not.toHaveBeenCalled();

    // 2. Permanent 400 rejection clears invalid pending payload
    verifySpy.mockRejectedValueOnce(new ApiError('Invalid signature', 400, 'INVALID_SIGNATURE'));
    const permRes = await useAppStore.getState().recoverPendingPaymentIfAny();
    expect(permRes).toEqual({ recovered: false, orderId: 'order_p2_recover_1' });
    expect(clearSpy).toHaveBeenCalledTimes(1);

    // 3. Verified server capture recovers and clears pending payload
    clearSpy.mockClear();
    verifySpy.mockResolvedValueOnce({
      verified: true,
      alreadyProcessed: false,
      transactionId: 'tx_1',
      subscriptionId: 'sub_1',
      razorpayOrderId: pendingPayload.razorpayOrderId,
      razorpayPaymentId: pendingPayload.razorpayPaymentId,
      amountInr: 199,
      subscription: mockSubscription,
    });
    const okRes = await useAppStore.getState().recoverPendingPaymentIfAny();
    expect(okRes).toEqual({ recovered: true, orderId: 'order_p2_recover_1' });
    expect(clearSpy).toHaveBeenCalledTimes(1);
    await setAuthTokens(null, null);
  });

  it('Phase 2: Never reports Assistant Active when Android listener is granted but disconnected', async () => {
    jest.spyOn(RideAssistNative, 'isAvailable').mockReturnValue(true);
    jest.spyOn(RideAssistNative, 'getPermissionStatus').mockResolvedValue({
      overlayPermissionGranted: true,
      notificationListenerGranted: true,
      notificationListenerConnected: false,
      postNotificationsGranted: true,
      floatingServiceRunning: false,
      assistantServiceActive: false,
      operationalState: 'listener_reconnecting',
      entitlementValid: true,
    });

    const perms = await useAppStore.getState().refreshPermissions();
    expect(perms.operationalState).toBe('listener_reconnecting');
    expect(useAppStore.getState().preferences.assistantActive).toBe(false);
  });
});
