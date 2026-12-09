import React, { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  InfoBanner,
  PrimaryButton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { RideAssistNative } from '../../android/RideAssistNative';
import { rideAssistApi } from '../../services/api';
import { RazorpaySdkPaymentResult } from '../../types';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'RazorpayCheckout'>;

export const RazorpayCheckoutScreen: React.FC<Props> = ({ navigation, route }) => {
  const { order } = route.params;
  const { palette } = useTheme();
  const user = useAppStore((s) => s.user);
  const refreshAll = useAppStore((s) => s.refreshAll);
  const loadPaymentHistory = useAppStore((s) => s.loadPaymentHistory);

  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const verifyWithBackend = async (sdkResult: RazorpaySdkPaymentResult) => {
    const verified = await rideAssistApi.verifyPayment({
      razorpayOrderId: sdkResult.razorpayOrderId || order.orderId,
      razorpayPaymentId: sdkResult.razorpayPaymentId,
      razorpaySignature: sdkResult.razorpaySignature,
    });

    await RideAssistNative.clearPendingPaymentResult().catch(() => undefined);

    // Best-effort refresh isolated from payment verification so captured payments NEVER route to failure
    await Promise.allSettled([refreshAll(), loadPaymentHistory()]);

    navigation.replace('PaymentSuccess', {
      planName: order.planName,
      amountInr: verified.amountInr,
      paymentId: verified.razorpayPaymentId,
      expiresAt: verified.subscription.expiresAt ?? '',
    });
  };

  // Recover completed Razorpay SDK result if Android killed the activity during UPI app handoff
  useEffect(() => {
    let active = true;
    async function recoverPending() {
      const pending = await RideAssistNative.consumePendingPaymentResult();
      if (!active || !pending || pending.razorpayOrderId !== order.orderId) return;
      setProcessing(true);
      try {
        await verifyWithBackend(pending);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to verify recovered payment.');
        }
      } finally {
        if (active) setProcessing(false);
      }
    }
    void recoverPending();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.orderId]);

  const handlePayNow = async () => {
    setProcessing(true);
    setError(null);
    try {
      const sdkResult = await RideAssistNative.openRazorpayCheckout({
        keyId: order.razorpayKeyId,
        orderId: order.orderId,
        amountPaise: order.amountPaise,
        currency: order.currency,
        planName: order.planName,
        driverName: user?.profile?.fullName ?? 'RideAssist Driver',
        driverPhone: user?.phoneNumber ?? '',
        driverEmail: user?.email ?? '',
      });
      await verifyWithBackend(sdkResult);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Payment cancelled or failed.';
      await rideAssistApi.recordPaymentFailure(order.orderId, reason).catch(() => undefined);
      navigation.replace('PaymentFailure', {
        planCode: order.planCode,
        orderId: order.orderId,
        reason,
      });
    } finally {
      setProcessing(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Razorpay Checkout"
        subtitle="Official Razorpay Android SDK • Server-verified"
        onBack={processing ? undefined : () => navigation.goBack()}
      />

      <Card darkNavy style={{ gap: spacing.sm }}>
        <Badge
          label={order.razorpayKeyId.startsWith('rzp_test_') ? 'RAZORPAY TEST MODE' : 'SECURE CHECKOUT'}
          tone={order.razorpayKeyId.startsWith('rzp_test_') ? 'warning' : 'success'}
        />
        <Text style={[typography.h2, { color: '#FFFFFF', marginTop: 4 }]}>{order.planName}</Text>
        <Text style={styles.amount}>₹{order.amountInr.toLocaleString('en-IN')}</Text>
        <Text style={[typography.micro, { color: '#93C5FD' }]}>Order ID: {order.orderId}</Text>
      </Card>

      <Card style={{ gap: spacing.sm }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Security Guarantee</Text>
        <Text style={[typography.caption, { color: palette.textSecondary }]}>
          • Payment secrets are never stored in the mobile app.{'\n'}• Official Razorpay Android SDK
          handles UPI (GPay, PhonePe, Paytm, BHIM), Cards (3DS), and Netbanking.{'\n'}• Subscription
          activates strictly after server-side HMAC-SHA256 & Razorpay API verification.
        </Text>
      </Card>

      {error ? <InfoBanner title="Verification Error" description={error} tone="warning" /> : null}

      <PrimaryButton
        label={`Pay ₹${order.amountInr.toLocaleString('en-IN')} with Razorpay`}
        variant="success"
        icon="credit-card"
        loading={processing}
        onPress={handlePayNow}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  amount: { color: '#FFFFFF', fontSize: 38, fontWeight: '800', letterSpacing: -0.5 },
});
