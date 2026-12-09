import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, PrimaryButton, ScreenContainer } from '../../components/UIKit';
import { AppIcon } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'PaymentFailure'>;

export const PaymentFailureScreen: React.FC<Props> = ({ navigation, route }) => {
  const { orderId, reason } = route.params;
  const { palette } = useTheme();

  return (
    <ScreenContainer contentStyle={{ justifyContent: 'center', flexGrow: 1 }}>
      <Card style={{ alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xxl }}>
        <View style={[styles.circle, { backgroundColor: palette.dangerSoft }]}>
          <AppIcon name="alert" size={44} color={palette.danger} />
        </View>
        <Text style={[typography.h1, { color: palette.textPrimary }]}>Payment Not Completed</Text>
        <Text style={[typography.body, { color: palette.textSecondary, textAlign: 'center' }]}>
          {reason}
        </Text>
        <Text style={[typography.micro, { color: palette.textMuted }]}>Order Reference: {orderId}</Text>

        <PrimaryButton
          label="Try Again"
          onPress={() => navigation.replace('SubscriptionPlans')}
          style={{ width: '100%', marginTop: spacing.sm }}
        />
        <PrimaryButton
          label="Back to Dashboard"
          variant="outline"
          onPress={() => navigation.reset({ index: 0, routes: [{ name: 'MainTabs' }] })}
          style={{ width: '100%' }}
        />
      </Card>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  circle: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
});
