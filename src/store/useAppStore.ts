import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { RideAssistNative } from '../android/RideAssistNative';
import { UI_PREF_KEYS } from '../constants/config';
import {
  hasAuthToken,
  initializeApiClient,
  rideAssistApi,
  setAuthTokens,
  setSessionExpiredListener,
} from '../services/api';
import {
  AndroidPermissionStatus,
  AuthUser,
  DriverAnalytics,
  DriverVehicle,
  FareComparisonMethod,
  PaymentHistoryItem,
  RideActivityItem,
  RideOpportunityEvent,
  RidePreferences,
  SubscriptionHistoryItem,
  SubscriptionPlan,
  SupportTicket,
  SupportedPlatform,
  UserSubscription,
  VehicleStatus,
  VehicleType,
} from '../types';
import { evaluateRouteMatch, isFareEligible } from '../utils/fareFilter';

export interface FareLocationFilterInput {
  minimumFareInr: number;
  fareComparisonMethod: FareComparisonMethod;
  notificationDelaySeconds: number;
  locationFilterEnabled: boolean;
  fromLocation: string | null;
  toLocation: string | null;
}

const DEFAULT_PREFERENCES: RidePreferences = {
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
  quietHoursStart: null,
  quietHoursEnd: null,
  themeMode: 'system',
};

const DEFAULT_PERMISSIONS: AndroidPermissionStatus = {
  overlayPermissionGranted: false,
  notificationListenerGranted: false,
  postNotificationsGranted: false,
  locationPermissionGranted: false,
  floatingServiceRunning: false,
  assistantServiceActive: false,
  entitlementValid: false,
};

const DEFAULT_DIRECT_USER: AuthUser = {
  id: 'local-driver',
  phoneNumber: '',
  email: null,
  role: 'driver',
  isPhoneVerified: true,
  profileCompleted: true,
  profile: {
    fullName: 'RideAssist Driver',
    city: 'India',
    vehicleType: 'auto',
    vehicleNumber: null,
  },
};

const DEFAULT_PLATFORMS: SupportedPlatform[] = [
  {
    platformId: 'uber',
    slug: 'uber',
    name: 'Uber Driver',
    androidPackageName: 'com.ubercab.driver',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. No unauthorized API integration or automatic ride acceptance.',
    brandColor: '#111827',
    isEnabled: true,
    notificationPermissionGranted: false,
    connectionStatus: 'not_connected',
    lastEventAt: null,
  },
  {
    platformId: 'rapido',
    slug: 'rapido',
    name: 'Rapido Captain',
    androidPackageName: 'com.rapido.rider',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. Driver manually confirms rides in Rapido.',
    brandColor: '#F59E0B',
    isEnabled: true,
    notificationPermissionGranted: false,
    connectionStatus: 'not_connected',
    lastEventAt: null,
  },
  {
    platformId: 'namma_yatri',
    slug: 'namma_yatri',
    name: 'Namma Yatri Driver',
    androidPackageName: 'in.juspay.nammayatripartner',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. Driver manually confirms rides in Namma Yatri.',
    brandColor: '#10B981',
    isEnabled: true,
    notificationPermissionGranted: false,
    connectionStatus: 'not_connected',
    lastEventAt: null,
  },
  {
    platformId: 'ola',
    slug: 'ola',
    name: 'Ola Driver',
    androidPackageName: 'com.olacabs.oladriver',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. Driver manually confirms rides in Ola.',
    brandColor: '#84CC16',
    isEnabled: false,
    notificationPermissionGranted: false,
    connectionStatus: 'disabled',
    lastEventAt: null,
  },
  {
    platformId: 'indrive',
    slug: 'indrive',
    name: 'inDrive Driver',
    androidPackageName: 'sinet.startup.inDriver',
    integrationMode: 'notification_listener',
    notificationFormatVerified: false,
    integrationDisclosure:
      'Independent notification-listener companion. Driver manually confirms rides in inDrive.',
    brandColor: '#22C55E',
    isEnabled: false,
    notificationPermissionGranted: false,
    connectionStatus: 'disabled',
    lastEventAt: null,
  },
];

function buildDirectCompanionSubscription(): UserSubscription {
  const now = Date.now();
  const expiresMs = now + 24 * 3600 * 1000;
  return {
    subscriptionId: 'direct-trial',
    planCode: 'free_trial_24h',
    planName: '24-Hour Free Trial',
    billingCycle: 'trial',
    status: 'trial',
    hasAccess: true,
    isTrial: true,
    startsAt: new Date(now).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    remainingSeconds: 24 * 3600,
    entitlement: {
      version: 1,
      userId: 'local-driver',
      subscriptionId: 'direct-trial',
      planCode: 'free_trial_24h',
      status: 'trial',
      hasAccess: true,
      issuedAtMs: now,
      serverNowMs: now,
      expiresAtMs: expiresMs,
      remainingSeconds: 24 * 3600,
      maxOfflineGraceSeconds: 7200,
      signature: 'direct_companion_session',
    },
  };
}

