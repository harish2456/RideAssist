import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, InfoBanner, PrimaryButton, RideAssistLogo, ScreenContainer } from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { rideAssistApi } from '../../services/api';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

export const LoginScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSendOtp = async () => {
    const cleaned = phone.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleaned)) {
      setError('Enter a valid 10-digit Indian mobile number starting with 6–9.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await rideAssistApi.requestOtp(cleaned, 'login');
      navigation.navigate('OtpVerification', {
        phoneNumber: res.phoneNumber,
        purpose: 'login',
        devOtp: res.devOtp,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send OTP.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScreenContainer contentStyle={{ justifyContent: 'space-between', flexGrow: 1 }}>
      <View style={{ gap: spacing.xl }}>
        <View style={{ marginTop: spacing.md }}>
          <RideAssistLogo size={58} />
          <Text style={[typography.h1, { color: palette.textPrimary, marginTop: spacing.md }]}>
            Driver Sign In
          </Text>
          <Text style={[typography.body, { color: palette.textSecondary, marginTop: 4 }]}>
            Authenticate securely using your mobile number and 6-digit OTP.
          </Text>
        </View>

        <Card style={{ gap: spacing.md }}>
          <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Mobile Number</Text>
          <View
            style={[
              styles.phoneRow,
              {
                backgroundColor: palette.background,
                borderColor: error ? palette.danger : palette.border,
              },
            ]}
          >
            <View style={[styles.prefix, { borderRightColor: palette.border }]}>
              <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>+91</Text>
            </View>
            <TextInput
              value={phone}
              onChangeText={(t) => {
                setPhone(t.replace(/\D/g, '').slice(0, 10));
                setError(null);
              }}
              keyboardType="phone-pad"
              placeholder="9876543210"
              placeholderTextColor={palette.textMuted}
              style={[styles.input, { color: palette.textPrimary }]}
              maxLength={10}
              accessibilityLabel="Mobile number"
            />
          </View>

          {error ? <Text style={[typography.caption, { color: palette.danger }]}>{error}</Text> : null}

          <PrimaryButton label="Send Verification OTP" loading={loading} onPress={handleSendOtp} />
        </Card>

        <InfoBanner
          title="Hardware-Backed Security"
          description="Your session tokens are stored exclusively inside Android Keystore AES-256-GCM encrypted storage."
          tone="info"
        />
      </View>

      <View style={styles.footerRow}>
        <Text style={[typography.body, { color: palette.textSecondary }]}>New driver? </Text>
        <TouchableOpacity onPress={() => navigation.navigate('Register')}>
          <Text style={[typography.bodyMedium, { color: palette.primary }]}>Create Account</Text>
        </TouchableOpacity>
      </View>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1.5,
  },
  prefix: { paddingHorizontal: spacing.md, paddingVertical: 14, borderRightWidth: 1 },
  input: { flex: 1, fontSize: 16, fontWeight: '600', paddingHorizontal: spacing.md, paddingVertical: 12 },
  footerRow: { flexDirection: 'row', justifyContent: 'center', paddingVertical: spacing.lg },
});
