package com.rideassist.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RideAssistNativeTests {
    @Test
    fun fareParserEnforcesThresholdsAndRejectsTraps() {
        assertEquals(350.0, RideAssistFareParser.extractFareInr("Uber", "Est. fare ₹350 • 8 km"))
        assertEquals(325.5, RideAssistFareParser.extractFareInr("Rapido", "Sector 45 • Rs. 325.50"))
        assertEquals(450.0, RideAssistFareParser.extractFareInr("Uber", "Surge +₹50 • Total ₹450"))
        assertEquals(1250.0, RideAssistFareParser.extractFareInr("inDrive", "1,250 rupees"))

        assertNull(RideAssistFareParser.extractFareInr("Uber", "Drivers 500m away in Sector 45"))
        assertNull(RideAssistFareParser.extractFareInr("Promo", "Earn ₹500 bonus today"))
        assertNull(RideAssistFareParser.extractFareInr("Summary", "Today's earnings ₹1,200"))

        assertFalse(RideAssistFareParser.isEligible(299.99, 300))
        assertTrue(RideAssistFareParser.isEligible(300.0, 300))
        assertTrue(RideAssistFareParser.isEligible(450.0, 300))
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
