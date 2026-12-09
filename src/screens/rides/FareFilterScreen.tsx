import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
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
import { PRESET_MINIMUM_FARES } from '../../constants/config';
import { formatInr, isFareEligible } from '../../utils/fareFilter';
import { radius, spacing, typography } from '../../theme/theme';

type Props = NativeStackScreenProps<RootStackParamList, 'FareFilter'>;

export const FareFilterScreen: React.FC<Props> = ({ navigation }) => {
  const { palette } = useTheme();
  const preferences = useAppStore((s) => s.preferences);
  const updateMinimumFare = useAppStore((s) => s.updateMinimumFare);

  const [selected, setSelected] = useState<number>(preferences.minimumFareInr);
  const [customInput, setCustomInput] = useState<string>(String(preferences.minimumFareInr));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickPreset = (amt: number) => {
    setSelected(amt);
    setCustomInput(String(amt));
    setSaved(false);
    setError(null);
  };

  const handleSave = async () => {
    const val = Number(customInput);
    if (!Number.isFinite(val) || val < 20 || val > 50000) {
      setError('Enter a minimum fare between ₹20 and ₹50,000.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateMinimumFare(Math.round(val));
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save minimum fare.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenContainer>
      <ScreenHeader
        title="Ride Fare Filter"
        subtitle="Set your minimum fare threshold"
        onBack={() => navigation.goBack()}
      />

      <Card darkNavy style={{ alignItems: 'center', paddingVertical: spacing.xxl, gap: 6 }}>
        <Text style={[typography.caption, { color: '#93C5FD' }]}>ACTIVE MINIMUM FARE</Text>
        <Text style={styles.bigAmount}>{formatInr(selected)}</Text>
        <Text style={[typography.caption, { color: '#CBD5E1' }]}>
          Alerts trigger only for fares ≥ {formatInr(selected)}
        </Text>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Quick Presets</Text>
        <View style={styles.grid}>
          {PRESET_MINIMUM_FARES.map((amt) => {
            const active = selected === amt;
            return (
              <TouchableOpacity
                key={amt}
                onPress={() => pickPreset(amt)}
                style={[
                  styles.presetBtn,
                  {
                    backgroundColor: active ? palette.primary : palette.background,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={[typography.bodyMedium, { color: active ? '#FFFFFF' : palette.textPrimary }]}>
                  ₹{amt}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Card>

      <Card style={{ gap: spacing.md }}>
        <Text style={[typography.h3, { color: palette.textPrimary }]}>Custom Amount (₹)</Text>
        <View style={[styles.inputRow, { backgroundColor: palette.background, borderColor: palette.border }]}>
          <Text style={[typography.h2, { color: palette.primary, paddingLeft: spacing.md }]}>₹</Text>
          <TextInput
            value={customInput}
            onChangeText={(t) => {
              const digits = t.replace(/\D/g, '').slice(0, 5);
              setCustomInput(digits);
              const n = Number(digits);
              if (Number.isFinite(n)) setSelected(n);
              setSaved(false);
              setError(null);
            }}
            keyboardType="number-pad"
            placeholder="300"
            placeholderTextColor={palette.textMuted}
            style={[styles.input, { color: palette.textPrimary }]}
          />
        </View>

        {error ? <Text style={[typography.caption, { color: palette.danger }]}>{error}</Text> : null}

        <PrimaryButton
          label={`Save Minimum Fare (${formatInr(selected)})`}
          loading={saving}
          onPress={handleSave}
        />

        {saved ? (
          <InfoBanner
            title="Minimum Fare Saved"
            description={`Synced to server and Android companion overlay: ≥ ${formatInr(selected)}.`}
            tone="success"
          />
        ) : null}
      </Card>

      <Card style={{ gap: spacing.xs }}>
        <Text style={[typography.h3, { color: palette.textPrimary, marginBottom: 4 }]}>
          Threshold Preview
        </Text>
        {[150, 250, 299, 300, 450].map((sample) => {
          const ok = isFareEligible(sample, selected);
          return (
            <View key={sample} style={[styles.previewRow, { borderTopColor: palette.divider }]}>
              <Text style={[typography.bodyMedium, { color: palette.textPrimary }]}>₹{sample} Ride</Text>
              <Badge label={ok ? 'ELIGIBLE' : 'REJECT'} tone={ok ? 'success' : 'neutral'} />
            </View>
          );
        })}
      </Card>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  bigAmount: { color: '#FFFFFF', fontSize: 44, fontWeight: '800', letterSpacing: -1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  presetBtn: { width: '23%', paddingVertical: 13, borderRadius: radius.md, borderWidth: 1.5, alignItems: 'center' },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderRadius: radius.md },
  input: { flex: 1, fontSize: 20, fontWeight: '700', paddingHorizontal: spacing.md, paddingVertical: 12 },
  previewRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderTopWidth: 1 },
});
