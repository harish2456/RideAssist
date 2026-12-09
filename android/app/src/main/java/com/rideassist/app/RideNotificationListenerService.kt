package com.rideassist.app

import android.app.Notification
import android.content.Intent
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.facebook.react.bridge.Arguments
import java.util.concurrent.ConcurrentHashMap

/**
 * Permitted Android NotificationListenerService for companion ride fare filtering.
 * Strictly reads notifications only from driver-enabled packages while active and entitled.
 * Never simulates taps, never uses AccessibilityService, and never auto-accepts rides.
 */
class RideNotificationListenerService : NotificationListenerService() {
    private val recentFingerprints = ConcurrentHashMap<String, Long>()
    private val dedupeWindowMs = 30_000L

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
        val fingerprint = "$pkg|${String.format("%.2f", fareInr)}"
        val lastSeen = recentFingerprints[fingerprint]
        if (lastSeen != null && (now - lastSeen) < dedupeWindowMs) {
            return
        }
        recentFingerprints[fingerprint] = now

        val minFare = RideAssistConfigStore.getMinimumFare(this)
        val eligible = RideAssistFareParser.isEligible(fareInr, minFare)
        val platformInfo = RideAssistFareParser.identifyPlatform(pkg)
        val platformSlug = platformInfo?.first ?: "unknown"
        val platformName = platformInfo?.second ?: pkg

        val eventPayload = Arguments.createMap().apply {
            putString("platformSlug", platformSlug)
            putString("platformName", platformName)
            putString("packageName", pkg)
            putDouble("detectedFareInr", fareInr)
            putInt("appliedMinimumFareInr", minFare)
            putBoolean("isEligible", eligible)
            putBoolean("shouldAlertDriver", eligible)
            putString("pickupInfo", text?.take(120))
            putString("receivedAt", java.time.Instant.ofEpochMilli(now).toString())
        }
        RideAssistEventBus.emit("RideAssistNotificationDetected", eventPayload)

        if (eligible) {
            // Post notification directly via NotificationManager (safe in background on Android 8–15+)
            RideAssistAlertNotifier.postEligibleRideAlert(
                context = this,
                platformName = platformName,
                packageName = pkg,
                fareInr = fareInr,
                pickupInfo = text?.take(120),
                dropInfo = null
            )

            // Update floating panel ONLY if foreground service is already running
            if (RideAssistForegroundService.isRunning) {
                val updateIntent = Intent(this, RideAssistForegroundService::class.java).apply {
                    action = RideAssistForegroundService.ACTION_UPDATE_ALERT
                    putExtra("platformName", platformName)
                    putExtra("packageName", pkg)
                    putExtra("fareInr", fareInr)
                }
                startService(updateIntent)
            }
        }
    }
}
