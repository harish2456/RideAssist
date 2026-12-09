package com.rideassist.app

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import com.razorpay.Checkout
import com.razorpay.PaymentData
import com.razorpay.PaymentResultWithDataListener
import org.json.JSONObject

/**
 * Official Razorpay Android Checkout SDK Activity implementing PaymentResultWithDataListener.
 * Handles UPI app handoff, 3DS card challenges, and persists verified SDK output for process-death recovery.
 */
class RazorpayCheckoutActivity : AppCompatActivity(), PaymentResultWithDataListener {
    companion object {
        const val EXTRA_KEY_ID = "keyId"
        const val EXTRA_ORDER_ID = "orderId"
        const val EXTRA_AMOUNT_PAISE = "amountPaise"
        const val EXTRA_CURRENCY = "currency"
        const val EXTRA_PLAN_NAME = "planName"
        const val EXTRA_DRIVER_NAME = "driverName"
        const val EXTRA_DRIVER_PHONE = "driverPhone"
        const val EXTRA_DRIVER_EMAIL = "driverEmail"

        const val RESULT_ORDER_ID = "razorpayOrderId"
        const val RESULT_PAYMENT_ID = "razorpayPaymentId"
        const val RESULT_SIGNATURE = "razorpaySignature"
        const val RESULT_ERROR_MESSAGE = "errorMessage"

        private const val STATE_LAUNCHED = "checkout_launched"
    }

    private var orderId: String = ""
    private var checkoutLaunched = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Checkout.preload(applicationContext)
        orderId = intent.getStringExtra(EXTRA_ORDER_ID).orEmpty()
        checkoutLaunched = savedInstanceState?.getBoolean(STATE_LAUNCHED, false) ?: false

        if (!checkoutLaunched) {
            checkoutLaunched = true
            launchRazorpaySdk()
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean(STATE_LAUNCHED, checkoutLaunched)
    }

    private fun launchRazorpaySdk() {
        val keyId = intent.getStringExtra(EXTRA_KEY_ID).orEmpty()
        val amountPaise = intent.getIntExtra(EXTRA_AMOUNT_PAISE, 0)
        val currency = intent.getStringExtra(EXTRA_CURRENCY) ?: "INR"
        val planName = intent.getStringExtra(EXTRA_PLAN_NAME) ?: "RideAssist Subscription"
        val driverName = intent.getStringExtra(EXTRA_DRIVER_NAME).orEmpty()
        val driverPhone = intent.getStringExtra(EXTRA_DRIVER_PHONE).orEmpty()
        val driverEmail = intent.getStringExtra(EXTRA_DRIVER_EMAIL).orEmpty()

        if (keyId.isBlank() || orderId.isBlank() || amountPaise <= 0) {
            finishWithError("Invalid Razorpay checkout parameters.")
            return
        }

        try {
            val checkout = Checkout()
            checkout.setKeyID(keyId)

            val options = JSONObject().apply {
                put("name", "RideAssist")
                put("description", planName)
                put("order_id", orderId)
                put("currency", currency)
                put("amount", amountPaise)
                put("theme", JSONObject().apply { put("color", "#2563EB") })
                put("prefill", JSONObject().apply {
                    if (driverName.isNotBlank()) put("name", driverName)
                    if (driverPhone.isNotBlank()) put("contact", driverPhone)
                    if (driverEmail.isNotBlank()) put("email", driverEmail)
                })
            }

            checkout.open(this, options)
        } catch (ex: Exception) {
            finishWithError(ex.message ?: "Failed to open Razorpay Checkout.")
        }
    }

    override fun onPaymentSuccess(razorpayPaymentId: String?, paymentData: PaymentData?) {
        val resolvedOrderId = paymentData?.orderId ?: orderId
        val resolvedPaymentId = paymentData?.paymentId ?: razorpayPaymentId.orEmpty()
        val resolvedSignature = paymentData?.signature.orEmpty()

        // Persist result so JS can recover & verify with backend even if OS killed the React Activity
        RideAssistConfigStore.savePendingPaymentResult(
            this,
            resolvedOrderId,
            resolvedPaymentId,
            resolvedSignature
        )

        val data = Intent().apply {
            putExtra(RESULT_ORDER_ID, resolvedOrderId)
            putExtra(RESULT_PAYMENT_ID, resolvedPaymentId)
            putExtra(RESULT_SIGNATURE, resolvedSignature)
        }
        setResult(Activity.RESULT_OK, data)
        finish()
    }

    override fun onPaymentError(code: Int, description: String?, paymentData: PaymentData?) {
        finishWithError(description ?: "Razorpay payment cancelled or failed (code $code).")
    }

    private fun finishWithError(message: String) {
        val data = Intent().apply { putExtra(RESULT_ERROR_MESSAGE, message) }
        setResult(Activity.RESULT_CANCELED, data)
        finish()
    }
}
