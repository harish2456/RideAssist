package com.rideassist.app

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import com.facebook.react.bridge.Arguments
import kotlin.math.abs

/**
 * Compliant Android Foreground Service displaying a draggable floating assistant bubble
 * and expandable compact panel when SYSTEM_ALERT_WINDOW permission and entitlement are valid.
 */
class RideAssistForegroundService : Service() {
    companion object {
        const val ACTION_START = "com.rideassist.app.ACTION_START_OVERLAY"
        const val ACTION_REFRESH = "com.rideassist.app.ACTION_REFRESH_OVERLAY"
        const val ACTION_UPDATE_ALERT = "com.rideassist.app.ACTION_UPDATE_ALERT"
        const val ACTION_STOP = "com.rideassist.app.ACTION_STOP_OVERLAY"
        private const val FOREGROUND_NOTIFICATION_ID = 4101
        private const val WATCHDOG_INTERVAL_MS = 30_000L

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    private var windowManager: WindowManager? = null
    private var rootContainer: LinearLayout? = null
    private var bubbleView: TextView? = null
    private var panelView: LinearLayout? = null
    private var statusText: TextView? = null
    private var minFareText: TextView? = null
    private var alertText: TextView? = null
    private var toggleBtn: Button? = null
    private var openAppBtn: Button? = null
    private var layoutParams: WindowManager.LayoutParams? = null

    private var lastAlertPackage: String? = null
    private var lastAlertSummary: String = "No eligible ride alerts yet"
    private var panelExpanded = false

    private val handler = Handler(Looper.getMainLooper())
    private val expiryWatchdog = object : Runnable {
        override fun run() {
            if (!RideAssistConfigStore.hasValidEntitlement(this@RideAssistForegroundService)) {
                RideAssistConfigStore.setAssistantActive(this@RideAssistForegroundService, false)
                RideAssistConfigStore.setFloatingEnabled(this@RideAssistForegroundService, false)
                stopSelf()
                return
            }
            updateUiState()
            handler.postDelayed(this, WATCHDOG_INTERVAL_MS)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action

        if (action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        // Verify overlay permission & valid entitlement before staying alive
        if (!Settings.canDrawOverlays(this) || !RideAssistConfigStore.hasValidEntitlement(this)) {
            stopSelf()
            return START_NOT_STICKY
        }

        startForegroundSafely()
        isRunning = true

        if (rootContainer == null) {
            attachOverlayViews()
            handler.removeCallbacks(expiryWatchdog)
            handler.postDelayed(expiryWatchdog, WATCHDOG_INTERVAL_MS)
        }

        if (action == ACTION_UPDATE_ALERT) {
            val platformName = intent.getStringExtra("platformName") ?: "Ride App"
            val pkg = intent.getStringExtra("packageName")
            val fare = intent.getDoubleExtra("fareInr", 0.0)
            lastAlertPackage = pkg
            lastAlertSummary = "Eligible: ₹${Math.round(fare)} on $platformName"
            panelExpanded = true
        }

        updateUiState()
        return START_NOT_STICKY
    }

    private fun startForegroundSafely() {
        RideAssistAlertNotifier.ensureChannels(this)
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val minFare = RideAssistConfigStore.getMinimumFare(this)
        val op = RideAssistFareParser.comparisonSymbol(RideAssistConfigStore.getComparisonMethod(this))
        val delaySec = RideAssistConfigStore.getNotificationDelaySeconds(this)
        val active = RideAssistConfigStore.isAssistantActive(this)
        val notification: Notification = NotificationCompat.Builder(this, RideAssistAlertNotifier.CHANNEL_FOREGROUND)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(if (active) "RideAssist Active • $op ₹$minFare (${delaySec}s)" else "RideAssist Overlay Ready")
            .setContentText("Tap to open RideAssist companion dashboard.")
            .setOngoing(true)
            .setContentIntent(pi)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                FOREGROUND_NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(FOREGROUND_NOTIFICATION_ID, notification)
        }
    }

    private fun attachOverlayViews() {
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        val overlayType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 24
            y = 240
        }
        layoutParams = params

        val density = resources.displayMetrics.density
        val dp = { v: Int -> (v * density).toInt() }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }

        // Draggable Floating Pill Button
        val bubble = TextView(this).apply {
            text = "RA"
            setTextColor(Color.WHITE)
            textSize = 14f
            gravity = Gravity.CENTER
            setPadding(dp(16), dp(12), dp(16), dp(12))
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor("#10B981"))
                setStroke(dp(2), Color.WHITE)
            }
            elevation = dp(6).toFloat()
        }

        val touchSlop = ViewConfiguration.get(this).scaledTouchSlop
        var startX = 0
        var startY = 0
        var touchStartX = 0f
        var touchStartY = 0f
        var dragging = false

        bubble.setOnTouchListener { _, event ->
            val lp = layoutParams ?: return@setOnTouchListener false
            val screenW = resources.displayMetrics.widthPixels
            val screenH = resources.displayMetrics.heightPixels
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    startX = lp.x
                    startY = lp.y
                    touchStartX = event.rawX
                    touchStartY = event.rawY
                    dragging = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - touchStartX).toInt()
                    val dy = (event.rawY - touchStartY).toInt()
                    if (abs(dx) > touchSlop || abs(dy) > touchSlop) {
                        dragging = true
                    }
                    lp.x = (startX + dx).coerceIn(0, (screenW - dp(60)).coerceAtLeast(0))
                    lp.y = (startY + dy).coerceIn(0, (screenH - dp(120)).coerceAtLeast(0))
                    windowManager?.updateViewLayout(rootContainer, lp)
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!dragging) {
                        panelExpanded = !panelExpanded
                        updateUiState()
                    }
                    true
                }
                else -> false
            }
        }

        // Compact Expandable Panel
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            background = GradientDrawable().apply {
                cornerRadius = dp(16).toFloat()
                setColor(Color.parseColor("#0B1A33"))
                setStroke(dp(1), Color.parseColor("#2563EB"))
            }
            visibility = View.GONE
        }

        val statusTv = TextView(this).apply {
            setTextColor(Color.parseColor("#10B981"))
            textSize = 13f
        }
        val minFareTv = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 15f
        }
        val alertTv = TextView(this).apply {
            setTextColor(Color.parseColor("#93C5FD"))
            textSize = 12f
            setPadding(0, dp(6), 0, dp(8))
        }

        val toggleButton = Button(this).apply {
            text = "Toggle Assistant"
            setOnClickListener {
                val next = !RideAssistConfigStore.isAssistantActive(this@RideAssistForegroundService)
                if (next && !RideAssistConfigStore.hasValidEntitlement(this@RideAssistForegroundService)) {
                    lastAlertSummary = "Subscription expired — open RideAssist"
                    updateUiState()
                    return@setOnClickListener
                }
                RideAssistConfigStore.setAssistantActive(this@RideAssistForegroundService, next)
                val map = Arguments.createMap().apply { putBoolean("active", next) }
                RideAssistEventBus.emit("RideAssistOverlayToggled", map)
                updateUiState()
            }
        }

        val openBtn = Button(this).apply {
            text = "Open Ride App"
            setOnClickListener {
                val targetPkg = lastAlertPackage
                    ?: RideAssistConfigStore.getEnabledPackages(this@RideAssistForegroundService).firstOrNull()
                if (targetPkg != null) {
                    val launch = packageManager.getLaunchIntentForPackage(targetPkg)
                    if (launch != null) {
                        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        startActivity(launch)
                    }
                }
            }
        }

        val closeBtn = Button(this).apply {
            text = "Close Panel"
            setOnClickListener {
                panelExpanded = false
                updateUiState()
            }
        }

        panel.addView(statusTv)
        panel.addView(minFareTv)
        panel.addView(alertTv)
        panel.addView(toggleButton)
        panel.addView(openBtn)
        panel.addView(closeBtn)

        container.addView(bubble)
        container.addView(panel)

        bubbleView = bubble
        panelView = panel
        statusText = statusTv
        minFareText = minFareTv
        alertText = alertTv
        toggleBtn = toggleButton
        openAppBtn = openBtn
        rootContainer = container

        windowManager?.addView(container, params)
    }

    private fun updateUiState() {
        val active = RideAssistConfigStore.isAssistantActive(this)
        val minFare = RideAssistConfigStore.getMinimumFare(this)
        val op = RideAssistFareParser.comparisonSymbol(RideAssistConfigStore.getComparisonMethod(this))
        val delaySec = RideAssistConfigStore.getNotificationDelaySeconds(this)
        val routeOn = RideAssistConfigStore.isLocationFilterEnabled(this)
        val fromLoc = RideAssistConfigStore.getFromLocation(this)
        val toLoc = RideAssistConfigStore.getToLocation(this)

        bubbleView?.apply {
            text = if (active) "$op₹$minFare" else "OFF"
            (background as? GradientDrawable)?.setColor(
                Color.parseColor(if (active) "#10B981" else "#64748B")
            )
        }
        statusText?.text = if (active) "ASSISTANT ACTIVE" else "ASSISTANT OFF"
        statusText?.setTextColor(Color.parseColor(if (active) "#10B981" else "#94A3B8"))
        val routeSummary = if (routeOn && (!fromLoc.isNullOrBlank() || !toLoc.isNullOrBlank())) {
            "\nRoute: ${fromLoc ?: "Any"} → ${toLoc ?: "Any"}"
        } else {
            ""
        }
        minFareText?.text = "Fare: $op ₹$minFare • ${delaySec}s delay$routeSummary"
        alertText?.text = lastAlertSummary
        toggleBtn?.text = if (active) "Turn OFF" else "Turn ON"
        panelView?.visibility = if (panelExpanded) View.VISIBLE else View.GONE
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        try {
            rootContainer?.let { windowManager?.removeViewImmediate(it) }
        } catch (_: Exception) {
            // Safe cleanup if already detached
        }
        rootContainer = null
        windowManager = null
        isRunning = false
        super.onDestroy()
    }
}
