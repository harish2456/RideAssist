import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  ConfirmDialog,
  InfoBanner,
  PrimaryButton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { useCountdown } from '../../hooks/useCountdown';
import { rideAssistApi } from '../../services/api';
import { formatCountdown, formatShortDate } from '../../utils/fareFilter';
import { spacing, typography } from '../../theme/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export const SubscriptionPlansScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const subscription = useAppStore((s) => s.subscription);
  const plans = useAppStore((s) => s.subscriptionPlans);
  const loadPlans = useAppStore((s) => s.loadPlans);
  const refreshSubscription = useAppStore((s) => s.refreshSubscription);

  const liveSeconds = useCountdown(subscription?.remainingSeconds ?? 0);
  const [consentChecked, setConsentChecked] = useState(true);
  const [orderingPlan, setOrderingPlan] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (plans.length === 0) {
      void loadPlans().catch(() => undefined);
    }
  }, [loadPlans, plans.length]);

  const paidPlans = plans.filter((p) => p.code !== 'free_trial_24h');

  const handleSubscribe = async (planCode: 'monthly_199' | 'yearly_1999') => {
    if (!consentChecked) {
      setError('Please confirm your explicit payment consent before proceeding.');
      return;
    }
    setOrderingPlan(planCode);
    setError(null);
    try {
      const idempotencyKey = `ord_${planCode}_${Date.now()}`;
      const order = await rideAssistApi.createPaymentOrder(planCode, true, idempotencyKey);
      navigation.navigate('RazorpayCheckout', { order });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create Razorpay order.');
    } finally {
      setOrderingPlan(null);
    }
  };

  const handleCancel = async () => {
    setCancelling(true);
    setError(null);
    try {
      await rideAssistApi.cancelSubscription('Driver requested cancellation');
      await refreshSubscription();
      setCancelOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel subscription.');
    } finally {
      setCancelling(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Subscription Plans"
        subtitle="Server-verified access • No auto-charges without consent"
        onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined}
        rightElement={
          <TouchableOpacity onPress={() => navigation.navigate('PaymentHistory')}>
            <Text style={[typography.bodyMedium, { color: palette.primary }]}>History</Text>
          </TouchableOpacity>
        }
      />

      {/* Current Subscription Status Card */}
      <Card darkNavy style={{ gap: spacing.sm }}>
        <View style={styles.rowBetween}>
          <Badge
            label={(subscription?.status ?? 'CHECKING').toUpperCase()}
            tone={subscription?.hasAccess ? 'success' : 'danger'}
          />
          <Text style={[typography.caption, { color: '#93C5FD' }]}>
            {subscription?.hasAccess ? formatCountdown(liveSeconds) : 'No active access'}
          </Text>
        </View>
        <Text style={[typography.h2, { color: '#FFFFFF', marginTop: 4 }]}>
          {subscription?.planName ?? '24-Hour Free Trial'}
        </Text>
        <Text style={[typography.caption, { color: '#CBD5E1' }]}>
          {subscription?.expiresAt
            ? `Valid until ${formatShortDate(subscription.expiresAt)}`
            : 'Subscribe below to unlock uninterrupted ride filtering.'}
        </Text>
        {subscription?.hasAccess ? (
          <PrimaryButton
            label="Cancel Subscription"
            variant="danger"
            loading={cancelling}
            onPress={() => setCancelOpen(true)}
            style={{ marginTop: spacing.xs, paddingVertical: 10 }}
          />
        ) : null}
      </Card>

      {/* Explicit Consent Toggle */}
      <TouchableOpacity
        style={[styles.consentBox, { backgroundColor: palette.surface, borderColor: palette.border }]}
        onPress={() => setConsentChecked((v) => !v)}
        activeOpacity={0.8}
      >
        <View
          style={[
            styles.checkbox,
            {
              backgroundColor: consentChecked ? palette.primary : 'transparent',
              borderColor: consentChecked ? palette.primary : palette.border,
            },
          ]}
        >
          {consentChecked ? <AppIcon name="check" size={14} color="#FFFFFF" /> : null}
        </View>
        <Text style={[typography.caption, { color: palette.textSecondary, flex: 1 }]}>
          I explicitly authorize a one-time Razorpay payment for the selected plan. RideAssist will
          never auto-charge me without explicit consent.
        </Text>
      </TouchableOpacity>

      {error ? <InfoBanner title="Notice" description={error} tone="warning" /> : null}

      {/* Pricing Cards */}
      {(paidPlans.length > 0
        ? paidPlans
        : [
            {
              id: 'monthly',
              code: 'monthly_199' as const,
              name: 'Monthly Pro',
              description: 'Flexible 30-day driver companion subscription.',
              billingCycle: 'monthly' as const,
              priceInr: 199,
              pricePaise: 19900,
              durationHours: 720,
              features: [
                'Unlimited minimum fare filtering',
                'Draggable floating assistant panel',
                'IST daily, weekly & monthly analytics',
              ],
            },
            {
              id: 'yearly',
              code: 'yearly_1999' as const,
              name: 'Yearly Pro',
              description: 'Best value — save ₹389 per year.',
              billingCycle: 'yearly' as const,
              priceInr: 1999,
              pricePaise: 199900,
              durationHours: 8760,
              features: [
                'Everything in Monthly Pro',
                'Save ₹389 every year (2 months free)',
                '365 days uninterrupted coverage',
              ],
            },
          ]
      ).map((plan) => {
        const isYearly = plan.code === 'yearly_1999';
        return (
          <Card
            key={plan.code}
            style={[
              { gap: spacing.md },
              isYearly ? { borderColor: palette.primary, borderWidth: 2 } : undefined,
            ]}
          >
            <View style={styles.rowBetween}>
              <Text style={[typography.h2, { color: palette.textPrimary }]}>{plan.name}</Text>
              {isYearly ? <Badge label="BEST VALUE • SAVE ₹389" tone="success" /> : null}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
              <Text style={[typography.hero, { color: palette.primary }]}>
                ₹{plan.priceInr.toLocaleString('en-IN')}
              </Text>
              <Text style={[typography.caption, { color: palette.textMuted }]}>
                /{isYearly ? 'year' : 'month'}
              </Text>
            </View>
            <Text style={[typography.caption, { color: palette.textSecondary }]}>
              {plan.description}
            </Text>
            <View style={{ gap: spacing.xs }}>
              {plan.features.map((f) => (
                <View key={f} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <AppIcon name="check-circle" size={16} color={palette.accentGreen} />
                  <Text style={[typography.caption, { color: palette.textPrimary, flex: 1 }]}>{f}</Text>
                </View>
              ))}
            </View>
            <PrimaryButton
              label={`Subscribe ₹${plan.priceInr.toLocaleString('en-IN')}`}
              variant={isYearly ? 'success' : 'primary'}
              icon="credit-card"
              loading={orderingPlan === plan.code}
              onPress={() => handleSubscribe(plan.code as 'monthly_199' | 'yearly_1999')}
            />
          </Card>
        );
      })}

      <ConfirmDialog
        visible={cancelOpen}
        title="Cancel Active Subscription?"
        message="This stops your RideAssist companion access immediately and disables the assistant. No future charges will be made."
        confirmLabel="Yes, Cancel"
        danger
        onConfirm={handleCancel}
        onCancel={() => setCancelOpen(false)}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  consentBox: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: 12, borderWidth: 1 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
