import React, { useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../navigation/types';
import { Card, InfoBanner, PrimaryButton, ScreenContainer, ScreenHeader } from '../../components/UIKit';
import { useTheme } from '../../context/ThemeContext';
import { useAppStore } from '../../store/useAppStore';
import { getApiBaseUrl, setApiBaseUrl } from '../../services/api';
import { ThemeMode } from '../../types';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Settings'>;

export const SettingsScreen: React.FC<Props> = ({ navigation }) => {
  const { palette, themeMode, setThemeMode } = useTheme();
  const preferences = useAppStore((s) => s.preferences);
  const updatePreferences = useAppStore((s) => s.updatePreferences);

  const [apiUrl, setApiUrl] = useState(getApiBaseUrl());
  const [savedUrl, setSavedUrl] = useState(false);

  const handleSaveApi = async () => {
    if (!apiUrl.trim().startsWith('http')) return;
    await setApiBaseUrl(apiUrl.trim());
    setSavedUrl(true);
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Settings"
        subtitle="Appearance, alert behavior & backend endpoint"
        onBack={() => navigation.goBack()}
      />

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Theme Appearance</Text>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          {(['light', 'dark', 'system'] as ThemeMode[]).map((mode) => {
            const active = themeMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                onPress={async () => {
                  await setThemeMode(mode);
                  await updatePreferences({ themeMode: mode }).catch(() => undefined);
                }}
                style={[
                  styles.modeChip,
                  {
                    backgroundColor: active ? palette.primary : palette.background,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={[typography.caption, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                  {mode.toUpperCase()}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Eligible-Ride Alerts</Text>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Sound Alerts</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Play notification chime for eligible fares
            </Text>
          </View>
          <Switch
            value={preferences.soundAlertsEnabled}
            onValueChange={(v) => updatePreferences({ soundAlertsEnabled: v })}
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
          />
        </View>
        <View style={[styles.switchRow, { borderTopWidth: 1, borderTopColor: palette.divider, paddingTop: spacing.md }]}>
          <View style={{ flex: 1 }}>
            <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>Vibration Alerts</Text>
            <Text style={[typography.caption, { color: palette.textMuted }]}>
              Vibrate when an eligible opportunity arrives
            </Text>
          </View>
          <Switch
            value={preferences.vibrationAlertsEnabled}
            onValueChange={(v) => updatePreferences({ vibrationAlertsEnabled: v })}
            trackColor={{ false: palette.border, true: palette.accentGreen }}
            thumbColor="#FFFFFF"
          />
        </View>
      </Card>

      {typeof __DEV__ !== 'undefined' && __DEV__ ? (
        <Card style={{ gap: spacing.md }}>
          <Text style={[typography.h3, { color: palette.textPrimary }]}>API Server Endpoint (Dev Only)</Text>
          <Text style={[typography.caption, { color: palette.textMuted }]}>
            Android emulator default is http://10.0.2.2:4000/api/v1. Release builds always enforce HTTPS.
          </Text>
          <TextInput
            value={apiUrl}
            onChangeText={(t) => {
              setApiUrl(t);
              setSavedUrl(false);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.input,
              { backgroundColor: palette.background, borderColor: palette.border, color: palette.textPrimary },
            ]}
          />
          <PrimaryButton label="Save Server Endpoint" variant="outline" onPress={handleSaveApi} />
          {savedUrl ? (
            <InfoBanner
              title="Endpoint Saved"
              description={`API requests will now target ${apiUrl}`}
              tone="success"
            />
          ) : null}
        </Card>
      ) : null}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  modeChip: { flex: 1, paddingVertical: 11, borderRadius: radius.md, borderWidth: 1, alignItems: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  input: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: 11, fontSize: 13 },
});