async function persistFilterPreferencesLocally(prefs: RidePreferences): Promise<void> {
  const snapshot: FareLocationFilterInput & { filterConfigured: boolean } = {
    minimumFareInr: prefs.minimumFareInr,
    fareComparisonMethod: prefs.fareComparisonMethod,
    notificationDelaySeconds: prefs.notificationDelaySeconds,
    locationFilterEnabled: prefs.locationFilterEnabled,
    fromLocation: prefs.fromLocation,
    toLocation: prefs.toLocation,
    filterConfigured: prefs.filterConfigured,
  };
  await AsyncStorage.setItem(UI_PREF_KEYS.FILTER_CONFIG, JSON.stringify(snapshot)).catch(() => undefined);
}

async function loadPersistedFilterPreferences(): Promise<Partial<RidePreferences>> {
  try {
    const raw = await AsyncStorage.getItem(UI_PREF_KEYS.FILTER_CONFIG);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<RidePreferences>;
    return {
      minimumFareInr:
        typeof parsed.minimumFareInr === 'number' && parsed.minimumFareInr >= 1
          ? parsed.minimumFareInr
          : DEFAULT_PREFERENCES.minimumFareInr,
      fareComparisonMethod:
        parsed.fareComparisonMethod === 'gt' || parsed.fareComparisonMethod === 'eq'
          ? parsed.fareComparisonMethod
          : 'gte',
      notificationDelaySeconds:
        typeof parsed.notificationDelaySeconds === 'number'
          ? Math.min(5, Math.max(1, Math.round(parsed.notificationDelaySeconds)))
          : 1,
      locationFilterEnabled: Boolean(parsed.locationFilterEnabled),
      fromLocation: typeof parsed.fromLocation === 'string' ? parsed.fromLocation : null,
      toLocation: typeof parsed.toLocation === 'string' ? parsed.toLocation : null,
      filterConfigured: Boolean(parsed.filterConfigured),
    };
  } catch {
    return {};
  }
}

async function loadPersistedLocalVehicles(): Promise<DriverVehicle[]> {
  try {
    const raw = await AsyncStorage.getItem(UI_PREF_KEYS.LOCAL_VEHICLES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DriverVehicle[]) : [];
  } catch {
    return [];
  }
}

async function pushNativeSync(
  prefs: RidePreferences,
  platforms: SupportedPlatform[],
  subscription: UserSubscription | null
) {
  if (!RideAssistNative.isAvailable()) return;
  const enabledPackages = platforms.filter((p) => p.isEnabled).map((p) => p.androidPackageName);
  await Promise.all([
    RideAssistNative.syncEntitlementLease(subscription?.entitlement ?? null).catch(() => undefined),
    RideAssistNative.syncAssistantConfig({
      minimumFareInr: prefs.minimumFareInr,
      fareComparisonMethod: prefs.fareComparisonMethod,
      notificationDelaySeconds: prefs.notificationDelaySeconds,
      locationFilterEnabled: prefs.locationFilterEnabled,
      fromLocation: prefs.fromLocation,
      toLocation: prefs.toLocation,
      filterConfigured: prefs.filterConfigured,
      assistantActive: prefs.assistantActive,
      floatingOverlayEnabled: prefs.floatingOverlayEnabled,
      enabledPackages,
      soundAlertsEnabled: prefs.soundAlertsEnabled,
      vibrationAlertsEnabled: prefs.vibrationAlertsEnabled,
    }).catch(() => undefined),
  ]);
}

interface AppStoreState {
  bootstrapping: boolean;
  onboardingCompleted: boolean;
  user: AuthUser | null;
  subscription: UserSubscription | null;
  subscriptionPlans: SubscriptionPlan[];
  subscriptionHistory: SubscriptionHistoryItem[];
  vehicles: DriverVehicle[];
  preferences: RidePreferences;
  platforms: SupportedPlatform[];
  recentActivity: RideActivityItem[];
  analytics: DriverAnalytics | null;
  paymentHistory: PaymentHistoryItem[];
  supportTickets: SupportTicket[];
  latestEligibleOpportunity: RideOpportunityEvent | null;
  androidPermissions: AndroidPermissionStatus;
  loadingData: boolean;
  dataError: string | null;

