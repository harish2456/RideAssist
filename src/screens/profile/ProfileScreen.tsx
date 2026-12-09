import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import {
  Badge,
  Card,
  ConfirmDialog,
  PrimaryButton,
  ScreenContainer,
  ScreenHeader,
} from '../../components/UIKit';
import { AppIcon, IconName } from '../../components/AppIcon';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { spacing, typography } from '../../theme/theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

export const ProfileScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const { palette } = useTheme();
  const user = useAppStore((s) => s.user);
  const subscription = useAppStore((s) => s.subscription);
  const preferences = useAppStore((s) => s.preferences);
  const logout = useAppStore((s) => s.logout);

  const [resetDialog, setResetDialog] = useState(false);

  const menuItems: Array<{ icon: IconName; label: string; sub?: string; onPress: () => void }> = [
    {
      icon: 'user',
      label: 'Edit Driver Profile',
      sub: `${user?.profile?.city ?? 'City not set'} • ${user?.profile?.vehicleType ?? 'Vehicle'}`,
      onPress: () => navigation.navigate('DriverProfileSetup', { isEditing: true }),
    },
    {
      icon: 'filter',
      label: 'Minimum Fare Settings',
      sub: `Current threshold: ₹${preferences.minimumFareInr}`,
      onPress: () => navigation.navigate('FareFilter'),
    },
    {
      icon: 'layers',
      label: 'Floating Overlay Assistant',
      sub: 'Android overlay permission & controls',
      onPress: () => navigation.navigate('FloatingAssistant'),
    },
    {
      icon: 'crown',
      label: 'Subscription Details',
      sub: subscription?.planName ?? 'View Plans',
      onPress: () => navigation.navigate('SubscriptionPlans'),
    },
    {
      icon: 'credit-card',
      label: 'Payment History',
      sub: 'Razorpay receipts & refunds',
      onPress: () => navigation.navigate('PaymentHistory'),
    },
    {
      icon: 'settings',
      label: 'App Settings',
      sub: 'Theme, alerts & server endpoint',
      onPress: () => navigation.navigate('Settings'),
    },
    {
      icon: 'help',
      label: 'Help & Support',
      sub: 'Raise tickets & view admin replies',
      onPress: () => navigation.navigate('HelpSupport'),
    },
    {
      icon: 'shield',
      label: 'Privacy Policy',
      onPress: () => navigation.navigate('PrivacyPolicy'),
    },
    {
      icon: 'file-text',
      label: 'Terms & Conditions',
      onPress: () => navigation.navigate('TermsConditions'),
    },
  ];

  const handleConfirmReset = async () => {
    setResetDialog(false);
    await logout();
  };

  return (
    <ScreenContainer>
      <ScreenHeader title="Driver Profile" subtitle="Account, preferences & legal" />

      <Card darkNavy style={{ gap: spacing.xs }}>
        <View style={styles.rowBetween}>
          <Text style={[typography.h2, { color: '#FFFFFF' }]}>
            {user?.profile?.fullName ?? 'RideAssist Driver'}
          </Text>
          <Badge
            label={(subscription?.status ?? 'TRIAL').toUpperCase()}
            tone={subscription?.hasAccess ? 'success' : 'danger'}
          />
        </View>
        <Text style={[typography.body, { color: '#93C5FD' }]}>{user?.phoneNumber ?? ''}</Text>
        {user?.profile?.vehicleNumber ? (
          <Text style={[typography.caption, { color: '#CBD5E1' }]}>
            Vehicle: {user.profile.vehicleNumber}
          </Text>
        ) : null}
      </Card>

      <Card style={{ paddingVertical: spacing.xs, paddingHorizontal: spacing.md }}>
        {menuItems.map((item, idx) => (
          <TouchableOpacity
            key={item.label}
            onPress={item.onPress}
            style={[
              styles.menuRow,
              idx > 0 ? { borderTopWidth: 1, borderTopColor: palette.divider } : undefined,
            ]}
          >
            <View style={[styles.iconBox, { backgroundColor: palette.primaryLight }]}>
              <AppIcon name={item.icon} size={18} color={palette.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>{item.label}</Text>
              {item.sub ? (
                <Text style={[typography.micro, { color: palette.textMuted }]}>{item.sub}</Text>
              ) : null}
            </View>
            <AppIcon name="chevron-right" size={18} color={palette.textMuted} />
          </TouchableOpacity>
        ))}
      </Card>

      <View style={{ gap: spacing.sm }}>
        <PrimaryButton
          label="Reset Assistant Preferences"
          variant="outline"
          icon="settings"
          onPress={() => setResetDialog(true)}
        />
      </View>

      <ConfirmDialog
        visible={resetDialog}
        title="Reset Local Preferences?"
        message="This stops the Floating Assistant and resets your local fare filter settings to defaults."
        confirmLabel="Reset"
        onConfirm={handleConfirmReset}
        onCancel={() => setResetDialog(false)}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: 13 },
  iconBox: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
