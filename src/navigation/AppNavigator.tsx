import React, { useEffect } from 'react';
import { AppState } from 'react-native';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { RootStackParamList } from './types';
import { useTheme } from '../context/ThemeContext';
import { useAppStore } from '../store/useAppStore';
import { RideAssistNative } from '../android/RideAssistNative';
import { MainTabNavigator } from './MainTabNavigator';

import { SplashScreen } from '../screens/onboarding/SplashScreen';
import { WelcomeScreen } from '../screens/onboarding/WelcomeScreen';
import { OnboardingScreen } from '../screens/onboarding/OnboardingScreen';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { RegisterScreen } from '../screens/auth/RegisterScreen';
import { OtpVerificationScreen } from '../screens/auth/OtpVerificationScreen';
import { DriverProfileSetupScreen } from '../screens/auth/DriverProfileSetupScreen';
import { RideAssistantScreen } from '../screens/rides/RideAssistantScreen';
import { FareFilterScreen } from '../screens/rides/FareFilterScreen';
import { FloatingAssistantScreen } from '../screens/rides/FloatingAssistantScreen';
import { PlatformManagementScreen } from '../screens/platforms/PlatformManagementScreen';
import { RideActivityScreen } from '../screens/rides/RideActivityScreen';
import { AnalyticsScreen } from '../screens/rides/AnalyticsScreen';
import { SubscriptionPlansScreen } from '../screens/subscriptions/SubscriptionPlansScreen';
import { RazorpayCheckoutScreen } from '../screens/payments/RazorpayCheckoutScreen';
import { PaymentSuccessScreen } from '../screens/payments/PaymentSuccessScreen';
import { PaymentFailureScreen } from '../screens/payments/PaymentFailureScreen';
import { PaymentHistoryScreen } from '../screens/payments/PaymentHistoryScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { HelpSupportScreen } from '../screens/settings/HelpSupportScreen';
import { PrivacyPolicyScreen } from '../screens/settings/PrivacyPolicyScreen';
import { TermsConditionsScreen } from '../screens/settings/TermsConditionsScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

export const AppNavigator: React.FC = () => {
  const { isDark, palette } = useTheme();
  const bootstrap = useAppStore((s) => s.bootstrap);
  const refreshPermissions = useAppStore((s) => s.refreshPermissions);
  const ingestRideNotification = useAppStore((s) => s.ingestRideNotification);
  const setLatestOpportunity = useAppStore((s) => s.setLatestOpportunity);
  const toggleAssistant = useAppStore((s) => s.toggleAssistant);
  const user = useAppStore((s) => s.user);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshPermissions();
      }
    });

    const unsubNotif = RideAssistNative.subscribeToRideNotifications((event) => {
      if (event.isEligible) {
        setLatestOpportunity(event);
      }
      if (useAppStore.getState().user) {
        void ingestRideNotification({
          platformSlug: event.platformSlug ?? undefined,
          platformName: event.platformName,
          packageName: event.packageName,
          sourceType: 'notification_listener',
          detectedFareInr: event.detectedFareInr,
          pickupInfo: event.pickupInfo ?? undefined,
          dropInfo: event.dropInfo ?? undefined,
        }).catch(() => undefined);
      }
    });

    const unsubToggle = RideAssistNative.subscribeToAssistantToggle(({ active }) => {
      if (useAppStore.getState().user) {
        void toggleAssistant(active).catch(() => undefined);
      }
    });

    return () => {
      appStateSub.remove();
      unsubNotif();
      unsubToggle();
    };
  }, [ingestRideNotification, refreshPermissions, setLatestOpportunity, toggleAssistant]);

  // Reactive redirect to Login if an authenticated session expires mid-use
  useEffect(() => {
    if (!user && navigationRef.isReady()) {
      const currentRoute = navigationRef.getCurrentRoute()?.name;
      const publicRoutes = new Set([
        'Splash',
        'Welcome',
        'Onboarding',
        'Login',
        'Register',
        'OtpVerification',
        'PrivacyPolicy',
        'TermsConditions',
      ]);
      if (currentRoute && !publicRoutes.has(currentRoute)) {
        navigationRef.reset({ index: 0, routes: [{ name: 'Login' }] });
      }
    }
  }, [user]);

  const navTheme = isDark
    ? {
        ...DarkTheme,
        colors: {
          ...DarkTheme.colors,
          background: palette.background,
          card: palette.surface,
          text: palette.textPrimary,
          border: palette.border,
          primary: palette.primary,
        },
      }
    : {
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          background: palette.background,
          card: palette.surface,
          text: palette.textPrimary,
          border: palette.border,
          primary: palette.primary,
        },
      };

  return (
    <NavigationContainer ref={navigationRef} theme={navTheme}>
      <Stack.Navigator initialRouteName="Splash" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Splash" component={SplashScreen} />
        <Stack.Screen name="Welcome" component={WelcomeScreen} />
        <Stack.Screen name="Onboarding" component={OnboardingScreen} />
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="Register" component={RegisterScreen} />
        <Stack.Screen name="OtpVerification" component={OtpVerificationScreen} />
        <Stack.Screen name="DriverProfileSetup" component={DriverProfileSetupScreen} />
        <Stack.Screen name="MainTabs" component={MainTabNavigator} />
        <Stack.Screen name="RideAssistant" component={RideAssistantScreen} />
        <Stack.Screen name="FareFilter" component={FareFilterScreen} />
        <Stack.Screen name="FloatingAssistant" component={FloatingAssistantScreen} />
        <Stack.Screen name="PlatformManagement" component={PlatformManagementScreen} />
        <Stack.Screen name="RideActivity" component={RideActivityScreen} />
        <Stack.Screen name="Analytics" component={AnalyticsScreen} />
        <Stack.Screen name="SubscriptionPlans" component={SubscriptionPlansScreen} />
        <Stack.Screen name="RazorpayCheckout" component={RazorpayCheckoutScreen} />
        <Stack.Screen name="PaymentSuccess" component={PaymentSuccessScreen} />
        <Stack.Screen name="PaymentFailure" component={PaymentFailureScreen} />
        <Stack.Screen name="PaymentHistory" component={PaymentHistoryScreen} />
        <Stack.Screen name="Settings" component={SettingsScreen} />
        <Stack.Screen name="HelpSupport" component={HelpSupportScreen} />
        <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
        <Stack.Screen name="TermsConditions" component={TermsConditionsScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
};