  bootstrap: () => Promise<void>;
  completeOnboarding: () => Promise<void>;
  setSessionAfterAuth: (payload: {
    accessToken: string;
    refreshToken: string;
    user: AuthUser;
    subscription: UserSubscription;
  }) => Promise<void>;
  refreshAll: () => Promise<void>;
  refreshSubscription: () => Promise<UserSubscription | null>;
  refreshPermissions: () => Promise<AndroidPermissionStatus>;
  loadPlans: () => Promise<void>;
  loadPaymentHistory: () => Promise<void>;
  loadSubscriptionHistory: () => Promise<void>;
  loadVehicles: () => Promise<void>;
  addVehicle: (payload: {
    registrationNumber: string;
    vehicleType: VehicleType;
    vehicleModel: string;
    status?: VehicleStatus;
    isPrimary?: boolean;
  }) => Promise<DriverVehicle>;
  updateVehicle: (
    vehicleId: string,
    payload: {
      registrationNumber?: string;
      vehicleType?: VehicleType;
      vehicleModel?: string;
      status?: VehicleStatus;
      isPrimary?: boolean;
    }
  ) => Promise<DriverVehicle>;
  deleteVehicle: (vehicleId: string) => Promise<void>;
  loadSupportTickets: () => Promise<void>;
  updateMinimumFare: (amountInr: number) => Promise<void>;
  saveFareFilterConfig: (config: FareLocationFilterInput) => Promise<RidePreferences>;
  confirmAndActivateAssistant: (
    config: FareLocationFilterInput
  ) => Promise<{ ok: boolean; error?: string; code?: string; overlayStarted?: boolean }>;
  toggleAssistant: (nextActive: boolean) => Promise<{ ok: boolean; error?: string; code?: string }>;
  toggleFloatingOverlay: (enable: boolean) => Promise<{ ok: boolean; error?: string; code?: string }>;
  syncOverlayStateFromNative: (running: boolean, active?: boolean) => void;
  updatePreferences: (updates: Partial<RidePreferences>) => Promise<void>;
  togglePlatform: (platformId: string, isEnabled: boolean) => Promise<void>;
  ingestRideNotification: (
    payload: Parameters<typeof rideAssistApi.ingestRideNotification>[0]
  ) => Promise<RideOpportunityEvent>;
  markActivityStatus: (
    activityId: string,
    status: 'opened_in_app' | 'driver_marked_completed' | 'driver_dismissed'
  ) => Promise<void>;
  setLatestOpportunity: (event: RideOpportunityEvent | null) => void;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  resetSessionLocally: () => void;
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  bootstrapping: true,
  onboardingCompleted: true,
  user: DEFAULT_DIRECT_USER,
  subscription: buildDirectCompanionSubscription(),
  subscriptionPlans: [],
  subscriptionHistory: [],
  vehicles: [],
  preferences: DEFAULT_PREFERENCES,
  platforms: DEFAULT_PLATFORMS,
  recentActivity: [],
  analytics: null,
  paymentHistory: [],
  supportTickets: [],
  latestEligibleOpportunity: null,
  androidPermissions: DEFAULT_PERMISSIONS,
  loadingData: false,
  dataError: null,

  bootstrap: async () => {
    setSessionExpiredListener(() => {
      get().resetSessionLocally();
    });
    try {
      const [{ hasSession }, perms, persistedFilter, localVehicles] = await Promise.all([
        initializeApiClient(),
        RideAssistNative.getPermissionStatus(),
        loadPersistedFilterPreferences(),
        loadPersistedLocalVehicles(),
      ]);

      const mergedPrefs: RidePreferences = {
        ...DEFAULT_PREFERENCES,
        ...persistedFilter,
        // Synchronize actual native service state on startup rather than stale UI state
        assistantActive: RideAssistNative.isAvailable()
          ? Boolean(perms.assistantServiceActive)
          : false,
        floatingOverlayEnabled: Boolean(perms.floatingServiceRunning),
      };

      const syncedPlatforms = get().platforms.map((p) => ({
        ...p,
        notificationPermissionGranted: perms.notificationListenerGranted,
        connectionStatus: !p.isEnabled
          ? ('disabled' as const)
          : perms.notificationListenerGranted
            ? ('notification_ready' as const)
            : ('not_connected' as const),
      }));

      set({
        onboardingCompleted: true,
        androidPermissions: perms,
        preferences: mergedPrefs,
        platforms: syncedPlatforms,
        vehicles: hasSession ? [] : localVehicles,
      });

      await get().loadPlans().catch(() => undefined);

      if (hasSession) {
        await get().refreshAll();
      } else {
        const directSub = get().subscription ?? buildDirectCompanionSubscription();
        set({
          user: get().user ?? DEFAULT_DIRECT_USER,
          subscription: directSub,
        });
        await pushNativeSync(mergedPrefs, syncedPlatforms, directSub);
      }
    } catch {
      const directSub = buildDirectCompanionSubscription();
      set({
        user: DEFAULT_DIRECT_USER,
        subscription: directSub,
        platforms: DEFAULT_PLATFORMS,
      });
    } finally {
      set({ bootstrapping: false });
    }
  },

  completeOnboarding: async () => {
    set({ onboardingCompleted: true });
    await AsyncStorage.setItem(UI_PREF_KEYS.ONBOARDING_DONE, 'true').catch(() => undefined);
  },

