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
  minimumFareInr: 200,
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
  ingestRideNotification: (payload: Parameters<typeof rideAssistApi.ingestRideNotification>[0]) => Promise<RideOpportunityEvent>;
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
  onboardingCompleted: false,
  user: null,
  subscription: null,
  subscriptionPlans: [],
  preferences: DEFAULT_PREFERENCES,
  platforms: [],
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
      const [{ hasSession }, onboardFlag, perms] = await Promise.all([
        initializeApiClient(),
        AsyncStorage.getItem(UI_PREF_KEYS.ONBOARDING_DONE),
        RideAssistNative.getPermissionStatus(),
      ]);
      set({
        onboardingCompleted: onboardFlag === 'true',
        androidPermissions: perms,
      });

      await get().loadPlans().catch(() => undefined);

      if (hasSession) {
        await get().refreshAll();
      }
    } catch {
      await setAuthTokens(null, null);
      set({ user: null, subscription: null });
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
    if (!hasAuthToken()) return null;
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
    set({ androidPermissions: perms });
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
    if (!hasAuthToken()) return;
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

      // Premium endpoints are fetched only when backend confirms active access (fail-closed)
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
    const updated = await rideAssistApi.updatePreferences({ minimumFareInr: amountInr });
    set({ preferences: updated });
    await pushNativeSync(updated, get().platforms, get().subscription);
  },

  toggleAssistant: async (nextActive) => {
    try {
      if (nextActive) {
        // Verify authoritative backend subscription before enabling
        const latestSub = await get().refreshSubscription();
        if (!latestSub?.hasAccess) {
          return {
            ok: false,
            code: 'SUBSCRIPTION_REQUIRED',
            error: 'An active trial or paid subscription is required to activate RideAssist.',
          };
        }
      }

      const updated = await rideAssistApi.updatePreferences({ assistantActive: nextActive });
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

      const updated = await rideAssistApi.updatePreferences({ floatingOverlayEnabled: enable });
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
    const updated = await rideAssistApi.updatePreferences(updates);
    set({ preferences: updated });
    await pushNativeSync(updated, get().platforms, get().subscription);
  },

  togglePlatform: async (platformId, isEnabled) => {
    const perms = await RideAssistNative.getPermissionStatus();
    const updated = await rideAssistApi.updatePlatformPreference(platformId, {
      isEnabled,
      notificationPermissionGranted: perms.notificationListenerGranted,
    });
    set({ platforms: updated });
    await pushNativeSync(get().preferences, updated, get().subscription);
  },

  ingestRideNotification: async (payload) => {
    const result = await rideAssistApi.ingestRideNotification(payload);
    if (result.shouldAlertDriver) {
      set({ latestEligibleOpportunity: result });
    }
    await get().refreshAll();
    return result;
  },

  markActivityStatus: async (activityId, status) => {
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
      // Proceed with local wipe even if network unreachable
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
    await rideAssistApi.deleteAccount();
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
    set({
      user: null,
      subscription: null,
      preferences: DEFAULT_PREFERENCES,
      platforms: [],
      recentActivity: [],
      analytics: null,
      paymentHistory: [],
      supportTickets: [],
      latestEligibleOpportunity: null,
      dataError: null,
    });
  },
}));
