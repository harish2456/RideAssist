import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  EmptyState,
  PrimaryButton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { formatInr, formatShortDate } from '../../utils/fareFilter';
import { radius, spacing, typography } from '../../theme/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'eligible_alerted', label: 'Eligible' },
  { key: 'filtered_below_min', label: 'Below Min' },
  { key: 'driver_marked_completed', label: 'Completed' },
] as const;

export const RideActivityScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const subscription = useAppStore((s) => s.subscription);
  const recentActivity = useAppStore((s) => s.recentActivity);
  const markActivityStatus = useAppStore((s) => s.markActivityStatus);

  const [filter, setFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const visibleItems =
    filter === 'all' ? recentActivity : recentActivity.filter((i) => i.status === filter);

  const handleMark = async (
    id: string,
    status: 'opened_in_app' | 'driver_marked_completed' | 'driver_dismissed'
  ) => {
    setBusyId(id);
    try {
      await markActivityStatus(id, status);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Ride Activity"
        subtitle="Filtered ride opportunities & manual confirmations"
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
        rightElement={
          <TouchableOpacity onPress={() => navigation.navigate('Analytics')}>
            <Text style={[typography.bodyMedium, { color: palette.primary }]}>Analytics</Text>
          </TouchableOpacity>
        }
      />

      {!subscription?.hasAccess ? (
        <EmptyState
          icon="crown"
          title="Subscription Required"
          description="Activate a Monthly (₹199) or Yearly (₹1,999) plan to view ride activity history and analytics."
          actionLabel="View Subscription Plans"
          onAction={() => navigation.navigate('SubscriptionPlans')}
        />
      ) : (
        <>
          <View style={styles.filterRow}>
            {STATUS_FILTERS.map((f) => {
              const active = filter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  onPress={() => setFilter(f.key)}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active ? palette.primary : palette.surface,
                      borderColor: active ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {visibleItems.length === 0 ? (
            <EmptyState
              icon="activity"
              title="No Ride Opportunities Yet"
              description="When RideAssist is active and receives permitted notifications, filtered opportunities will appear here."
              actionLabel="Open Ride Assistant"
              onAction={() => navigation.navigate('RideAssistant')}
            />
          ) : (
            visibleItems.map((item) => {
              const tone =
                item.status === 'driver_marked_completed' || item.status === 'eligible_alerted'
                  ? 'success'
                  : item.status === 'opened_in_app'
                    ? 'primary'
                    : 'neutral';

              return (
                <Card key={item.id} style={{ gap: spacing.sm }}>
                  <View style={styles.rowBetween}>
                    <View>
                      <Text style={[typography.h3, { color: palette.textPrimary }]}>
                        {item.platformName}
                      </Text>
                      <Text style={[typography.micro, { color: palette.textMuted }]}>
                        {item.activityDateIst || formatShortDate(item.createdAt)}
                      </Text>
                    </View>
                    <Text style={[typography.h2, { color: palette.primary }]}>
                      {formatInr(item.fareInr)}
                    </Text>
                  </View>

                  <Badge label={item.status.replace(/_/g, ' ').toUpperCase()} tone={tone} />

                  {item.pickupInfo || item.dropInfo ? (
                    <Text style={[typography.caption, { color: palette.textSecondary }]}>
                      {item.pickupInfo ?? 'Pickup in app'} → {item.dropInfo ?? 'Drop in app'}
                    </Text>
                  ) : null}

                  {item.status === 'eligible_alerted' || item.status === 'opened_in_app' ? (
                    <View style={styles.actionRow}>
                      <PrimaryButton
                        label="Mark Completed"
                        variant="success"
                        loading={busyId === item.id}
                        onPress={() => handleMark(item.id, 'driver_marked_completed')}
                        style={{ flex: 1, paddingVertical: 10 }}
                      />
                      <PrimaryButton
                        label="Dismiss"
                        variant="outline"
                        disabled={busyId === item.id}
                        onPress={() => handleMark(item.id, 'driver_dismissed')}
                        style={{ flex: 1, paddingVertical: 10 }}
                      />
                    </View>
                  ) : null}
                </Card>
              );
            })
          )}
        </>
      )}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  filterChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: 4 },
});
