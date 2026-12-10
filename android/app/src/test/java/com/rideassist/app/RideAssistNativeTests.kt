package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.Base64

class RideAssistNativeTests {
    @Test
    fun fareParserEnforcesAllThreeComparisonMethodsAndRejectsTraps() {
        assertEquals(350.0, RideAssistFareParser.extractFareInr("Uber", "Est. fare ₹350 • 8 km"))
        assertEquals(325.5, RideAssistFareParser.extractFareInr("Rapido", "Sector 45 • Rs. 325.50"))
        assertEquals(450.0, RideAssistFareParser.extractFareInr("Uber", "Surge +₹50 • Total ₹450"))
        assertEquals(1250.0, RideAssistFareParser.extractFareInr("inDrive", "1,250 rupees"))
        assertEquals(300.0, RideAssistFareParser.extractFareInr("Rapido", "Ride fare 300 rs."))

        // Audit-reported false positives & non-ride notifications
        assertNull(RideAssistFareParser.extractFareInr("Uber", "Drivers 500m away in Sector 45"))
        assertNull(RideAssistFareParser.extractFareInr("Promo", "Earn ₹500 bonus today"))
        assertNull(RideAssistFareParser.extractFareInr("Summary", "Today's earnings ₹1,200"))
        assertNull(RideAssistFareParser.extractFareInr("Rapido", "Festive offer 50% off"))
        assertNull(RideAssistFareParser.extractFareInr("Uber", "Total 5 trips"))
        assertNull(RideAssistFareParser.extractFareInr("Ola", "Fare -50"))
        assertNull(RideAssistFareParser.extractFareInr("inDrive", "-50 rupees"))
        assertNull(RideAssistFareParser.extractFareInr("Uber", "Trip completed • Payment received ₹420"))

        // Greater than or equal to (gte)
        assertFalse(RideAssistFareParser.isEligible(299.99, 300, "gte"))
        assertTrue(RideAssistFareParser.isEligible(300.0, 300, "gte"))
        assertTrue(RideAssistFareParser.isEligible(450.0, 300, "gte"))

        // Greater than (gt)
        assertFalse(RideAssistFareParser.isEligible(300.0, 300, "gt"))
        assertTrue(RideAssistFareParser.isEligible(300.5, 300, "gt"))

        // Equal to (eq)
        assertFalse(RideAssistFareParser.isEligible(299.0, 300, "eq"))
        assertTrue(RideAssistFareParser.isEligible(300.0, 300, "eq"))
        assertFalse(RideAssistFareParser.isEligible(301.0, 300, "eq"))
    }

    @Test
    fun routeMatcherHandlesForwardReversedPartialAndShortTokensHonestly() {
        val disabled = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = false,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = null
        )
        assertEquals(RouteMatchStatus.NOT_APPLICABLE, disabled.status)
        assertTrue(disabled.passes)

