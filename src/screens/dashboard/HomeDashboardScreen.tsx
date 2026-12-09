import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { useCountdown } from '../../hooks/useCountdown';
import {
  Badge,
  Card,
  ErrorState,
  InfoBanner,
  LoadingSkeleton,
  PrimaryButton,
  SectionHeader,
  StatTile,
} from '../../components/UIKit';
import { AssistantPowerButton } from '../../components/AssistantPowerButton';
import { AppIcon } from '../../components/AppIcon';
import { formatCountdown, formatInr } from '../../utils/fareFilter';
import { radius, spacing, typography } from '../../theme/theme';
import { RideAssistNative } from '../../android/RideAssistNative';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export const HomeDashboardScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const user = useAppStore((s) => s.user);
  const subscription = useAppStore((s) => s.subscription);
  const preferences = useAppStore((s) => s.preferences);
  const platforms = useAppStore((s) => s.platforms);
  const analytics = useAppStore((s) => s.analytics);
  const latestEligibleOpportunity = useAppStore((s) => s.latestEligibleOpportunity);
  const androidPermissions = useAppStore((s) => s.androidPermissions);
  const loadingData = useAppStore((s) => s.loadingData);
  const dataError = useAppStore((s) => s.dataError);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const toggleAssistant = useAppStore((s) => s.toggleAssistant);

  const liveSeconds = useCountdown(subscription?.remainingSeconds ?? 0);
  const [toggling, setToggling] = useState(false);
  const [toggleError, setToggleError] = useState<string | null>(null);

  const enabledPlatforms = platforms.filter((p) => p.isEnabled);

  const handleToggle = async () => {
    setToggling(true);
    setToggleError(null);
    const res = await toggleAssistant(!preferences.assistantActive);
    setToggling(false);
    if (!res.ok) {
      setToggleError(res.error ?? 'Could not change assistant status.');
      if (res.code === 'SUBSCRIPTION_REQUIRED') {
        navigation.navigate('SubscriptionPlans');
      }
    }
  };

  const badge = (() => {
    if (!subscription) return { label: 'CHECKING', tone: 'neutral' as const };
    if (subscription.status === 'trial' && subscription.hasAccess) {
      return { label: `FREE TRIAL • ${formatCountdown(liveSeconds)}`, tone: 'warning' as const };
    }
    if (subscription.status === 'active' && subscription.hasAccess) {
      return { label: `${subscription.planName.toUpperCase()} • ACTIVE`, tone: 'success' as const };
    }
    return { label: subscription.status.toUpperCase(), tone: 'danger' as const };
  })();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.background }} edges={['top']}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={loadingData} onRefresh={refreshAll} tintColor={palette.primary} />
        }
      >
        <Card darkNavy style={{ gap: spacing.md }}>
          <View style={styles.heroRow}>
            <View style={{ flex: 1 }}>
              <Text style={[typography.caption, { color: '#93C5FD' }]}>
                Welcome back{user?.profile?.city ? ` • ${user.profile.city}` : ''}
              </Text>
              <Text style={[typography.h1, { color: '#FFFFFF', marginTop: 2 }]}>
                {user?.profile?.fullName ?? 'RideAssist Driver'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => navigation.navigate('Settings')}
              style={styles.iconBtn}
              accessibilityLabel="Settings"
            >
              <AppIcon name="settings" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.subStrip}>
            <Badge label={badge.label} tone={badge.tone} />
            <TouchableOpacity onPress={() => navigation.navigate('SubscriptionPlans')}>
              <Text style={[typography.caption, { color: '#93C5FD', fontWeight: '700' }]}>
                Manage Plan →
              </Text>
            </TouchableOpacity>
          </View>

          {subscription && !subscription.hasAccess ? (
            <View style={styles.expiredBox}>
              <Text style={[typography.caption, { color: '#FECACA' }]}>
                Your trial or subscription is inactive. Subscribe to ₹199/mo or ₹1,999/yr to unlock
                live fare filtering and analytics.
              </Text>
              <PrimaryButton
                label="View Subscription Plans"
                variant="success"
                onPress={() => navigation.navigate('SubscriptionPlans')}
                style={{ paddingVertical: 10 }}
              />
            </View>
          ) : null}
        </Card>

        {dataError ? <ErrorState message={dataError} onRetry={refreshAll} /> : null}

        {loadingData && !user ? (
          <LoadingSkeleton lines={3} />
        ) : (
          <>
            <Card style={{ gap: spacing.sm }}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={[typography.h3, { color: palette.textPrimary }]}>
                    Ride Companion Control
                  </Text>
                  <Text style={[typography.caption, { color: palette.textMuted }]}>
                    {preferences.assistantActive
                      ? 'Monitoring permitted ride alerts'
                      : 'Tap button below to activate'}
                  </Text>
                </View>
                <Badge
                  label={preferences.assistantActive ? 'ACTIVE' : 'OFF'}
                  tone={preferences.assistantActive ? 'success' : 'neutral'}
                />
              </View>

              <AssistantPowerButton
                active={preferences.assistantActive}
                loading={toggling}
                onPress={handleToggle}
                minimumFareInr={preferences.minimumFareInr}
              />

              {toggleError ? (
                <Text style={[typography.caption, { color: palette.danger, textAlign: 'center' }]}>
                  {toggleError}
                </Text>
              ) : null}

              <View style={[styles.quickRow, { borderTopColor: palette.divider }]}>
                <TouchableOpacity style={styles.quickBtn} onPress={() => navigation.navigate('FareFilter')}>
                  <AppIcon name="filter" size={18} color={palette.primary} />
                  <Text style={[typography.caption, { color: palette.textPrimary, marginTop: 4 }]}>
                    Min ₹{preferences.minimumFareInr}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.quickBtn}
                  onPress={() => navigation.navigate('FloatingAssistant')}
                >
                  <AppIcon
                    name="layers"
                    size={18}
                    color={
                      androidPermissions.floatingServiceRunning ? palette.accentGreen : palette.primary
                    }
                  />
                  <Text style={[typography.caption, { color: palette.textPrimary, marginTop: 4 }]}>
                    {androidPermissions.floatingServiceRunning ? 'Overlay ON' : 'Overlay'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.quickBtn}
                  onPress={() => navigation.navigate('RideAssistant')}
                >
                  <AppIcon name="bell" size={18} color={palette.primary} />
                  <Text style={[typography.caption, { color: palette.textPrimary, marginTop: 4 }]}>
                    Assistant Hub
                  </Text>
                </TouchableOpacity>
              </View>
            </Card>

            {latestEligibleOpportunity ? (
              <Card
                style={{
                  borderColor: palette.accentGreen,
                  backgroundColor: palette.accentGreenSoft,
                  gap: spacing.sm,
                }}
              >
                <View style={styles.rowBetween}>
                  <Badge label="ELIGIBLE RIDE ALERT" tone="success" />
                  <Text style={[typography.h2, { color: palette.accentGreen }]}>
                    {formatInr(latestEligibleOpportunity.detectedFareInr)}
                  </Text>
                </View>
                <Text style={[typography.h3, { color: palette.textPrimary }]}>
                  {latestEligibleOpportunity.platformName}
                </Text>
                <Text style={[typography.micro, { color: palette.textMuted }]}>
                  Manual confirmation required inside {latestEligibleOpportunity.platformName}.
                </Text>
                {latestEligibleOpportunity.packageName ? (
                  <PrimaryButton
                    label={`Open ${latestEligibleOpportunity.platformName}`}
                    variant="success"
                    icon="external-link"
                    onPress={() => RideAssistNative.openRideApp(latestEligibleOpportunity.packageName!)}
                  />
                ) : null}
              </Card>
            ) : null}

            <View style={{ gap: spacing.sm }}>
              <SectionHeader
                title="Selected Ride Platforms"
                actionLabel="Manage"
                onAction={() => navigation.navigate('PlatformManagement')}
              />
              <Card style={{ gap: spacing.sm }}>
                <View style={styles.chipWrap}>
                  {enabledPlatforms.length > 0 ? (
                    enabledPlatforms.map((p) => (
                      <View
                        key={p.platformId}
                        style={[
                          styles.platPill,
                          { backgroundColor: palette.background, borderColor: palette.border },
                        ]}
                      >
                        <View
                          style={[
                            styles.dot,
                            {
                              backgroundColor: androidPermissions.notificationListenerGranted
                                ? palette.accentGreen
                                : palette.warning,
                            },
                          ]}
                        />
                        <Text style={[typography.caption, { color: palette.textPrimary }]}>
                          {p.name}
                        </Text>
                      </View>
                    ))
                  ) : (
                    <Text style={[typography.caption, { color: palette.textMuted }]}>
                      No ride platforms enabled yet.
                    </Text>
                  )}
                </View>
                {!androidPermissions.notificationListenerGranted ? (
                  <InfoBanner
                    title="Notification Access Not Yet Granted"
                    description="Enable Android Notification Access in Ride Assistant so RideAssist can inspect permitted ride alerts."
                    tone="warning"
                  />
                ) : null}
              </Card>
            </View>

            <View style={{ gap: spacing.sm }}>
              <SectionHeader
                title="Today's Summary (IST)"
                actionLabel="Full Analytics"
                onAction={() => navigation.navigate('Analytics')}
              />
              <View style={styles.statsRow}>
                <StatTile
                  label="Filtered Opportunities"
                  value={String(analytics?.daily.totalOpportunities ?? 0)}
                  caption={`${analytics?.daily.eligibleCount ?? 0} eligible • ${analytics?.daily.filteredOutCount ?? 0} ignored`}
                  accent={palette.primary}
                />
                <StatTile
                  label="Confirmed Earnings"
                  value={
                    analytics?.daily.earningsDataAvailable
                      ? formatInr(analytics.daily.verifiedEarningsInr)
                      : 'N/A'
                  }
                  caption={
                    analytics?.daily.earningsDataAvailable
                      ? `${analytics.daily.completedConfirmedCount} confirmed`
                      : 'No confirmed rides yet'
                  }
                  accent={palette.accentGreen}
                />
              </View>
              <View style={styles.statsRow}>
                <StatTile
                  label="7-Day Eligible"
                  value={String(analytics?.weekly.eligibleCount ?? 0)}
                  caption={`Avg ${formatInr(analytics?.weekly.avgEligibleFareInr ?? 0)}`}
                />
                <StatTile
                  label="30-Day Eligible"
                  value={String(analytics?.monthly.eligibleCount ?? 0)}
                  caption={`${analytics?.monthly.totalOpportunities ?? 0} total alerts`}
                />
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { padding: spacing.lg, paddingBottom: spacing.xxxl + 16, gap: spacing.lg },
  heroRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subStrip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm },
  expiredBox: { padding: spacing.md, borderRadius: radius.md, backgroundColor: 'rgba(239, 68, 68, 0.16)', gap: spacing.sm },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  quickRow: { flexDirection: 'row', borderTopWidth: 1, paddingTop: spacing.md, marginTop: spacing.xs },
  quickBtn: { flex: 1, alignItems: 'center', paddingVertical: 4 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  platPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statsRow: { flexDirection: 'row', gap: spacing.md },
});
