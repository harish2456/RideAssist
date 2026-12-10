package com.rideassist.app

import android.content.Context
import android.os.SystemClock
import android.provider.Settings

data class EntitlementSnapshot(
    val hasAccess: Boolean,
    val issuedElapsedMs: Long,
    val remainingSeconds: Long,
    val maxOfflineGraceSeconds: Long,
    val bootCount: Int,
    val planCode: String,
    val status: String,
    val signature: String
)

data class PendingPaymentResult(
    val orderId: String,
    val paymentId: String,
    val signature: String,
    val savedAtMs: Long
)

object RideAssistConfigStore {
    private const val PREFS = "rideassist_companion_config"
    private const val KEY_MIN_FARE = "minimum_fare_inr"
    private const val KEY_COMPARISON_METHOD = "fare_comparison_method"
    private const val KEY_NOTIFICATION_DELAY = "notification_delay_seconds"
    private const val KEY_LOCATION_FILTER_ENABLED = "location_filter_enabled"
    private const val KEY_FROM_LOCATION = "from_location"
    private const val KEY_TO_LOCATION = "to_location"
    private const val KEY_FILTER_CONFIGURED = "filter_configured"
    private const val KEY_ASSISTANT_ACTIVE = "assistant_active"
    private const val KEY_FLOATING_ENABLED = "floating_overlay_enabled"
    private const val KEY_ENABLED_PACKAGES = "enabled_packages"
    private const val KEY_SOUND_ENABLED = "sound_alerts_enabled"
    private const val KEY_VIBRATION_ENABLED = "vibration_alerts_enabled"

    private const val KEY_ENT_ACCESS = "ent_has_access"
    private const val KEY_ENT_ISSUED_ELAPSED = "ent_issued_elapsed_ms"
    private const val KEY_ENT_REMAINING = "ent_remaining_sec"
    private const val KEY_ENT_GRACE = "ent_grace_sec"
    private const val KEY_ENT_BOOT_COUNT = "ent_boot_count"
    private const val KEY_ENT_PLAN = "ent_plan_code"
    private const val KEY_ENT_STATUS = "ent_status"
    private const val KEY_ENT_SIG = "ent_sig"

