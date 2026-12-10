declare const __dirname: string;
const fs = require('fs');
const path = require('path');

describe('Phase 6 — Mobile 24-Screen Coverage, Native Bridge & Security Static Contract Verification', () => {
  const rootDir = path.resolve(__dirname, '..');

  it('Verifies all 24 required React Native screens exist and are wired in navigation', () => {
    const requiredScreens = [
      'src/screens/onboarding/SplashScreen.tsx',
      'src/screens/onboarding/WelcomeScreen.tsx',
      'src/screens/onboarding/OnboardingScreen.tsx',
      'src/screens/auth/LoginScreen.tsx',
      'src/screens/auth/RegisterScreen.tsx',
      'src/screens/auth/DriverProfileSetupScreen.tsx',
      'src/screens/dashboard/HomeDashboardScreen.tsx',
      'src/screens/rides/RideAssistantScreen.tsx',
      'src/screens/rides/FareFilterScreen.tsx',
      'src/screens/rides/FloatingAssistantScreen.tsx',
      'src/screens/platforms/PlatformManagementScreen.tsx',
      'src/screens/rides/RideActivityScreen.tsx',
      'src/screens/rides/OpportunityDetailScreen.tsx',
      'src/screens/rides/AnalyticsScreen.tsx',
      'src/screens/subscriptions/SubscriptionPlansScreen.tsx',
      'src/screens/payments/RazorpayCheckoutScreen.tsx',
      'src/screens/payments/PaymentSuccessScreen.tsx',
      'src/screens/payments/PaymentFailureScreen.tsx',
      'src/screens/payments/PaymentHistoryScreen.tsx',
      'src/screens/profile/ProfileScreen.tsx',
      'src/screens/settings/SettingsScreen.tsx',
      'src/screens/settings/HelpSupportScreen.tsx',
      'src/screens/settings/PrivacyPolicyScreen.tsx',
      'src/screens/settings/TermsConditionsScreen.tsx',
    ];

    expect(requiredScreens).toHaveLength(24);
    for (const relPath of requiredScreens) {
      const full = path.join(rootDir, relPath);
      expect(fs.existsSync(full)).toBe(true);
      expect(fs.statSync(full).size).toBeGreaterThan(200);
    }

    const appNav = fs.readFileSync(path.join(rootDir, 'src/navigation/AppNavigator.tsx'), 'utf8');
    const tabNav = fs.readFileSync(path.join(rootDir, 'src/navigation/MainTabNavigator.tsx'), 'utf8');
    const combinedNav = `${appNav}\n${tabNav}`;

    for (const relPath of requiredScreens) {
      const componentName = path.basename(relPath, '.tsx');
      expect(combinedNav).toContain(componentName);
    }
  });

  it('Verifies zero payment secrets, service-role keys, or unauthorized AccessibilityService usage exist in Mobile & Android code', () => {
    const manifest = fs.readFileSync(
      path.join(rootDir, 'android/app/src/main/AndroidManifest.xml'),
      'utf8'
    );
    // Must NEVER use AccessibilityService or simulate auto-accept taps
    expect(manifest).not.toContain('BIND_ACCESSIBILITY_SERVICE');
    expect(manifest).not.toContain('AccessibilityService');
    expect(manifest).toContain('BIND_NOTIFICATION_LISTENER_SERVICE');
    expect(manifest).toContain('FOREGROUND_SERVICE_SPECIAL_USE');
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');

    // Scan mobile src/ for secret leakage
    const scanFiles = (dir: string): string[] => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const out: string[] = [];
      for (const e of entries) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...scanFiles(full));
        else if (/\.(ts|tsx|kt|xml)$/.test(e.name)) out.push(full);
      }
      return out;
    };

    const mobileFiles = [
      ...scanFiles(path.join(rootDir, 'src')),
      ...scanFiles(path.join(rootDir, 'android/app/src/main')),
    ];

    for (const file of mobileFiles) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text).not.toMatch(/rzp_live_[A-Za-z0-9]+/);
      expect(text).not.toContain('RAZORPAY_KEY_SECRET');
      expect(text).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
      expect(text).not.toContain('BEGIN PRIVATE KEY');
    }
  });

  it('Verifies RideAssistNative TypeScript bridge matches all @ReactMethod methods in RideAssistModule.kt', () => {
    const kt = fs.readFileSync(
      path.join(rootDir, 'android/app/src/main/java/com/rideassist/app/RideAssistModule.kt'),
      'utf8'
    );
    const expectedMethods = [
      'getAppConfig',
      'getPermissionStatus',
      'getDiagnosticSummary',
      'requestOverlayPermission',
      'openNotificationListenerSettings',
      'requestPostNotificationsPermission',
      'requestLocationPermission',
      'getCurrentLocationName',
      'setActiveUserId',
      'syncAssistantConfig',
      'syncEntitlementLease',
      'clearEntitlementLease',
      'startFloatingAssistant',
      'stopFloatingAssistant',
      'openRideApp',
      'triggerLocalAlertPreview',
      'openRazorpayCheckout',
      'consumePendingPaymentResult',
      'clearPendingPaymentResult',
      'saveSecureItem',
      'getSecureItem',
      'removeSecureItem',
      'clearSecureVault',
    ];
    for (const method of expectedMethods) {
      expect(kt).toContain(`fun ${method}(`);
    }
  });

  it('P0 Static Security & Compatibility Contracts: Splash auth gate, zero infinite local trial, zero API 26 java.time.Instant', () => {
    const appNav = fs.readFileSync(path.join(rootDir, 'src/navigation/AppNavigator.tsx'), 'utf8');
    expect(appNav).toContain('initialRouteName="Splash"');

    const storeSrc = fs.readFileSync(path.join(rootDir, 'src/store/useAppStore.ts'), 'utf8');
    expect(storeSrc).not.toContain('buildDirectCompanionSubscription');
    expect(storeSrc).not.toContain('DEFAULT_DIRECT_USER');

    const ktDir = path.join(rootDir, 'android/app/src/main/java/com/rideassist/app');
    for (const file of fs.readdirSync(ktDir)) {
      if (file.endsWith('.kt')) {
        const content = fs.readFileSync(path.join(ktDir, file), 'utf8');
        expect(content).not.toMatch(/import\s+java\.time\.Instant|Instant\.ofEpochMilli|Instant\.now/);
      }
    }

    const manifest = fs.readFileSync(path.join(rootDir, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toContain('com.theporter.android.driverapp');
    expect(fs.existsSync(path.join(ktDir, 'AuthorizedPlatformBoundary.kt'))).toBe(true);
  });
});