        val matched = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = "Bengaluru Majestic Bus Stand",
            dropInfo = "Electronic City Phase 1",
            rawText = "Bengaluru Majestic to Electronic City"
        )
        assertEquals(RouteMatchStatus.MATCHED, matched.status)
        assertTrue(matched.passes)

        // Arrow-separated raw text forward match
        val arrowForward = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = "New ride ₹450 • Bengaluru Majestic → Electronic City"
        )
        assertEquals(RouteMatchStatus.MATCHED, arrowForward.status)
        assertTrue(arrowForward.passes)

        // CRITICAL P0-4: Reversed route MUST NOT match
        val arrowReversed = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = "New ride ₹450 • Electronic City → Bengaluru Majestic"
        )
        assertEquals(RouteMatchStatus.MISMATCH, arrowReversed.status)
        assertFalse(arrowReversed.passes)

        val structuredReversed = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = "Electronic City",
            dropInfo = "Bengaluru Majestic",
            rawText = "Electronic City to Bengaluru Majestic"
        )
        assertEquals(RouteMatchStatus.MISMATCH, structuredReversed.status)
        assertFalse(structuredReversed.passes)

        // Partial route (pickup only, missing destination) must report unavailable, never false match
        val partialOnly = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = "Pickup: Bengaluru Majestic • Est. fare ₹420"
        )
        assertEquals(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, partialOnly.status)
        assertFalse(partialOnly.passes)

        // 2-character locality tokens like "MG Road" must not collide with "Airport Road"
        val mgMismatch = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "MG Road",
            toLocation = "Electronic City",
            pickupInfo = "Airport Road",
            dropInfo = "Electronic City",
            rawText = "Airport Road -> Electronic City"
        )
        assertEquals(RouteMatchStatus.MISMATCH, mgMismatch.status)
        assertFalse(mgMismatch.passes)

        val unavailable = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = null,
            dropInfo = null,
            rawText = "New ride ₹420 • 6 km"
        )
        assertEquals(RouteMatchStatus.ROUTE_INFO_UNAVAILABLE, unavailable.status)
        assertFalse(unavailable.passes)
    }

    @Test
    fun structuredPlatformParserNormalizesRideOpportunitiesAndRejectsPromos() {
        val tsMs = 1_750_000_000_000L
        // API 24-safe UTC ISO-8601 formatter
        assertEquals("1970-01-01T00:00:00.000Z", RideAssistFareParser.formatUtcIso8601(0L))
        assertEquals("2025-06-15T15:06:40.000Z", RideAssistFareParser.formatUtcIso8601(tsMs))

        val uberFull = RideAssistFareParser.parseNotification(
            packageName = "com.ubercab.driver",
            title = "Uber Driver • Est. fare ₹480",
            body = "Pickup: Bengaluru Majestic • Drop: Electronic City Phase 1",
            timestampMs = tsMs,
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City"
        )
        assertEquals("uber", uberFull.platformSlug)
        assertEquals(480.0, uberFull.detectedFareInr)
        assertEquals("Bengaluru Majestic", uberFull.pickupLocation)
        assertEquals("Electronic City Phase 1", uberFull.destinationLocation)
        assertEquals(ParsingStatus.PARSED_FULL, uberFull.parsingStatus)
        assertEquals(RouteMatchStatus.MATCHED, uberFull.routeMatchStatus)
        assertFalse(uberFull.notificationFormatVerified)

        val rapidoReversed = RideAssistFareParser.parseNotification(
            packageName = "com.rapido.rider",
            title = "Rapido Captain",
            body = "Electronic City -> Bengaluru Majestic • Rs. 360",
            timestampMs = tsMs,
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City"
        )
        assertEquals("rapido", rapidoReversed.platformSlug)
        assertEquals(360.0, rapidoReversed.detectedFareInr)
        assertEquals(RouteMatchStatus.MISMATCH, rapidoReversed.routeMatchStatus)

        val promo = RideAssistFareParser.parseNotification(
            packageName = "com.ubercab.driver",
            title = "Uber Driver",
            body = "Festive offer 50% off • Complete 5 trips for ₹500 bonus",
            timestampMs = tsMs
        )
        assertEquals(ParsingStatus.REJECTED_NON_RIDE, promo.parsingStatus)
        assertNull(promo.detectedFareInr)
    }

    @Test
    fun serverSignedAsymmetricEcdsaEntitlementLeaseVerifiesAndFailsClosed() {
        // Generate an ephemeral ECDSA P-256 keypair inside the JVM test (zero private keys in app code)
        val kpg = KeyPairGenerator.getInstance("EC")
        kpg.initialize(ECGenParameterSpec("secp256r1"))
        val serverKp = kpg.generateKeyPair()
        val attackerKp = kpg.generateKeyPair()

        val pinnedPubKeyB64 = Base64.getEncoder().encodeToString(serverKp.public.encoded)
        val nowMs = 1_750_000_000_000L
        val expiresMs = nowMs + 3_600_000L

        fun signCanonical(canonical: String, keyPair: java.security.KeyPair = serverKp): String {
            val signer = Signature.getInstance("SHA256withECDSA")
            signer.initSign(keyPair.private)
            signer.update(canonical.toByteArray(StandardCharsets.UTF_8))
            return Base64.getEncoder().encodeToString(signer.sign())
        }

        val canonical = RideAssistConfigStore.canonicalServerLeaseString(
            version = 2,
            leaseId = "lease-001",
            userId = "driver-uuid-A",
            subscriptionId = "sub-uuid-1",
            planCode = "monthly_199",
            status = "active",
            hasAccess = true,
            issuedAtMs = nowMs,
            serverNowMs = nowMs,
            expiresAtMs = expiresMs,
            remainingSeconds = 3600L,
            maxOfflineGraceSeconds = 1800L
        )
        val validSig = signCanonical(canonical)

        val validSnap = EntitlementSnapshot(
            version = 2,
            algorithm = "ES256",
            leaseId = "lease-001",
            userId = "driver-uuid-A",
            subscriptionId = "sub-uuid-1",
            hasAccess = true,
            issuedAtMs = nowMs,
            serverNowMs = nowMs,
            expiresAtMs = expiresMs,
            issuedElapsedMs = 10_000L,
            remainingSeconds = 3600L,
            maxOfflineGraceSeconds = 1800L,
            bootCount = 5,
            planCode = "monthly_199",
            status = "active",
            serverSignature = validSig,
            localIntegrityTag = "local_tag_ok"
        )

        val realEcdsaVerifier: (String, String) -> Boolean = { payload, sig ->
            RideAssistSecureKeyManager.verifyServerLeaseSignature(payload, sig, pinnedPubKeyB64)
        }
        val localVerifier: (String, String) -> Boolean = { _, tag -> tag == "local_tag_ok" }

        // 1. Valid server-signed lease for matching user passes
        assertTrue(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-A", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )

        // 2. Different account lease MUST be rejected
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-B", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )

        // 3. Tampered remainingSeconds or status invalidates ECDSA signature
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap.copy(remainingSeconds = 99_999L), "driver-uuid-A", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )

        // 4. Lease signed by an attacker's private key MUST be rejected
        val forgedSig = signCanonical(canonical, attackerKp)
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap.copy(serverSignature = forgedSig), "driver-uuid-A", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )

        // 5. Missing/empty pinned public key fails closed
        assertFalse(
            RideAssistSecureKeyManager.verifyServerLeaseSignature(canonical, validSig, "")
        )

        // 6. Reboot (bootCount changed), clock anomaly, offline grace exceeded, local tag tampered all rejected
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-A", 70_000L, 6, realEcdsaVerifier, localVerifier
            )
        )
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-A", 5_000L, 5, realEcdsaVerifier, localVerifier
            )
        )
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap, "driver-uuid-A", 10_000L + 1_900_000L, 5, realEcdsaVerifier, localVerifier
            )
        )
        assertFalse(
            RideAssistConfigStore.evaluateEntitlementSnapshot(
                validSnap.copy(localIntegrityTag = "tampered"), "driver-uuid-A", 70_000L, 5, realEcdsaVerifier, localVerifier
            )
        )
    }
}
