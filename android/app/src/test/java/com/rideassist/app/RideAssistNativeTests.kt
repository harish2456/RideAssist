package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RideAssistNativeTests {
    @Test
    fun fareParserEnforcesAllThreeComparisonMethodsAndRejectsTraps() {
        assertEquals(350.0, RideAssistFareParser.extractFareInr("Uber", "Est. fare ₹350 • 8 km"))
        assertEquals(325.5, RideAssistFareParser.extractFareInr("Rapido", "Sector 45 • Rs. 325.50"))
        assertEquals(450.0, RideAssistFareParser.extractFareInr("Uber", "Surge +₹50 • Total ₹450"))
        assertEquals(1250.0, RideAssistFareParser.extractFareInr("inDrive", "1,250 rupees"))

        assertNull(RideAssistFareParser.extractFareInr("Uber", "Drivers 500m away in Sector 45"))
        assertNull(RideAssistFareParser.extractFareInr("Promo", "Earn ₹500 bonus today"))
        assertNull(RideAssistFareParser.extractFareInr("Summary", "Today's earnings ₹1,200"))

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
    fun routeMatcherHandlesDisabledMatchedMismatchAndUnavailableInfoHonestly() {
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

        val mismatch = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = true,
            fromLocation = "Bengaluru Majestic",
            toLocation = "Electronic City",
            pickupInfo = "Indiranagar",
            dropInfo = "Whitefield",
            rawText = "Indiranagar to Whitefield"
        )
        assertEquals(RouteMatchStatus.MISMATCH, mismatch.status)
        assertFalse(mismatch.passes)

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
    fun monotonicEntitlementRejectsTamperingRebootAndExpiredGrace() {
        val validSnap = EntitlementSnapshot(
            hasAccess = true,
            issuedElapsedMs = 10_000L,
            remainingSeconds = 3600L,
            maxOfflineGraceSeconds = 1800L,
            bootCount = 5,
            planCode = "monthly_199",
            status = "active",
            signature = "valid_sig"
        )
        val verifier: (String, String) -> Boolean = { _, sig -> sig == "valid_sig" }

        assertTrue(RideAssistConfigStore.evaluateEntitlementSnapshot(validSnap, 70_000L, 5, verifier))
        assertFalse(RideAssistConfigStore.evaluateEntitlementSnapshot(validSnap, 70_000L, 6, verifier)) // reboot
        assertFalse(RideAssistConfigStore.evaluateEntitlementSnapshot(validSnap, 5_000L, 5, verifier)) // clock anomaly
        assertFalse(RideAssistConfigStore.evaluateEntitlementSnapshot(validSnap, 10_000L + 1900_000L, 5, verifier)) // grace exceeded
        assertFalse(RideAssistConfigStore.evaluateEntitlementSnapshot(validSnap.copy(signature = "tampered"), 70_000L, 5, verifier))
    }
}
