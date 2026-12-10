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
 * Strictly reads notifications only from driver-enabled packages while active and entitled.
 * Uses non-blocking Handler.postDelayed for configured 1-5s notification timing with deduplication.
 * Never simulates taps, never uses AccessibilityService, and never auto-accepts rides.
 */
class RideNotificationListenerService : NotificationListenerService() {
    private val recentFingerprints = ConcurrentHashMap<String, Long>()
    private val dedupeWindowMs = 30_000L
    private val dispatchHandler = Handler(Looper.getMainLooper())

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
        if (!enabledPackages.contains(pkg)) return

        val extras = sbn.notification.extras
        val title = extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val text = extras?.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
            ?: extras?.getCharSequence(Notification.EXTRA_TEXT)?.toString()

        val fareInr = RideAssistFareParser.extractFareInr(title, text) ?: return
        val now = System.currentTimeMillis()

        // Periodically prune stale fingerprints to prevent memory growth across long driving shifts
        if (recentFingerprints.size > 200) {
            recentFingerprints.entries.removeIf { (_, ts) -> (now - ts) > dedupeWindowMs }
        }

        val fingerprint = "$pkg|${String.format(Locale.US, "%.2f", fareInr)}"
        val lastSeen = recentFingerprints[fingerprint]
        if (lastSeen != null && (now - lastSeen) < dedupeWindowMs) {
            return
        }
        recentFingerprints[fingerprint] = now

        val minFare = RideAssistConfigStore.getMinimumFare(this)
        val comparisonMethod = RideAssistConfigStore.getComparisonMethod(this)
        val delaySeconds = RideAssistConfigStore.getNotificationDelaySeconds(this)
        val locationFilterEnabled = RideAssistConfigStore.isLocationFilterEnabled(this)
        val fromLocation = RideAssistConfigStore.getFromLocation(this)
        val toLocation = RideAssistConfigStore.getToLocation(this)

        val fareEligible = RideAssistFareParser.isEligible(fareInr, minFare, comparisonMethod)
        val routeEval = RideAssistFareParser.evaluateRouteMatch(
            locationFilterEnabled = locationFilterEnabled,
            fromLocation = fromLocation,
            toLocation = toLocation,
            pickupInfo = null,
            dropInfo = null,
            rawText = "${title.orEmpty()} ${text.orEmpty()}".trim()
        )
        val finalEligible = fareEligible && routeEval.passes

        val platformInfo = RideAssistFareParser.identifyPlatform(pkg)
        val platformSlug = platformInfo?.first ?: "unknown"
        val platformName = platformInfo?.second ?: pkg

        val eventPayload = Arguments.createMap().apply {
            putString("platformSlug", platformSlug)
            putString("platformName", platformName)
            putString("packageName", pkg)
            putDouble("detectedFareInr", fareInr)
            putInt("appliedMinimumFareInr", minFare)
            putString("appliedComparisonMethod", comparisonMethod)
            putString("routeMatchStatus", routeEval.status.wireValue)
            putInt("notificationDelaySeconds", delaySeconds)
            putBoolean("isEligible", finalEligible)
            putBoolean("shouldAlertDriver", finalEligible)
            putString("pickupInfo", text?.take(120))
            putString("receivedAt", java.time.Instant.ofEpochMilli(now).toString())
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
                    platformName = platformName,
                    packageName = pkg,
                    fareInr = fareInr,
                    pickupInfo = text?.take(120),
                    dropInfo = null
                )

                if (RideAssistForegroundService.isRunning) {
                    val updateIntent = Intent(this, RideAssistForegroundService::class.java).apply {
                        action = RideAssistForegroundService.ACTION_UPDATE_ALERT
                        putExtra("platformName", platformName)
                        putExtra("packageName", pkg)
                        putExtra("fareInr", fareInr)
                        putExtra("pickupInfo", text?.take(120))
                    }
                    startService(updateIntent)
                }
            }, delayMs)
        }
    }

    override fun onDestroy() {
        dispatchHandler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }
}
