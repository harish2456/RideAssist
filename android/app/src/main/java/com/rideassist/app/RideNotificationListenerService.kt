package com.rideassist.app

import android.app.Notification
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.facebook.react.bridge.Arguments
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * Permitted Android NotificationListenerService for companion ride fare & route filtering.
 * Strictly reads notifications only from driver-enabled packages while active and server-entitled.
 * API 24–36 safe (no java.time.Instant), non-blocking 1–5s Handler.postDelayed dispatch,
 * structured platform-aware fare & pickup/destination extraction, and live connection tracking.
 * Never simulates taps, never uses AccessibilityService, and never auto-accepts rides.
 */
class RideNotificationListenerService : NotificationListenerService() {
    companion object {
        @Volatile
        var isListenerConnected: Boolean = false
            private set
    }

    private val recentFingerprints = ConcurrentHashMap<String, Long>()
    private val dedupeWindowMs = 30_000L
    private val dispatchHandler = Handler(Looper.getMainLooper())

    override fun onListenerConnected() {
        super.onListenerConnected()
        isListenerConnected = true
    }

    override fun onListenerDisconnected() {
        isListenerConnected = false
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (pkg == packageName) return

        // Ignore ongoing status notifications & group summaries
        val flags = sbn.notification.flags
        if ((flags and Notification.FLAG_ONGOING_EVENT) != 0) return
        if ((flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        if (!RideAssistConfigStore.isAssistantActive(this)) return
        if (!RideAssistConfigStore.hasValidEntitlement(this)) {
            RideAssistConfigStore.setAssistantActive(this, false)
            if (RideAssistForegroundService.isRunning) {
                stopService(Intent(this, RideAssistForegroundService::class.java))
            }
            return
        }

        val enabledPackages = RideAssistConfigStore.getEnabledPackages(this)
        val pkgLower = pkg.lowercase(Locale.US)
        if (!enabledPackages.any { it.equals(pkgLower, ignoreCase = true) }) return

        val extras = sbn.notification.extras
        val title = extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val bigText = extras?.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
        val regularText = extras?.getCharSequence(Notification.EXTRA_TEXT)?.toString()
        val subText = extras?.getCharSequence(Notification.EXTRA_SUB_TEXT)?.toString()
        val textLines = extras?.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.mapNotNull { it?.toString()?.trim()?.takeIf { s -> s.isNotEmpty() } }
            ?.joinToString("\n")
        val bodyParts = listOfNotNull(
            bigText?.takeIf { it.isNotBlank() } ?: regularText?.takeIf { it.isNotBlank() },
            textLines?.takeIf { it.isNotBlank() && it != bigText && it != regularText },
            subText?.takeIf { it.isNotBlank() }
        )
        val combinedBody = bodyParts.joinToString("\n").ifBlank { null }

        val now = System.currentTimeMillis()
        val minFare = RideAssistConfigStore.getMinimumFare(this)
        val comparisonMethod = RideAssistConfigStore.getComparisonMethod(this)
        val delaySeconds = RideAssistConfigStore.getNotificationDelaySeconds(this)
        val locationFilterEnabled = RideAssistConfigStore.isLocationFilterEnabled(this)
        val fromLocation = RideAssistConfigStore.getFromLocation(this)
        val toLocation = RideAssistConfigStore.getToLocation(this)

        val parsed = RideAssistFareParser.parseNotification(
            packageName = pkg,
            title = title,
            body = combinedBody,
            timestampMs = now,
            locationFilterEnabled = locationFilterEnabled,
            fromLocation = fromLocation,
            toLocation = toLocation
        )
        val fareInr = parsed.detectedFareInr ?: return

        // Periodically prune stale fingerprints safely without API 24+ collection surprises
        if (recentFingerprints.size > 200) {
            val iter = recentFingerprints.entries.iterator()
            while (iter.hasNext()) {
                val entry = iter.next()
                if ((now - entry.value) > dedupeWindowMs) {
                    iter.remove()
                }
            }
        }

        val pickupFingerprint = parsed.pickupLocation?.lowercase(Locale.US)?.take(40).orEmpty()
        val dropFingerprint = parsed.destinationLocation?.lowercase(Locale.US)?.take(40).orEmpty()
        val fingerprint = "$pkgLower|${String.format(Locale.US, "%.2f", fareInr)}|$pickupFingerprint|$dropFingerprint"
        val lastSeen = recentFingerprints[fingerprint]
        if (lastSeen != null && (now - lastSeen) < dedupeWindowMs) {
            return
        }
        recentFingerprints[fingerprint] = now

        val fareEligible = RideAssistFareParser.isEligible(fareInr, minFare, comparisonMethod)
        val routePasses = parsed.routeMatchStatus == RouteMatchStatus.NOT_APPLICABLE ||
            parsed.routeMatchStatus == RouteMatchStatus.MATCHED
        val finalEligible = fareEligible && routePasses

        val eventPayload = Arguments.createMap().apply {
            putString("platformSlug", parsed.platformSlug)
            putString("platformName", parsed.platformName)
            putString("packageName", pkg)
            putDouble("detectedFareInr", fareInr)
            putString("currency", parsed.currency)
            putInt("appliedMinimumFareInr", minFare)
            putString("appliedComparisonMethod", comparisonMethod)
            putString("routeMatchStatus", parsed.routeMatchStatus.wireValue)
            putString("parsingStatus", parsed.parsingStatus.wireValue)
            putDouble("extractionConfidence", parsed.extractionConfidence)
            putInt("notificationDelaySeconds", delaySeconds)
            putBoolean("isEligible", finalEligible)
            putBoolean("shouldAlertDriver", finalEligible)
            if (parsed.pickupLocation != null) putString("pickupInfo", parsed.pickupLocation)
            if (parsed.destinationLocation != null) putString("dropInfo", parsed.destinationLocation)
            putString("rawTitle", title?.take(200))
            putString("rawBody", combinedBody?.take(500))
            putString("receivedAt", parsed.notificationTimestamp)
        }
        RideAssistEventBus.emit("RideAssistNotificationDetected", eventPayload)

        if (finalEligible) {
            val delayMs = delaySeconds.coerceIn(1, 5) * 1000L
            // Non-blocking scheduled alert dispatch: never blocks NotificationListenerService binder thread
            dispatchHandler.postDelayed({
                if (!RideAssistConfigStore.isAssistantActive(this)) return@postDelayed
                if (!RideAssistConfigStore.hasValidEntitlement(this)) return@postDelayed

                RideAssistAlertNotifier.postEligibleRideAlert(
                    context = this,
                    platformName = parsed.platformName,
                    packageName = pkg,
                    fareInr = fareInr,
                    pickupInfo = parsed.pickupLocation,
                    dropInfo = parsed.destinationLocation
                )

                // Safe in-process alert dispatch to running overlay without background startService() crash risk
                RideAssistForegroundService.dispatchAlertToRunningOverlay(
                    platformName = parsed.platformName,
                    packageName = pkg,
                    fareInr = fareInr,
                    pickupInfo = parsed.pickupLocation,
                    dropInfo = parsed.destinationLocation
                )
            }, delayMs)
        }
    }

    override fun onDestroy() {
        isListenerConnected = false
        dispatchHandler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}