  setSessionAfterAuth: async ({ accessToken, refreshToken, user, subscription }) => {
    await setAuthTokens(accessToken, refreshToken);
    set({ user, subscription, dataError: null });
    await get().refreshAll();
  },

  refreshSubscription: async () => {
    if (!hasAuthToken()) {
      const directSub = get().subscription ?? buildDirectCompanionSubscription();
      set({ subscription: directSub });
      await RideAssistNative.syncEntitlementLease(directSub.entitlement ?? null).catch(() => undefined);
      return directSub;
    }
    try {
      const sub = await rideAssistApi.getCurrentSubscription();
      set({ subscription: sub });
      await RideAssistNative.syncEntitlementLease(sub.entitlement ?? null).catch(() => undefined);
      return sub;
    } catch {
      return get().subscription;
    }
  },

  refreshPermissions: async () => {
    const perms = await RideAssistNative.getPermissionStatus();
    const updatedPlatforms = get().platforms.map((p) => ({
      ...p,
      notificationPermissionGranted: perms.notificationListenerGranted,
      connectionStatus: !p.isEnabled
        ? ('disabled' as const)
        : perms.notificationListenerGranted
          ? ('notification_ready' as const)
          : ('not_connected' as const),
    }));
    const currentPrefs = get().preferences;
    const syncedPrefs: RidePreferences = RideAssistNative.isAvailable()
      ? {
          ...currentPrefs,
          assistantActive: Boolean(perms.assistantServiceActive),
          floatingOverlayEnabled: Boolean(perms.floatingServiceRunning),
        }
      : currentPrefs;

    set({
      androidPermissions: perms,
      platforms: updatedPlatforms,
      preferences: syncedPrefs,
    });
    return perms;
  },

  loadPlans: async () => {
    const plans = await rideAssistApi.getSubscriptionPlans();
    set({ subscriptionPlans: plans });
  },

  loadPaymentHistory: async () => {
    if (!hasAuthToken()) return;
    const res = await rideAssistApi.getPaymentHistory(1, 50);
    set({ paymentHistory: res.items });
  },

  loadSubscriptionHistory: async () => {
    if (!hasAuthToken()) {
      set({ subscriptionHistory: [] });
      return;
    }
    const items = await rideAssistApi.getSubscriptionHistory();
    set({ subscriptionHistory: items });
  },

  loadVehicles: async () => {
    if (!hasAuthToken()) {
      const local = await loadPersistedLocalVehicles();
      set({ vehicles: local });
      return;
    }
    const items = await rideAssistApi.listVehicles();
    set({ vehicles: items });
  },

  addVehicle: async (payload) => {
    const normalizedReg = payload.registrationNumber.replace(/[\s\-]+/g, '').toUpperCase();
    if (!hasAuthToken()) {
      const existing = get().vehicles;
      if (existing.some((v) => v.registrationNumber === normalizedReg)) {
        throw new Error(`Vehicle ${normalizedReg} is already registered on your profile.`);
      }
      const created: DriverVehicle = {
        id: `local_veh_${Date.now()}`,
        registrationNumber: normalizedReg,
        vehicleType: payload.vehicleType,
        vehicleModel: payload.vehicleModel.trim(),
        status: payload.status ?? 'active',
        isPrimary: Boolean(payload.isPrimary) || existing.length === 0,
        createdAt: new Date().toISOString(),
      };
      const nextList = created.isPrimary
        ? [created, ...existing.map((v) => ({ ...v, isPrimary: false }))]
        : [created, ...existing];
      set({ vehicles: nextList });
      await AsyncStorage.setItem(UI_PREF_KEYS.LOCAL_VEHICLES, JSON.stringify(nextList)).catch(() => undefined);
      return created;
    }

    const created = await rideAssistApi.createVehicle({
      ...payload,
      registrationNumber: normalizedReg,
    });
    await get().loadVehicles();
    return created;
  },

  updateVehicle: async (vehicleId, payload) => {
    const normalizedReg = payload.registrationNumber
      ? payload.registrationNumber.replace(/[\s\-]+/g, '').toUpperCase()
      : undefined;

    if (!hasAuthToken()) {
      const existing = get().vehicles;
      const target = existing.find((v) => v.id === vehicleId);
      if (!target) {
        throw new Error('Vehicle not found.');
      }
      if (
        normalizedReg &&
        normalizedReg !== target.registrationNumber &&
        existing.some((v) => v.registrationNumber === normalizedReg)
      ) {
        throw new Error(`Vehicle ${normalizedReg} is already registered on your profile.`);
      }
      const updatedItem: DriverVehicle = {
        ...target,
        registrationNumber: normalizedReg ?? target.registrationNumber,
        vehicleType: payload.vehicleType ?? target.vehicleType,
        vehicleModel: payload.vehicleModel ? payload.vehicleModel.trim() : target.vehicleModel,
        status: payload.status ?? target.status,
        isPrimary: payload.isPrimary !== undefined ? payload.isPrimary : target.isPrimary,
        updatedAt: new Date().toISOString(),
      };
      const nextList = existing.map((v) => {
        if (v.id === vehicleId) return updatedItem;
        return payload.isPrimary ? { ...v, isPrimary: false } : v;
      });
      set({ vehicles: nextList });
      await AsyncStorage.setItem(UI_PREF_KEYS.LOCAL_VEHICLES, JSON.stringify(nextList)).catch(() => undefined);
      return updatedItem;
    }

    const updated = await rideAssistApi.updateVehicle(vehicleId, {
      ...payload,
      registrationNumber: normalizedReg,
    });
    await get().loadVehicles();
    return updated;
  },

