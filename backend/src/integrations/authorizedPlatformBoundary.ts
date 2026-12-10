/**
 * RideAssist Authorized Partner Dispatch Integration Boundary.
 *
 * STRICT ARCHITECTURAL SEPARATION:
 * - Notification-based ride detection & companion alerting (Android NotificationListenerService
 *   + Floating Window overlay) are strictly READ-ONLY alerting features.
 * - Automatic ride acceptance is NOT implemented for closed platforms (Uber, Rapido, Ola,
 *   Porter, inDrive) because no authorized public dispatch-acceptance APIs exist and
 *   UI/Accessibility auto-clicking violates Google Play and platform Terms of Service.
 * - Any future automatic or one-click API acceptance MUST implement this interface using
 *   explicitly authorized official partner APIs (OAuth2/mTLS) or certified ONDC Mobility
 *   Beckn Provider Platform (BPP) protocols.
 */

export type SupportedPlatformSlug =
  | 'uber'
  | 'rapido'
  | 'ola'
  | 'namma_yatri'
  | 'indrive'
  | 'porter';

export type DispatchIntegrationMode =
  | 'notification_companion_only'
  | 'official_partner_api'
  | 'ondc_beckn_bpp';

export interface AuthorizedRideAcceptanceRequest {
  driverUserId: string;
  platformSlug: SupportedPlatformSlug;
  externalOfferId: string;
  detectedFarePaise: number;
  appliedMinimumFarePaise: number;
}

export interface AuthorizedRideAcceptanceResult {
  accepted: false;
  authorized: false;
  mode: DispatchIntegrationMode;
  code: 'AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE';
  message: string;
}

export interface AuthorizedPlatformDispatchAdapter {
  readonly platformSlug: SupportedPlatformSlug;
  readonly mode: DispatchIntegrationMode;
  readonly supportsAuthorizedAcceptance: boolean;
  acceptRideOffer(
    request: AuthorizedRideAcceptanceRequest
  ): Promise<AuthorizedRideAcceptanceResult>;
}

class CompanionOnlyPlatformBoundary implements AuthorizedPlatformDispatchAdapter {
  public readonly mode: DispatchIntegrationMode = 'notification_companion_only';
  public readonly supportsAuthorizedAcceptance = false;

  constructor(public readonly platformSlug: SupportedPlatformSlug) {}

  async acceptRideOffer(
    _request: AuthorizedRideAcceptanceRequest
  ): Promise<AuthorizedRideAcceptanceResult> {
    return {
      accepted: false,
      authorized: false,
      mode: this.mode,
      code: 'AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE',
      message: `Platform '${this.platformSlug}' has no authorized third-party ride-acceptance API integrated. RideAssist delivers companion alerts only; the driver must review and accept manually in the partner app.`,
    };
  }
}

const ADAPTER_REGISTRY: Record<SupportedPlatformSlug, AuthorizedPlatformDispatchAdapter> = {
  uber: new CompanionOnlyPlatformBoundary('uber'),
  rapido: new CompanionOnlyPlatformBoundary('rapido'),
  ola: new CompanionOnlyPlatformBoundary('ola'),
  namma_yatri: new CompanionOnlyPlatformBoundary('namma_yatri'),
  indrive: new CompanionOnlyPlatformBoundary('indrive'),
  porter: new CompanionOnlyPlatformBoundary('porter'),
};

export function getAuthorizedPlatformAdapter(
  platformSlug: SupportedPlatformSlug
): AuthorizedPlatformDispatchAdapter {
  return ADAPTER_REGISTRY[platformSlug];
}
