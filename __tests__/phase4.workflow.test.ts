import { RideAssistNative } from '../src/android/RideAssistNative';

describe('Phase 4: Mobile Workflow & Platform Integration Boundary', () => {
  it('provides safe non-native fallbacks for Phase 4 bridge methods', async () => {
    expect(RideAssistNative.isAvailable()).toBe(false);
    await expect(RideAssistNative.openPartnerApp('com.ubercab.driver')).resolves.toBe(false);
    await expect(RideAssistNative.snoozeAlerts(15)).resolves.toBe(0);
    await expect(RideAssistNative.clearAlertSnooze()).resolves.toBe(false);
    await expect(RideAssistNative.getPlatformCapabilities()).resolves.toEqual([]);
    await expect(RideAssistNative.getInstalledPlatformStatuses()).resolves.toEqual([]);
    await expect(RideAssistNative.getDiagnosticExport()).resolves.toBeNull();
  });

  it('keeps unauthorized automatic acceptance disabled in mobile bridge', () => {
    const keys = Object.keys(RideAssistNative);
    expect(keys).not.toContain('simulateTap');
    expect(keys).not.toContain('autoAcceptRide');
  });
});