    private const val KEY_PEND_ORDER = "pend_pay_order_id"
    private const val KEY_PEND_PAY = "pend_pay_payment_id"
    private const val KEY_PEND_SIG = "pend_pay_sig"
    private const val KEY_PEND_TS = "pend_pay_ts"
    private const val PENDING_PAYMENT_TTL_MS = 15 * 60 * 1000L

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun getMinimumFare(context: Context): Int = prefs(context).getInt(KEY_MIN_FARE, 300)
    fun getComparisonMethod(context: Context): String = prefs(context).getString(KEY_COMPARISON_METHOD, "gte") ?: "gte"
    fun getNotificationDelaySeconds(context: Context): Int =
        prefs(context).getInt(KEY_NOTIFICATION_DELAY, 1).coerceIn(1, 5)
    fun isLocationFilterEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_LOCATION_FILTER_ENABLED, false)
    fun getFromLocation(context: Context): String? = prefs(context).getString(KEY_FROM_LOCATION, null)
    fun getToLocation(context: Context): String? = prefs(context).getString(KEY_TO_LOCATION, null)
    fun isFilterConfigured(context: Context): Boolean = prefs(context).getBoolean(KEY_FILTER_CONFIGURED, false)
    fun isAssistantActive(context: Context): Boolean = prefs(context).getBoolean(KEY_ASSISTANT_ACTIVE, false)
    fun isFloatingEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_FLOATING_ENABLED, false)
    fun isSoundEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_SOUND_ENABLED, true)
    fun isVibrationEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_VIBRATION_ENABLED, true)

    fun getEnabledPackages(context: Context): Set<String> {
        return prefs(context).getStringSet(
            KEY_ENABLED_PACKAGES,
            setOf("com.ubercab.driver", "com.rapido.rider", "in.juspay.nammayatripartner")
        ) ?: emptySet()
    }

    fun saveConfig(
        context: Context,
        minimumFareInr: Int,
        fareComparisonMethod: String,
        notificationDelaySeconds: Int,
        locationFilterEnabled: Boolean,
        fromLocation: String?,
        toLocation: String?,
        filterConfigured: Boolean,
        assistantActive: Boolean,
        floatingOverlayEnabled: Boolean,
        enabledPackages: Set<String>,
        soundAlertsEnabled: Boolean,
        vibrationAlertsEnabled: Boolean
    ) {
        prefs(context).edit()
            .putInt(KEY_MIN_FARE, minimumFareInr)
            .putString(KEY_COMPARISON_METHOD, fareComparisonMethod)
            .putInt(KEY_NOTIFICATION_DELAY, notificationDelaySeconds.coerceIn(1, 5))
            .putBoolean(KEY_LOCATION_FILTER_ENABLED, locationFilterEnabled)
            .putString(KEY_FROM_LOCATION, fromLocation?.takeIf { it.isNotBlank() })
            .putString(KEY_TO_LOCATION, toLocation?.takeIf { it.isNotBlank() })
            .putBoolean(KEY_FILTER_CONFIGURED, filterConfigured)
            .putBoolean(KEY_ASSISTANT_ACTIVE, assistantActive)
            .putBoolean(KEY_FLOATING_ENABLED, floatingOverlayEnabled)
            .putStringSet(KEY_ENABLED_PACKAGES, enabledPackages)
            .putBoolean(KEY_SOUND_ENABLED, soundAlertsEnabled)
            .putBoolean(KEY_VIBRATION_ENABLED, vibrationAlertsEnabled)
            .apply()
    }

    fun setMinimumFare(context: Context, minimumFareInr: Int) {
        prefs(context).edit()
            .putInt(KEY_MIN_FARE, minimumFareInr.coerceIn(1, 50000))
            .putBoolean(KEY_FILTER_CONFIGURED, true)
            .apply()
    }

    fun setAssistantActive(context: Context, active: Boolean) {
        prefs(context).edit().putBoolean(KEY_ASSISTANT_ACTIVE, active).apply()
    }

    fun setFloatingEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_FLOATING_ENABLED, enabled).apply()
    }

    fun canonicalEntitlementString(
        hasAccess: Boolean,
        issuedElapsedMs: Long,
        remainingSeconds: Long,
        maxOfflineGraceSeconds: Long,
        bootCount: Int,
        planCode: String,
        status: String
    ): String {
        return "$hasAccess|$issuedElapsedMs|$remainingSeconds|$maxOfflineGraceSeconds|$bootCount|$planCode|$status"
    }

    private fun currentBootCount(context: Context): Int {
        return try {
            Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, 0)
        } catch (_: Exception) {
            0
        }
    }

    fun saveEntitlementLease(
        context: Context,
        hasAccess: Boolean,
        remainingSeconds: Long,
        maxOfflineGraceSeconds: Long,
        planCode: String,
        status: String
    ) {
        val elapsed = SystemClock.elapsedRealtime()
        val bootCount = currentBootCount(context)
        val payload = canonicalEntitlementString(
            hasAccess, elapsed, remainingSeconds, maxOfflineGraceSeconds, bootCount, planCode, status
        )
        val sig = RideAssistSecureKeyManager.signPayload(payload)

        prefs(context).edit()
            .putBoolean(KEY_ENT_ACCESS, hasAccess)
            .putLong(KEY_ENT_ISSUED_ELAPSED, elapsed)
            .putLong(KEY_ENT_REMAINING, remainingSeconds)
            .putLong(KEY_ENT_GRACE, maxOfflineGraceSeconds)
            .putInt(KEY_ENT_BOOT_COUNT, bootCount)
            .putString(KEY_ENT_PLAN, planCode)
            .putString(KEY_ENT_STATUS, status)
            .putString(KEY_ENT_SIG, sig)
            .apply()
    }

    fun clearEntitlementLease(context: Context) {
        prefs(context).edit()
            .remove(KEY_ENT_ACCESS)
            .remove(KEY_ENT_ISSUED_ELAPSED)
            .remove(KEY_ENT_REMAINING)
            .remove(KEY_ENT_GRACE)
            .remove(KEY_ENT_BOOT_COUNT)
            .remove(KEY_ENT_PLAN)
            .remove(KEY_ENT_STATUS)
            .remove(KEY_ENT_SIG)
            .putBoolean(KEY_ASSISTANT_ACTIVE, false)
            .putBoolean(KEY_FLOATING_ENABLED, false)
            .apply()
    }

    /**
     * Pure testable monotonic entitlement verifier (immune to wall-clock rollback).
     */
    fun evaluateEntitlementSnapshot(
        snapshot: EntitlementSnapshot?,
        nowElapsedMs: Long,
        currentBootCount: Int,
        signatureVerifier: (String, String) -> Boolean
    ): Boolean {
        if (snapshot == null || !snapshot.hasAccess || snapshot.signature.isEmpty()) return false
        if (snapshot.bootCount != currentBootCount) return false

        val payload = canonicalEntitlementString(
            snapshot.hasAccess,
            snapshot.issuedElapsedMs,
            snapshot.remainingSeconds,
            snapshot.maxOfflineGraceSeconds,
            snapshot.bootCount,
            snapshot.planCode,
            snapshot.status
        )
        if (!signatureVerifier(payload, snapshot.signature)) return false

        val elapsedDeltaMs = nowElapsedMs - snapshot.issuedElapsedMs
        if (elapsedDeltaMs < 0L) return false

        val elapsedSeconds = elapsedDeltaMs / 1000L
        if (elapsedSeconds > snapshot.maxOfflineGraceSeconds) return false
        return (snapshot.remainingSeconds - elapsedSeconds) > 0L
    }

    fun hasValidEntitlement(context: Context): Boolean {
        val p = prefs(context)
        val sig = p.getString(KEY_ENT_SIG, null) ?: return false
        val snap = EntitlementSnapshot(
            hasAccess = p.getBoolean(KEY_ENT_ACCESS, false),
            issuedElapsedMs = p.getLong(KEY_ENT_ISSUED_ELAPSED, -1L),
            remainingSeconds = p.getLong(KEY_ENT_REMAINING, 0L),
            maxOfflineGraceSeconds = p.getLong(KEY_ENT_GRACE, 0L),
            bootCount = p.getInt(KEY_ENT_BOOT_COUNT, -1),
            planCode = p.getString(KEY_ENT_PLAN, "") ?: "",
            status = p.getString(KEY_ENT_STATUS, "") ?: "",
            signature = sig
        )
        return evaluateEntitlementSnapshot(
            snapshot = snap,
            nowElapsedMs = SystemClock.elapsedRealtime(),
            currentBootCount = currentBootCount(context),
            signatureVerifier = { payload, expected ->
                RideAssistSecureKeyManager.verifyPayload(payload, expected)
            }
        )
    }

    fun savePendingPaymentResult(context: Context, orderId: String, paymentId: String, signature: String) {
        prefs(context).edit()
            .putString(KEY_PEND_ORDER, orderId)
            .putString(KEY_PEND_PAY, paymentId)
            .putString(KEY_PEND_SIG, signature)
            .putLong(KEY_PEND_TS, System.currentTimeMillis())
            .apply()
    }

    fun getPendingPaymentResult(context: Context): PendingPaymentResult? {
        val p = prefs(context)
        val orderId = p.getString(KEY_PEND_ORDER, null) ?: return null
        val paymentId = p.getString(KEY_PEND_PAY, null) ?: return null
        val sig = p.getString(KEY_PEND_SIG, null) ?: return null
        val ts = p.getLong(KEY_PEND_TS, 0L)
        if (System.currentTimeMillis() - ts > PENDING_PAYMENT_TTL_MS) {
            clearPendingPaymentResult(context)
            return null
        }
        return PendingPaymentResult(orderId, paymentId, sig, ts)
    }

    fun clearPendingPaymentResult(context: Context) {
        prefs(context).edit()
            .remove(KEY_PEND_ORDER)
            .remove(KEY_PEND_PAY)
            .remove(KEY_PEND_SIG)
            .remove(KEY_PEND_TS)
            .apply()
    }
}
