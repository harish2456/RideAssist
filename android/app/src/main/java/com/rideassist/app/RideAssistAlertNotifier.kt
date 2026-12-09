package com.rideassist.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Direct NotificationManager alert dispatcher for eligible ride alerts.
 * Safe on Android 8–15+ background without invoking startForegroundService() from background.
 */
object RideAssistAlertNotifier {
    const val CHANNEL_FOREGROUND = "rideassist_foreground_channel"
    const val CHANNEL_ELIGIBLE_ALERTS = "rideassist_eligible_ride_alerts"
    private const val ALERT_NOTIFICATION_BASE_ID = 4200

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val fgChannel = NotificationChannel(
            CHANNEL_FOREGROUND,
            "RideAssist Companion Service",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Persistent status notification while Floating Assistant is active."
            setShowBadge(false)
        }

        val alertChannel = NotificationChannel(
            CHANNEL_ELIGIBLE_ALERTS,
            "Eligible Ride Alerts",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Alerts when a permitted ride notification meets your minimum fare."
            enableVibration(true)
        }

        nm.createNotificationChannel(fgChannel)
        nm.createNotificationChannel(alertChannel)
    }

    fun canPostNotifications(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
    }

    fun postEligibleRideAlert(
        context: Context,
        platformName: String,
        packageName: String,
        fareInr: Double,
        pickupInfo: String?,
        dropInfo: String?
    ) {
        ensureChannels(context)
        if (!canPostNotifications(context)) return

        val launchIntent = context.packageManager.getLaunchIntentForPackage(packageName)
            ?: Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            }

        val pendingIntent = PendingIntent.getActivity(
            context,
            packageName.hashCode(),
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val roundedFare = Math.round(fareInr)
        val routeText = when {
            !pickupInfo.isNullOrBlank() && !dropInfo.isNullOrBlank() -> "$pickupInfo → $dropInfo"
            !pickupInfo.isNullOrBlank() -> pickupInfo
            else -> "Tap to open $platformName and review manually."
        }

        val builder = NotificationCompat.Builder(context, CHANNEL_ELIGIBLE_ALERTS)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("Eligible Ride: ₹$roundedFare • $platformName")
            .setContentText(routeText)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)

        if (!RideAssistConfigStore.isSoundEnabled(context)) {
            builder.setSilent(true)
        }

        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(ALERT_NOTIFICATION_BASE_ID + (platformName.hashCode() and 0xFF), builder.build())
    }
}
