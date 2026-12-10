package com.rideassist.app

/**
 * Explicit Authorized Partner Dispatch Boundary (Android layer).
 *
 * STRICT POLICY & ARCHITECTURAL SEPARATION:
 * - NotificationListenerService and WindowManager overlays are strictly READ-ONLY companion
 *   detection and alerting tools. They NEVER use AccessibilityService, screen scraping, or
 *   simulated clicks/gestures to accept rides inside third-party apps.
 * - Any future automatic ride acceptance MUST be implemented via an explicitly authorized
 *   official partner dispatch API or certified ONDC Mobility BPP backend integration.
 */
enum class DispatchIntegrationMode(val wireValue: String) {
    NOTIFICATION_COMPANION_ONLY("notification_companion_only"),
    OFFICIAL_PARTNER_API("official_partner_api"),
    ONDC_BECKN_BPP("ondc_beckn_bpp")
}

data class AuthorizedAcceptanceResult(
    val accepted: Boolean = false,
    val authorized: Boolean = false,
    val mode: DispatchIntegrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY,
    val code: String = "AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE",
    val message: String
)

interface AuthorizedPlatformDispatchAdapter {
    val platformSlug: String
    val mode: DispatchIntegrationMode
    val supportsAuthorizedAcceptance: Boolean

    fun requestAuthorizedAcceptance(externalOfferId: String): AuthorizedAcceptanceResult
}

object AuthorizedPlatformBoundary {
    private val supportedSlugs = setOf("uber", "rapido", "ola", "namma_yatri", "indrive", "porter")

    fun adapterFor(platformSlug: String): AuthorizedPlatformDispatchAdapter {
        val normalized = platformSlug.trim().lowercase()
        val slug = if (supportedSlugs.contains(normalized)) normalized else "unknown"
        return object : AuthorizedPlatformDispatchAdapter {
            override val platformSlug: String = slug
            override val mode: DispatchIntegrationMode = DispatchIntegrationMode.NOTIFICATION_COMPANION_ONLY
            override val supportsAuthorizedAcceptance: Boolean = false

            override fun requestAuthorizedAcceptance(externalOfferId: String): AuthorizedAcceptanceResult {
                return AuthorizedAcceptanceResult(
                    accepted = false,
                    authorized = false,
                    mode = mode,
                    code = "AUTHORIZED_PARTNER_INTEGRATION_UNAVAILABLE",
                    message = "Platform '$slug' has no authorized third-party acceptance integration. Review and accept manually in the partner app."
                )
            }
        }
    }
}
