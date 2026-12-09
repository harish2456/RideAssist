import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, PrimaryButton, ScreenContainer } from '../../components/UIKit';
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { formatInr, formatShortDate } from '../../utils/fareFilter';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'PaymentSuccess'>;

export const PaymentSuccessScreen: React.FC<Props> = ({ navigation, route }) => {
  const { planName, amountInr, paymentId, expiresAt } = route.params;
  const { palette } = useTheme();

  return (
    <ScreenContainer contentStyle={{ justifyContent: 'center', flexGrow: 1 }}>
      <Card style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxl }}>
        <View style={[styles.circle, { backgroundColor: palette.accentGreenSoft }]}>
          <AppIcon name="check-circle" size={44} color={palette.accentGreen} />
        </View>
        <Text style={[typography.h1, { color: palette.textPrimary }]}>Payment Verified!</Text>
        <Text style={[typography.body, { color: palette.textSecondary, textAlign: 'center' }]}>
          Your {planName} subscription is now active and verified by RideAssist servers.
        </Text>

        <View style={[styles.receiptBox, { backgroundColor: palette.background, borderColor: palette.border }]}>
          <View style={styles.row}>
            <Text style={[typography.caption, { color: palette.textMuted }]}>Amount Paid</Text>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>
              {formatInr(amountInr)}
            </Text>
          </View>
          <View style={styles.row}>
            <Text style={[typography.caption, { color: palette.textMuted }]}>Payment ID</Text>
            <Text style={[typography.caption, { color: palette.textPrimary }]}>{paymentId}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[typography.caption, { color: palette.textMuted }]}>Valid Until</Text>
            <Text style={[typography.bodyMedium, { color: palette.accentGreen }]}>
              {formatShortDate(expiresAt)}
            </Text>
          </View>
        </View>

        <PrimaryButton
          label="Go to Driver Dashboard"
          variant="success"
          onPress={() => navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] })}
          style={{ width: '100%' }}
        />
        <PrimaryButton
          label="View Payment History"
          variant="outline"
          onPress={() => navigation.replace('PaymentHistory')}
          style={{ width: '100%' }}
        />
      </Card>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  circle: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  receiptBox: { width: '100%', padding: spacing.md, borderRadius: 12, borderWidth: 1, gap: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