  deleteVehicle: async (vehicleId) => {
    if (!hasAuthToken()) {
      const nextList = get().vehicles.filter((v) => v.id !== vehicleId);
      set({ vehicles: nextList });
      await AsyncStorage.setItem(UI_PREF_KEYS.LOCAL_VEHICLES, JSON.stringify(nextList)).catch(() => undefined);
      return;
    }
    await rideAssistApi.deleteVehicle(vehicleId);
    await get().loadVehicles();
  },

  loadSupportTickets: async () => {
    if (!hasAuthToken()) return;
    const tickets = await rideAssistApi.listSupportTickets();
    set({ supportTickets: tickets });
  },

  refreshAll: async () => {
    if (!hasAuthToken()) {
      await get().refreshPermissions();
      await pushNativeSync(get().preferences, get().platforms, get().subscription);
      return;
    }
    set({ loadingData: true, dataError: null });
    try {
      const [me, sub, prefs, plats, perms, vehicles, subHist] = await Promise.all([
        rideAssistApi.getMe(),
        rideAssistApi.getCurrentSubscription(),
        rideAssistApi.getPreferences(),
        rideAssistApi.getPlatforms(),
        RideAssistNative.getPermissionStatus(),
        rideAssistApi.listVehicles().catch(() => []),
        rideAssistApi.getSubscriptionHistory().catch(() => []),
      ]);

      const { subscription: _meSub, ...authUser } = me;
      const syncedPrefs: RidePreferences = {
        ...DEFAULT_PREFERENCES,
        ...prefs,
      };
      set({
        user: authUser,
        subscription: sub,
        preferences: syncedPrefs,
        platforms: plats,
        androidPermissions: perms,
        vehicles,
        subscriptionHistory: subHist,
      });

      await persistFilterPreferencesLocally(syncedPrefs);
      await pushNativeSync(syncedPrefs, plats, sub);

      if (sub.hasAccess) {
        const [actRes, stats] = await Promise.all([
          rideAssistApi.getRideActivity({ page: 1, limit: 50 }),
          rideAssistApi.getAnalytics(),
        ]);
        set({
          recentActivity: actRes.items,
          analytics: stats,
        });
      } else {
        set({ recentActivity: [], analytics: null });
      }
    } catch (err) {
      set({
        dataError: err instanceof Error ? err.message : 'Unable to synchronize driver data.',
      });
    } finally {
      set({ loadingData: false });
    }
  },

  updateMinimumFare: async (amountInr) => {
    const nextPrefs: RidePreferences = {
      ...get().preferences,
      minimumFareInr: amountInr,
      filterConfigured: true,
    };
    if (!hasAuthToken()) {
      set({ preferences: nextPrefs });
      await persistFilterPreferencesLocally(nextPrefs);
      await pushNativeSync(nextPrefs, get().platforms, get().subscription);
      return;
    }
    const updated = await rideAssistApi.updatePreferences({
      minimumFareInr: amountInr,
      filterConfigured: true,
    });
    const merged = { ...DEFAULT_PREFERENCES, ...updated };
    set({ preferences: merged });
    await persistFilterPreferencesLocally(merged);
    await pushNativeSync(merged, get().platforms, get().subscription);
  },

  saveFareFilterConfig: async (config) => {
    const payload = {
      minimumFareInr: Math.round(config.minimumFareInr),
      fareComparisonMethod: config.fareComparisonMethod,
      notificationDelaySeconds: Math.min(5, Math.max(1, Math.round(config.notificationDelaySeconds))),
      locationFilterEnabled: config.locationFilterEnabled,
      fromLocation: config.fromLocation?.trim() || null,
      toLocation: config.toLocation?.trim() || null,
      filterConfigured: true,
    };

    const updated: RidePreferences = hasAuthToken()
      ? { ...DEFAULT_PREFERENCES, ...(await rideAssistApi.updatePreferences(payload)) }
      : { ...get().preferences, ...payload };

    set({ preferences: updated });
    await persistFilterPreferencesLocally(updated);
    await pushNativeSync(updated, get().platforms, get().subscription);
    return updated;
  },

