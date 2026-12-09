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
  PaymentHistoryItem,
  RideActivityItem,
  RideOpportunityEvent,
  RidePreferences,
  SubscriptionPlan,
  SupportTicket,
  SupportedPlatform,
  UserSubscription,
} from '../types';

const DEFAULT_PREFERENCES: RidePreferences = {
  minimumFareInr: 300,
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
  floatingServiceRunning: false,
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

interface AppStoreState {
  bootstrapping: boolean;
  onboardingCompleted: boolean;
  user: AuthUser | null;
  subscription: UserSubscription | null;
  subscriptionPlans: SubscriptionPlan[];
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
  loadSupportTickets: () => Promise<void>;
  updateMinimumFare: (amountInr: number) => Promise<void>;
  toggleAssistant: (nextActive: boolean) => Promise<{ ok: boolean; error?: string; code?: string }>;
  toggleFloatingOverlay: (enable: boolean) => Promise<{ ok: boolean; error?: string; code?: string }>;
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
      assistantActive: prefs.assistantActive,
      floatingOverlayEnabled: prefs.floatingOverlayEnabled,
      enabledPackages,
      soundAlertsEnabled: prefs.soundAlertsEnabled,
      vibrationAlertsEnabled: prefs.vibrationAlertsEnabled,
    }).catch(() => undefined),
  ]);
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  bootstrapping: true,
  onboardingCompleted: true,
  user: DEFAULT_DIRECT_USER,
  subscription: buildDirectCompanionSubscription(),
  subscriptionPlans: [],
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
      const [{ hasSession }, perms] = await Promise.all([
        initializeApiClient(),
        RideAssistNative.getPermissionStatus(),
      ]);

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
        platforms: syncedPlatforms,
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
        await pushNativeSync(get().preferences, syncedPlatforms, directSub);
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
    set({ androidPermissions: perms, platforms: updatedPlatforms });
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
      const [me, sub, prefs, plats, perms] = await Promise.all([
        rideAssistApi.getMe(),
        rideAssistApi.getCurrentSubscription(),
        rideAssistApi.getPreferences(),
        rideAssistApi.getPlatforms(),
        RideAssistNative.getPermissionStatus(),
      ]);

      const { subscription: _meSub, ...authUser } = me;
      set({
        user: authUser,
        subscription: sub,
        preferences: prefs,
        platforms: plats,
        androidPermissions: perms,
      });

      await pushNativeSync(prefs, plats, sub);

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
    const nextPrefs = { ...get().preferences, minimumFareInr: amountInr };
    if (!hasAuthToken()) {
      set({ preferences: nextPrefs });
      await pushNativeSync(nextPrefs, get().platforms, get().subscription);
      return;
    }
    const updated = await rideAssistApi.updatePreferences({ minimumFareInr: amountInr });
    set({ preferences: updated });
    await pushNativeSync(updated, get().platforms, get().subscription);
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
      }

      const updated = hasAuthToken()
        ? await rideAssistApi.updatePreferences({ assistantActive: nextActive })
        : { ...get().preferences, assistantActive: nextActive };

      set({ preferences: updated });
      await pushNativeSync(updated, get().platforms, get().subscription);

      if (RideAssistNative.isAvailable()) {
        const perms = await get().refreshPermissions();
        if (nextActive && perms.overlayPermissionGranted && updated.floatingOverlayEnabled) {
          await RideAssistNative.startFloatingAssistant().catch(() => undefined);
        } else if (!nextActive) {
          await RideAssistNative.stopFloatingAssistant().catch(() => undefined);
        }
        await get().refreshPermissions();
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

      const updated = hasAuthToken()
        ? await rideAssistApi.updatePreferences({ floatingOverlayEnabled: enable })
        : { ...get().preferences, floatingOverlayEnabled: enable };

      set({ preferences: updated });
      await pushNativeSync(updated, get().platforms, get().subscription);

      if (RideAssistNative.isAvailable()) {
        if (enable) {
          await RideAssistNative.startFloatingAssistant();
        } else {
          await RideAssistNative.stopFloatingAssistant();
        }
        await get().refreshPermissions();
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

  updatePreferences: async (updates) => {
    const updated = hasAuthToken()
      ? await rideAssistApi.updatePreferences(updates)
      : { ...get().preferences, ...updates };
    set({ preferences: updated });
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
      const minFare = get().preferences.minimumFareInr;
      const fare = payload.detectedFareInr ?? 0;
      const eligible = fare >= minFare;
      const nowIso = new Date().toISOString();
      const localEvent: RideOpportunityEvent = {
        accepted: true,
        duplicate: false,
        platformSlug: payload.platformSlug ?? null,
        platformName: payload.platformName ?? 'Ride App',
        packageName: payload.packageName,
        detectedFareInr: fare,
        appliedMinimumFareInr: minFare,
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
      // Proceed with local reset even if network unreachable
    }
    if (RideAssistNative.isAvailable()) {
      await Promise.all([
        RideAssistNative.stopFloatingAssistant().catch(() => undefined),
        RideAssistNative.clearEntitlementLease().catch(() => undefined),
      ]);
    }
    await setAuthTokens(null, null);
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
    get().resetSessionLocally();
  },

  resetSessionLocally: () => {
    const directSub = buildDirectCompanionSubscription();
    set({
      user: DEFAULT_DIRECT_USER,
      subscription: directSub,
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
