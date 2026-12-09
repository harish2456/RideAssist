import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { AppIcon } from './AppIcon';

interface AssistantPowerButtonProps {
  active: boolean;
  loading?: boolean;
  onPress: () => void;
  minimumFareInr: number;
}

export const AssistantPowerButton: React.FC<AssistantPowerButtonProps> = ({
  active,
  loading,
  onPress,
  minimumFareInr,
}) => {
  const { palette } = useTheme();
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (active) {
      const loop = Animated.loop(
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1500,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        })
      );
      loop.start();
      return () => loop.stop();
    } else {
      pulseAnim.setValue(0);
      return undefined;
    }
  }, [active, pulseAnim]);

  const pulseScale = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.28],
  });
  const pulseOpacity = pulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 0],
  });

  const buttonBg = active ? palette.accentGreen : '#64748B';
  const outerRingBg = active ? 'rgba(16, 185, 129, 0.22)' : 'rgba(100, 116, 139, 0.15)';

  return (
    <View style={styles.wrapper}>
      <View style={styles.circleHost}>
        {active ? (
          <Animated.View
            style={[
              styles.pulseRing,
              {
                backgroundColor: palette.accentGreen,
                transform: [{ scale: pulseScale }],
                opacity: pulseOpacity,
              },
            ]}
          />
        ) : null}
        <View style={[styles.staticHalo, { backgroundColor: outerRingBg }]}>
          <Animated.View style={{ transform: [{ scale: pressScale }] }}>
            <Pressable
              onPress={onPress}
              disabled={loading}
              onPressIn={() => {
                Animated.spring(pressScale, { toValue: 0.95, useNativeDriver: true }).start();
              }}
              onPressOut={() => {
                Animated.spring(pressScale, { toValue: 1, useNativeDriver: true }).start();
              }}
              style={[
                styles.coreButton,
                {
                  backgroundColor: buttonBg,
                  shadowColor: active ? palette.accentGreen : '#0B1A33',
                },
              ]}
              accessibilityRole="switch"
              accessibilityState={{ checked: active }}
              accessibilityLabel={
                active ? 'Assistant active, tap to turn off' : 'Assistant off, tap to activate'
              }
            >
              {loading ? (
                <ActivityIndicator color="#FFFFFF" size="large" />
              ) : (
                <>
                  <AppIcon name="power" size={44} color="#FFFFFF" strokeWidth={2.4} />
                  <Text style={styles.statusLabel}>
                    {active ? 'ASSISTANT ACTIVE' : 'ASSISTANT OFF'}
                  </Text>
                  <Text style={styles.subLabel}>
                    {active ? `Min Fare ₹${minimumFareInr}` : 'Tap to Activate'}
                  </Text>
                </>
              )}
            </Pressable>
          </Animated.View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: { alignItems: 'center', justifyContent: 'center', paddingVertical: 14 },
  circleHost: { width: 210, height: 210, alignItems: 'center', justifyContent: 'center' },
  pulseRing: { position: 'absolute', width: 174, height: 174, borderRadius: 87 },
  staticHalo: {
    width: 196,
    height: 196,
    borderRadius: 98,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coreButton: {
    width: 168,
    height: 168,
    borderRadius: 84,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 10,
  },
  statusLabel: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginTop: 10,
    textAlign: 'center',
  },
  subLabel: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 3,
  },
});