  confirmAndActivateAssistant: async (config) => {
    // 1. Validate inputs before touching saved state
    if (!Number.isFinite(config.minimumFareInr) || config.minimumFareInr < 1 || config.minimumFareInr > 50000) {
      return { ok: false, code: 'INVALID_FARE', error: 'Enter a valid minimum fare between ₹1 and ₹50,000.' };
    }
    if (!['gte', 'gt', 'eq'].includes(config.fareComparisonMethod)) {
      return { ok: false, code: 'INVALID_METHOD', error: 'Select a valid fare comparison method.' };
    }
    if (
      !Number.isFinite(config.notificationDelaySeconds) ||
      config.notificationDelaySeconds < 1 ||
      config.notificationDelaySeconds > 5
    ) {
      return { ok: false, code: 'INVALID_DELAY', error: 'Notification delay must be between 1 and 5 seconds.' };
    }
    if (config.locationFilterEnabled) {
      const from = config.fromLocation?.trim() ?? '';
      const to = config.toLocation?.trim() ?? '';
      if (!from && !to) {
        return {
          ok: false,
          code: 'LOCATION_REQUIRED',
          error: 'Enter at least a pickup (From) or destination (To) location, or disable location filtering.',
        };
      }
    }

    // 2. Verify subscription/trial entitlement
    const latestSub = await get().refreshSubscription();
    if (!latestSub?.hasAccess) {
      return {
        ok: false,
        code: 'SUBSCRIPTION_REQUIRED',
        error: 'An active free trial or paid subscription is required before activating RideAssist.',
      };
    }

    // 3. Check Android Notification Listener permission on real Android runtime
    if (RideAssistNative.isAvailable()) {
      const perms = await get().refreshPermissions();
      if (!perms.notificationListenerGranted) {
        return {
          ok: false,
          code: 'NOTIFICATION_LISTENER_REQUIRED',
          error: 'Notification Access permission is required so RideAssist can filter ride alerts. Grant permission first.',
        };
      }
    }

    // 4. Save settings & activate atomically (if backend fails, previous saved settings remain untouched)
    try {
      const payload = {
        minimumFareInr: Math.round(config.minimumFareInr),
        fareComparisonMethod: config.fareComparisonMethod,
        notificationDelaySeconds: Math.round(config.notificationDelaySeconds),
        locationFilterEnabled: config.locationFilterEnabled,
        fromLocation: config.fromLocation?.trim() || null,
        toLocation: config.toLocation?.trim() || null,
        filterConfigured: true,
        assistantActive: true,
      };

      const savedPrefs: RidePreferences = hasAuthToken()
        ? { ...DEFAULT_PREFERENCES, ...(await rideAssistApi.updatePreferences(payload)) }
        : { ...get().preferences, ...payload };

      await persistFilterPreferencesLocally(savedPrefs);
      await pushNativeSync(savedPrefs, get().platforms, latestSub);

      let overlayStarted = false;
      if (RideAssistNative.isAvailable()) {
        const perms = await RideAssistNative.getPermissionStatus();
        if (perms.overlayPermissionGranted) {
          if (!perms.postNotificationsGranted) {
            await RideAssistNative.requestPostNotificationsPermission().catch(() => undefined);
          }
          await RideAssistNative.startFloatingAssistant();
          overlayStarted = true;
        }
        const refreshedPerms = await get().refreshPermissions();
        const effectiveOverlayRunning = overlayStarted || Boolean(refreshedPerms.floatingServiceRunning);
        set({
          androidPermissions: {
            ...refreshedPerms,
            floatingServiceRunning: effectiveOverlayRunning,
          },
          preferences: {
            ...savedPrefs,
            assistantActive: Boolean(refreshedPerms.assistantServiceActive),
            floatingOverlayEnabled: effectiveOverlayRunning,
          },
        });
        if (overlayStarted) {
          setTimeout(() => {
            void get().refreshPermissions();
          }, 400);
        }
      } else {
        set({ preferences: savedPrefs });
      }

      return { ok: true, overlayStarted };
    } catch (err) {
      return {
        ok: false,
        code: (err as { code?: string })?.code ?? 'ACTIVATION_FAILED',
        error: err instanceof Error ? err.message : 'Unable to save settings and activate assistant.',
      };
    }
  },

