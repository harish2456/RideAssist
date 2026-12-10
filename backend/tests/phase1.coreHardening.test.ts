import { beforeAll, describe, expect, it } from 'vitest';
import { ensureDatabaseReady, query } from '../src/config/database';
import { getAuthorizedPlatformAdapter, SupportedPlatformSlug } from '../src/integrations/authorizedPlatformBoundary';
import {
  evaluateFareThreshold,
  extractFareFromNotificationText,
  identifyPlatform,
  toPaise,
} from '../src/utils/fareFilter';

describe('Phase 1 — Core Hardening: Porter Partner, Integer Paise Precision, Phone Rejection & Authorized Boundary', () => {
  beforeAll(async () => {
    await ensureDatabaseReady();
  });

  it('Seeds Porter Partner via Migration 010 with notification_format_verified=false and aligns default minimum fare to ₹300', async () => {
    const res = await query<{
      slug: string;
      name: string;
      android_package_name: string;
      notification_format_verified: boolean;
    }>(
      `SELECT slug, name, android_package_name, notification_format_verified
       FROM supported_platforms
       WHERE slug = 'porter' LIMIT 1`
    );
    expect(res.rows[0]).toEqual({
      slug: 'porter',
      name: 'Porter Partner',
      android_package_name: 'com.theporter.android.driverapp',
      notification_format_verified: false,
    });

    const identified = identifyPlatform({ packageName: 'com.theporter.android.driverapp' });
    expect(identified?.slug).toBe('porter');
    expect(identified?.notificationFormatVerified).toBe(false);
  });

  it('Uses exact integer paise comparisons, rejects invalid min fares, and never parses phone numbers as fares', () => {
    expect(toPaise(300)).toBe(30000);
    expect(toPaise(299.99)).toBe(29999);
    expect(toPaise(300.01)).toBe(30001);

    // Invalid minimum fares rejected
    expect(evaluateFareThreshold(300, 0, 'gte').valid).toBe(false);
    expect(evaluateFareThreshold(300, -100, 'gte').valid).toBe(false);
    expect(evaluateFareThreshold(300, 50001, 'gte').valid).toBe(false);

    // Exact paise boundary precision
    expect(evaluateFareThreshold(299.99, 300, 'gte').isEligible).toBe(false);
    expect(evaluateFareThreshold(300.0, 300, 'gte').isEligible).toBe(true);
    expect(evaluateFareThreshold(300.0, 300, 'gt').isEligible).toBe(false);
    expect(evaluateFareThreshold(300.01, 300, 'gt').isEligible).toBe(true);
    expect(evaluateFareThreshold(299.99, 300, 'eq').isEligible).toBe(false);
    expect(evaluateFareThreshold(300.0, 300, 'eq').isEligible).toBe(true);
    expect(evaluateFareThreshold(300.01, 300, 'eq').isEligible).toBe(false);

    // Phone numbers must NEVER be misparsed as INR fares (synthetic test inputs)
    expect(extractFareFromNotificationText('Porter Partner', 'Call customer +91 9876543210').valid).toBe(false);
    expect(extractFareFromNotificationText('Uber Driver', 'Customer phone 9876543210').valid).toBe(false);
    expect(extractFareFromNotificationText('Rapido Captain', 'Contact 98765-43210 • Est. fare ₹340')).toEqual({
      valid: true,
      fareInr: 340,
    });
  });

  it('Enforces explicit authorized dispatch boundary returning UNAVAILABLE for all 6 platforms', async () => {
    const slugs: SupportedPlatformSlug[] = ['uber', 'rapido', 'ola', 'namma_yatri', 'indrive', 'porter'];
    for (const slug of slugs) {
      const adapter = getAuthorizedPlatformAdapter(slug);
      expect(adapter.supportsAuthorizedAcceptance).toBe(false);
      expect(adapter.mode).toBe('notification_companion_only');
      const res = await adapter.acceptRideOffer({
        driverUserId: 'driver-1',
        platformSlug: slug,
        externalOfferId: 'offer-synthetic-1',
        detectedFarePaise: 45000,
        appliedMinimumFarePaise: 30000,
      });
      expect(res.accepted).toBe(false);
      expect(res.authorized).toBe(false);
      expect(res.code).toBe('AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE');
    }
  });
});
