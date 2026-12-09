package com.rideassist.app

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

class RideAssistModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val REQUEST_RAZORPAY_CHECKOUT = 9042
        private const val REQUEST_POST_NOTIFICATIONS = 9043
    }

    private var pendingPaymentPromise: Promise? = null

    private val activityListener: ActivityEventListener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity?, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != REQUEST_RAZORPAY_CHECKOUT) return
            val promise = pendingPaymentPromise ?: return
            pendingPaymentPromise = null

            if (resultCode == Activity.RESULT_OK && data != null) {
                val map = Arguments.createMap().apply {
                    putString("razorpayOrderId", data.getStringExtra(RazorpayCheckoutActivity.RESULT_ORDER_ID).orEmpty())
                    putString("razorpayPaymentId", data.getStringExtra(RazorpayCheckoutActivity.RESULT_PAYMENT_ID).orEmpty())
                    putString("razorpaySignature", data.getStringExtra(RazorpayCheckoutActivity.RESULT_SIGNATURE).orEmpty())
                }
                promise.resolve(map)
            } else {
                val errMsg = data?.getStringExtra(RazorpayCheckoutActivity.RESULT_ERROR_MESSAGE)
                    ?: "Payment was cancelled by the user."
                promise.reject("PAYMENT_CANCELLED", errMsg)
            }
        }
    }

    init {
        RideAssistEventBus.attach(reactContext)
        reactContext.addActivityEventListener(activityListener)
    }

    override fun getName(): String = "RideAssistModule"

    override fun invalidate() {
        reactContext.removeActivityEventListener(activityListener)
        RideAssistEventBus.detach()
        pendingPaymentPromise?.reject("MODULE_INVALIDATED", "Activity context closed.")
        pendingPaymentPromise = null
        super.invalidate()
    }

    private fun isNotificationListenerEnabled(): Boolean {
        val flat = Settings.Secure.getString(reactContext.contentResolver, "enabled_notification_listeners")
            ?: return false
        val expected = ComponentName(reactContext, RideNotificationListenerService::class.java).flattenToString()
        return flat.split(":").any { it.equals(expected, ignoreCase = true) }
    }

    @ReactMethod
    fun getAppConfig(promise: Promise) {
        val map = Arguments.createMap().apply {
            putString("apiBaseUrl", BuildConfig.API_BASE_URL)
            putString("appEnv", BuildConfig.APP_ENV)
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun getPermissionStatus(promise: Promise) {
        val map = Arguments.createMap().apply {
            putBoolean("overlayPermissionGranted", Settings.canDrawOverlays(reactContext))
            putBoolean("notificationListenerGranted", isNotificationListenerEnabled())
            putBoolean("postNotificationsGranted", RideAssistAlertNotifier.canPostNotifications(reactContext))
            putBoolean("floatingServiceRunning", RideAssistForegroundService.isRunning)
            putBoolean("entitlementValid", RideAssistConfigStore.hasValidEntitlement(reactContext))
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun requestOverlayPermission(promise: Promise) {
        if (Settings.canDrawOverlays(reactContext)) {
            promise.resolve(true)
            return
        }
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${reactContext.packageName}")
        ).apply { addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
        reactContext.startActivity(intent)
        promise.resolve(true)
    }

    @ReactMethod
    fun openNotificationListenerSettings(promise: Promise) {
        val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactContext.startActivity(intent)
        promise.resolve(true)
    }

    @ReactMethod
    fun requestPostNotificationsPermission(promise: Promise) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || RideAssistAlertNotifier.canPostNotifications(reactContext)) {
            promise.resolve(true)
            return
        }
        val activity = currentActivity
        if (activity != null) {
            ActivityCompat.requestPermissions(
                activity,
                arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                REQUEST_POST_NOTIFICATIONS
            )
            promise.resolve(true)
        } else {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun syncAssistantConfig(config: ReadableMap, promise: Promise) {
        val minFare = if (config.hasKey("minimumFareInr")) config.getInt("minimumFareInr") else 200
        val active = config.hasKey("assistantActive") && config.getBoolean("assistantActive")
        val floating = config.hasKey("floatingOverlayEnabled") && config.getBoolean("floatingOverlayEnabled")
        val sound = !config.hasKey("soundAlertsEnabled") || config.getBoolean("soundAlertsEnabled")
        val vibration = !config.hasKey("vibrationAlertsEnabled") || config.getBoolean("vibrationAlertsEnabled")

        val packages = mutableSetOf<String>()
        if (config.hasKey("enabledPackages") && !config.isNull("enabledPackages")) {
            val arr = config.getArray("enabledPackages")
            if (arr != null) {
                for (i in 0 until arr.size()) {
                    arr.getString(i)?.let { packages.add(it) }
                }
            }
        }

        RideAssistConfigStore.saveConfig(reactContext, minFare, active, floating, packages, sound, vibration)

        if (RideAssistForegroundService.isRunning) {
            val intent = Intent(reactContext, RideAssistForegroundService::class.java).apply {
                action = RideAssistForegroundService.ACTION_REFRESH
            }
            reactContext.startService(intent)
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun syncEntitlementLease(lease: ReadableMap, promise: Promise) {
        val hasAccess = lease.hasKey("hasAccess") && lease.getBoolean("hasAccess")
        val remaining = if (lease.hasKey("remainingSeconds")) lease.getDouble("remainingSeconds").toLong() else 0L
        val grace = if (lease.hasKey("maxOfflineGraceSeconds")) lease.getDouble("maxOfflineGraceSeconds").toLong() else 0L
        val planCode = lease.getString("planCode") ?: "none"
        val status = lease.getString("status") ?: "expired"

        if (!hasAccess || remaining <= 0L) {
            RideAssistConfigStore.clearEntitlementLease(reactContext)
            if (RideAssistForegroundService.isRunning) {
                reactContext.stopService(Intent(reactContext, RideAssistForegroundService::class.java))
            }
        } else {
            RideAssistConfigStore.saveEntitlementLease(reactContext, hasAccess, remaining, grace, planCode, status)
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun clearEntitlementLease(promise: Promise) {
        RideAssistConfigStore.clearEntitlementLease(reactContext)
        if (RideAssistForegroundService.isRunning) {
            reactContext.stopService(Intent(reactContext, RideAssistForegroundService::class.java))
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun startFloatingAssistant(promise: Promise) {
        if (!RideAssistConfigStore.hasValidEntitlement(reactContext)) {
            promise.reject("SUBSCRIPTION_REQUIRED", "Active subscription required to launch Floating Assistant.")
            return
        }
        if (!Settings.canDrawOverlays(reactContext)) {
            promise.reject("OVERLAY_PERMISSION_REQUIRED", "Grant Android Display over other apps permission first.")
            return
        }
        val intent = Intent(reactContext, RideAssistForegroundService::class.java).apply {
            action = RideAssistForegroundService.ACTION_START
        }
        ContextCompat.startForegroundService(reactContext, intent)
        promise.resolve(true)
    }

    @ReactMethod
    fun stopFloatingAssistant(promise: Promise) {
        if (RideAssistForegroundService.isRunning) {
            reactContext.stopService(Intent(reactContext, RideAssistForegroundService::class.java))
        }
        promise.resolve(true)
    }

    @ReactMethod
    fun openRideApp(packageName: String, promise: Promise) {
        val launchIntent = reactContext.packageManager.getLaunchIntentForPackage(packageName)
        if (launchIntent != null) {
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            reactContext.startActivity(launchIntent)
            promise.resolve(true)
        } else {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun triggerLocalAlertPreview(payload: ReadableMap, promise: Promise) {
        val platformName = payload.getString("platformName") ?: "Uber Driver"
        val packageName = payload.getString("packageName") ?: "com.ubercab.driver"
        val fareInr = if (payload.hasKey("fareInr")) payload.getDouble("fareInr") else 300.0
        val pickup = payload.getString("pickupInfo")
        val drop = payload.getString("dropInfo")

        RideAssistAlertNotifier.postEligibleRideAlert(reactContext, platformName, packageName, fareInr, pickup, drop)
        promise.resolve(true)
    }

    @ReactMethod
    fun openRazorpayCheckout(options: ReadableMap, promise: Promise) {
        val activity = currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Active Android activity is required for Razorpay Checkout.")
            return
        }
        pendingPaymentPromise?.reject("SUPERSEDED", "A newer checkout session was initiated.")
        pendingPaymentPromise = promise

        val intent = Intent(activity, RazorpayCheckoutActivity::class.java).apply {
            putExtra(RazorpayCheckoutActivity.EXTRA_KEY_ID, options.getString("keyId").orEmpty())
            putExtra(RazorpayCheckoutActivity.EXTRA_ORDER_ID, options.getString("orderId").orEmpty())
            putExtra(RazorpayCheckoutActivity.EXTRA_AMOUNT_PAISE, options.getInt("amountPaise"))
            putExtra(RazorpayCheckoutActivity.EXTRA_CURRENCY, options.getString("currency") ?: "INR")
            putExtra(RazorpayCheckoutActivity.EXTRA_PLAN_NAME, options.getString("planName") ?: "RideAssist Plan")
            putExtra(RazorpayCheckoutActivity.EXTRA_DRIVER_NAME, options.getString("driverName").orEmpty())
            putExtra(RazorpayCheckoutActivity.EXTRA_DRIVER_PHONE, options.getString("driverPhone").orEmpty())
            putExtra(RazorpayCheckoutActivity.EXTRA_DRIVER_EMAIL, options.getString("driverEmail").orEmpty())
        }
        activity.startActivityForResult(intent, REQUEST_RAZORPAY_CHECKOUT)
    }

    @ReactMethod
    fun consumePendingPaymentResult(promise: Promise) {
        val pending = RideAssistConfigStore.getPendingPaymentResult(reactContext)
        if (pending == null) {
            promise.resolve(null)
            return
        }
        val map = Arguments.createMap().apply {
            putString("razorpayOrderId", pending.orderId)
            putString("razorpayPaymentId", pending.paymentId)
            putString("razorpaySignature", pending.signature)
        }
        promise.resolve(map)
    }

    @ReactMethod
    fun clearPendingPaymentResult(promise: Promise) {
        RideAssistConfigStore.clearPendingPaymentResult(reactContext)
        promise.resolve(true)
    }

    @ReactMethod
    fun saveSecureItem(key: String, value: String, promise: Promise) {
        promise.resolve(RideAssistSecureKeyManager.saveEncryptedValue(reactContext, key, value))
    }

    @ReactMethod
    fun getSecureItem(key: String, promise: Promise) {
        promise.resolve(RideAssistSecureKeyManager.getDecryptedValue(reactContext, key))
    }

    @ReactMethod
    fun removeSecureItem(key: String, promise: Promise) {
        RideAssistSecureKeyManager.removeEncryptedValue(reactContext, key)
        promise.resolve(true)
    }

    @ReactMethod
    fun clearSecureVault(promise: Promise) {
        RideAssistSecureKeyManager.clearVault(reactContext)
        promise.resolve(true)
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for React Native NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for React Native NativeEventEmitter
    }
}