  toggleAssistant: async (nextActive) => {
    try {
      if (nextActive) {
        const latestSub = await get().refreshSubscription();
        if (!latestSub?.hasAccess) {
          return {
            ok: false,
            code: 'SUBSCRIPTION_REQUIRED',
            error: 'An active trial or paid subscription is required to activate RideAssist.',
          };
        }
        if (RideAssistNative.isAvailable()) {
          const perms = await get().refreshPermissions();
          if (!perms.notificationListenerGranted) {
            return {
              ok: false,
              code: 'NOTIFICATION_LISTENER_REQUIRED',
              error: 'Grant Android Notification Access permission to activate monitoring.',
            };
          }
        }
      }

      const updated: RidePreferences = hasAuthToken()
        ? {
            ...DEFAULT_PREFERENCES,
            ...(await rideAssistApi.updatePreferences({
              assistantActive: nextActive,
              floatingOverlayEnabled: nextActive ? get().preferences.floatingOverlayEnabled : false,
            })),
          }
        : {
            ...get().preferences,
            assistantActive: nextActive,
            floatingOverlayEnabled: nextActive ? get().preferences.floatingOverlayEnabled : false,
          };

      await pushNativeSync(updated, get().platforms, get().subscription);

      if (RideAssistNative.isAvailable()) {
        const perms = await RideAssistNative.getPermissionStatus();
        if (nextActive && perms.overlayPermissionGranted) {
          await RideAssistNative.startFloatingAssistant().catch(() => undefined);
        } else if (!nextActive) {
          await RideAssistNative.stopFloatingAssistant().catch(() => undefined);
        }
        await get().refreshPermissions();
      } else {
        set({ preferences: updated });
      }
      return { ok: true };
    } catch (err) {
      const code = (err as { code?: string })?.code;
      return {
        ok: false,
        code,
        error: err instanceof Error ? err.message : 'Failed to update assistant status.',
      };
    }
  },

  toggleFloatingOverlay: async (enable) => {
    try {
      if (enable) {
        const latestSub = await get().refreshSubscription();
        if (!latestSub?.hasAccess) {
          return {
            ok: false,
            code: 'SUBSCRIPTION_REQUIRED',
            error: 'Active subscription required to start Floating Assistant.',
          };
        }
        if (RideAssistNative.isAvailable()) {
          const perms = await get().refreshPermissions();
          if (!perms.overlayPermissionGranted) {
            return {
              ok: false,
              code: 'OVERLAY_PERMISSION_REQUIRED',
              error: 'Grant Android "Display over other apps" permission first.',
            };
          }
        }
      }

      const updated: RidePreferences = hasAuthToken()
        ? { ...DEFAULT_PREFERENCES, ...(await rideAssistApi.updatePreferences({ floatingOverlayEnabled: enable })) }
        : { ...get().preferences, floatingOverlayEnabled: enable };

      set({ preferences: updated });
      await pushNativeSync(updated, get().platforms, get().subscription);

      if (RideAssistNative.isAvailable()) {
        if (enable) {
          const perms = await RideAssistNative.getPermissionStatus();
          if (!perms.postNotificationsGranted) {
            await RideAssistNative.requestPostNotificationsPermission().catch(() => undefined);
          }
          await RideAssistNative.startFloatingAssistant();
          set({
            androidPermissions: {
              ...get().androidPermissions,
              floatingServiceRunning: true,
            },
            preferences: {
              ...get().preferences,
              floatingOverlayEnabled: true,
            },
          });
          setTimeout(() => {
            void get().refreshPermissions();
          }, 400);
        } else {
          await RideAssistNative.stopFloatingAssistant();
          set({
            androidPermissions: {
              ...get().androidPermissions,
              floatingServiceRunning: false,
            },
            preferences: {
              ...get().preferences,
              floatingOverlayEnabled: false,
            },
          });
          setTimeout(() => {
            void get().refreshPermissions();
          }, 300);
        }
      }
      return { ok: true };
    } catch (err) {
      const code = (err as { code?: string })?.code;
      return {
        ok: false,
        code,
        error: err instanceof Error ? err.message : 'Unable to update floating overlay.',
      };
    }
  },

  syncOverlayStateFromNative: (running, active) => {
    set((state) => ({
      androidPermissions: {
        ...state.androidPermissions,
        floatingServiceRunning: running,
        assistantServiceActive: active !== undefined ? active : state.androidPermissions.assistantServiceActive,
      },
      preferences: {
        ...state.preferences,
        floatingOverlayEnabled: running,
        assistantActive: active !== undefined ? active : state.preferences.assistantActive,
      },
    }));
  },

  updatePreferences: async (updates) => {
    const updated: RidePreferences = hasAuthToken()
      ? { ...DEFAULT_PREFERENCES, ...(await rideAssistApi.updatePreferences(updates)) }
      : { ...get().preferences, ...updates };
    set({ preferences: updated });
    await persistFilterPreferencesLocally(updated);
    await pushNativeSync(updated, get().platforms, get().subscription);
  },

  togglePlatform: async (platformId, isEnabled) => {
    const perms = await RideAssistNative.getPermissionStatus();
    if (!hasAuthToken()) {
      const updated = get().platforms.map((p) =>
        p.platformId === platformId
          ? {
              ...p,
              isEnabled,
              notificationPermissionGranted: perms.notificationListenerGranted,
              connectionStatus: !isEnabled
                ? ('disabled' as const)
                : perms.notificationListenerGranted
                  ? ('notification_ready' as const)
                  : ('not_connected' as const),
            }
          : p
      );
      set({ platforms: updated });
      await pushNativeSync(get().preferences, updated, get().subscription);
      return;
    }

    const updated = await rideAssistApi.updatePlatformPreference(platformId, {
      isEnabled,
      notificationPermissionGranted: perms.notificationListenerGranted,
    });
    set({ platforms: updated });
    await pushNativeSync(get().preferences, updated, get().subscription);
  },

