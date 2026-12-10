import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, InfoBanner, PrimaryButton, ScreenContainer, ScreenHeader } from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { rideAssistApi } from '../../services/api';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'OtpVerification'>;

export const OtpVerificationScreen: React.FC<Props> = ({ navigation, route }) => {
  const { phoneNumber, purpose, devOtp: initialDevOtp } = route.params;
  const { palette } = useTheme();
  const setSessionAfterAuth = useAppStore((s) => s.setSessionAfterAuth);

  const isDevMode = typeof __DEV__ !== 'undefined' && __DEV__;
  const [otp, setOtp] = useState(isDevMode ? (initialDevOtp ?? '') : '');
  const [devOtpHint, setDevOtpHint] = useState(isDevMode ? initialDevOtp : undefined);
  const [resendTimer, setResendTimer] = useState(30);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (resendTimer <= 0) return;
    const t = setTimeout(() => setResendTimer((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [resendTimer]);

  const handleVerify = async () => {
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Enter the 6-digit OTP code.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await rideAssistApi.verifyOtp(phoneNumber, otp.trim(), purpose, 'Android Device');
      await setSessionAfterAuth({
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        user: result.user,
        subscription: result.subscription,
      });
      navigation.reset({
        index: 0,
        routes: [{ name: result.user.profileCompleted ? 'MainTabs' : 'DriverProfileSetup' }],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendTimer > 0) return;
    setError(null);
    try {
      const res = await rideAssistApi.requestOtp(phoneNumber, purpose);
      if (isDevMode) {
        setDevOtpHint(res.devOtp);
        if (res.devOtp) setOtp(res.devOtp);
      }
      setResendTimer(30);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend OTP.');
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Verify OTP"
        subtitle={`Enter the 6-digit code sent to ${phoneNumber}`}
        onBack={() => navigation.goBack()}
      />

      {devOtpHint ? (
        <InfoBanner
          title={`Development Test OTP: ${devOtpHint}`}
          description="Displayed strictly in local development/test mode."
          tone="success"
        />
      ) : null}

      <Card style={{ gap: spacing.lg }}>
        <View style={{ gap: spacing.sm }}>
          <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>6-Digit Code</Text>
          <TextInput
            value={otp}
            onChangeText={(t) => {
              setOtp(t.replace(/\D/g, '').slice(0, 6));
              setError(null);
            }}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="••••••"
            placeholderTextColor={palette.textMuted}
            style={[
              styles.otpInput,
              {
                backgroundColor: palette.background,
                borderColor: error ? palette.danger : palette.primary,
                color: palette.textPrimary,
              },
            ]}
          />
        </View>

        {error ? <Text style={[typography.caption, { color: palette.danger }]}>{error}</Text> : null}

        <PrimaryButton label="Verify & Continue" loading={loading} onPress={handleVerify} />

        <View style={styles.resendRow}>
          <Text style={[typography.caption, { color: palette.textMuted }]}>Didn&apos;t receive a code?</Text>
          <TouchableOpacity disabled={resendTimer > 0} onPress={handleResend}>
            <Text
              style={[
                typography.bodyMedium,
                { color: resendTimer > 0 ? palette.textMuted : palette.primary },
              ]}
            >
              {resendTimer > 0 ? `Resend in ${resendTimer}s` : 'Resend OTP'}
            </Text>
          </TouchableOpacity>
        </View>
      </Card>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  otpInput: {
    borderWidth: 1.5,
    borderRadius: radius.md,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 12,
    textAlign: 'center',
    paddingVertical: 14,
  },
  resendRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