  ingestRideNotification: async (payload) => {
    if (!hasAuthToken()) {
      const prefs = get().preferences;
      const fare = payload.detectedFareInr ?? 0;
      const fareOk = isFareEligible(fare, prefs.minimumFareInr, prefs.fareComparisonMethod);
      const routeEval = evaluateRouteMatch({
        locationFilterEnabled: prefs.locationFilterEnabled,
        fromLocation: prefs.fromLocation,
        toLocation: prefs.toLocation,
        pickupInfo: payload.pickupInfo,
        dropInfo: payload.dropInfo,
        rawText: `${payload.rawTitle ?? ''} ${payload.rawBody ?? ''}`.trim(),
      });
      const eligible = fareOk && routeEval.passes;
      const nowIso = new Date().toISOString();
      const localEvent: RideOpportunityEvent = {
        accepted: true,
        duplicate: false,
        platformSlug: payload.platformSlug ?? null,
        platformName: payload.platformName ?? 'Ride App',
        packageName: payload.packageName,
        detectedFareInr: fare,
        appliedMinimumFareInr: prefs.minimumFareInr,
        isEligible: eligible,
        shouldAlertDriver: eligible,
        pickupInfo: payload.pickupInfo ?? null,
        dropInfo: payload.dropInfo ?? null,
        receivedAt: nowIso,
      };
      const localActivity: RideActivityItem = {
        id: `local_${Date.now()}`,
        platformName: localEvent.platformName,
        fareInr: fare,
        status: eligible ? 'eligible_alerted' : 'filtered_below_min',
        pickupInfo: payload.pickupInfo ?? null,
        dropInfo: payload.dropInfo ?? null,
        estimatedDistanceKm: payload.estimatedDistanceKm ?? null,
        estimatedDurationMin: payload.estimatedDurationMin ?? null,
        earningsVerified: false,
        activityDateIst: nowIso.slice(0, 10),
        createdAt: nowIso,
      };
      set({
        latestEligibleOpportunity: eligible ? localEvent : get().latestEligibleOpportunity,
        recentActivity: [localActivity, ...get().recentActivity].slice(0, 50),
      });
      return localEvent;
    }

    const result = await rideAssistApi.ingestRideNotification(payload);
    if (result.shouldAlertDriver) {
      set({ latestEligibleOpportunity: result });
    }
    await get().refreshAll();
    return result;
  },

  markActivityStatus: async (activityId, status) => {
    if (!hasAuthToken()) {
      set({
        recentActivity: get().recentActivity.map((item) =>
          item.id === activityId
            ? { ...item, status, earningsVerified: status === 'driver_marked_completed' }
            : item
        ),
      });
      return;
    }
    await rideAssistApi.updateRideActivityStatus(activityId, status);
    await get().refreshAll();
  },

  setLatestOpportunity: (event) => set({ latestEligibleOpportunity: event }),

  logout: async () => {
    try {
      if (hasAuthToken()) {
        await rideAssistApi.logout(false);
      }
    } catch {
      // Proceed with local reset
    }
    if (RideAssistNative.isAvailable()) {
      await Promise.all([
        RideAssistNative.stopFloatingAssistant().catch(() => undefined),
        RideAssistNative.clearEntitlementLease().catch(() => undefined),
      ]);
    }
    await setAuthTokens(null, null);
    await AsyncStorage.removeItem(UI_PREF_KEYS.FILTER_CONFIG).catch(() => undefined);
    get().resetSessionLocally();
  },

  deleteAccount: async () => {
    if (hasAuthToken()) {
      await rideAssistApi.deleteAccount();
    }
    if (RideAssistNative.isAvailable()) {
      await Promise.all([
        RideAssistNative.stopFloatingAssistant().catch(() => undefined),
        RideAssistNative.clearEntitlementLease().catch(() => undefined),
      ]);
    }
    await setAuthTokens(null, null);
    await AsyncStorage.removeItem(UI_PREF_KEYS.FILTER_CONFIG).catch(() => undefined);
    get().resetSessionLocally();
  },

  resetSessionLocally: () => {
    const directSub = buildDirectCompanionSubscription();
    set({
      user: DEFAULT_DIRECT_USER,
      subscription: directSub,
      subscriptionHistory: [],
      preferences: DEFAULT_PREFERENCES,
      platforms: DEFAULT_PLATFORMS,
      recentActivity: [],
      analytics: null,
      paymentHistory: [],
      supportTickets: [],
      latestEligibleOpportunity: null,
      dataError: null,
    });
  },
}));
