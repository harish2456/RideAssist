# RIDEASSIST — PHASE 2 PAYMENT SECURITY REPORT

**Date:** 2026-12-10  
**Scope:** Workstreams 2, 3, and 4 (Official Razorpay Android SDK, Payment Verification, Webhooks, Financial Audit Trail & Subscription Integrity)

---

## 1. Original Issues & Root Causes

### Issue A: Process-Death Payment Recovery Hole
- **Original issue:** `RazorpayCheckoutActivity.kt` persisted completed SDK payment results (`razorpayOrderId`, `razorpayPaymentId`, `razorpaySignature`) in `RideAssistConfigStore`, but `consumePendingPaymentResult()` was only invoked inside `RazorpayCheckoutScreen`'s `useEffect`.
- **Root cause:** If Android killed the app process during UPI app handoff (GPay/PhonePe/Paytm) and the user reopened RideAssist from the launcher (`Splash -> MainTabs`), `RazorpayCheckoutScreen` never mounted, leaving a captured payment unverified on the client until webhook arrival.

### Issue B: Network Timeout During Verification Misclassified as Payment Failure
- **Original issue:** `RazorpayCheckoutScreen.tsx` wrapped `RideAssistNative.openRazorpayCheckout(...)` and `verifyWithBackend(...)` in a single `try/catch` block.
- **Root cause:** A transient network drop after Razorpay SDK authorization triggered `recordPaymentFailure()` and navigated to `PaymentFailure`, falsely marking an authorized payment as failed and risking double-payment attempts.

### Issue C: Missing Dedicated Append-Only Payment Audit Table & Duplicate Pending-Order Reuse
- **Original issue:** Financial state transitions were logged to stdout/app logs and `admin_audit_logs` (refunds only) rather than a dedicated append-only `payment_audit_logs` database ledger protected by `FORCE ROW LEVEL SECURITY`. Additionally, clients omitting `idempotencyKey` could create multiple pending `'created'` orders for the same plan within minutes, and `payment.dispute.created` webhooks were not audited.

---

## 2. Files Added & Modified

- `backend/migrations/011_phase2_payment_audit.sql` (new)
- `backend/migrations/012_phase2_rls_payment_audit.sql` (new)
- `backend/src/config/database.ts`
- `backend/src/services/paymentService.ts`
- `backend/src/controllers/paymentController.ts`
- `backend/src/routes/paymentRoutes.ts`
- `src/services/api.ts`
- `src/store/useAppStore.ts`
- `src/screens/payments/RazorpayCheckoutScreen.tsx`
- `backend/tests/phase2.hardening.test.ts` (new)
- `backend/tests/p0.realPostgresRls.test.ts`
- `__tests__/rideassist.test.ts`

---

## 3. Fixes Implemented

1. **Official Razorpay Android SDK Confirmed (`com.razorpay:checkout:1.6.40`):**
   - Single payment integration path via `RazorpayCheckoutActivity.kt`; no competing payment implementation and zero Razorpay key secrets in mobile code.
   - Server exclusively determines plan pricing in integer paise (`19900` for Monthly ₹199, `199900` for Yearly ₹1,999).
2. **Cold-Start Process-Death Payment Recovery:**
   - Added `recoverPendingPaymentIfAny()` in `useAppStore.ts` executed automatically inside authenticated `refreshAll()`.
   - Clears stored SDK payment payload ONLY after backend verification succeeds OR returns a permanent 4xx (`400`/`404`/`409`); retains payload across transient network/5xx errors for automatic retry.
3. **Isolated SDK vs. Verification Error Handling (`RazorpayCheckoutScreen.tsx`):**
   - Split `openRazorpayCheckout` `try/catch` from `verifyWithBackend` `try/catch`.
   - Transient verification failures never call `recordPaymentFailure` or route to `PaymentFailure`; instead they display a **VERIFICATION PENDING** state with a **Retry Server Verification** button and explicit warning not to pay twice.
4. **Backend Financial Integrity, Duplicate Order Protection & Audit Ledger:**
   - Added 10-minute duplicate pending-order protection in `createPaymentOrder()` when `idempotencyKey` is omitted (reuses existing `'created'` order for same `user_id` + `plan_code`, returning `idempotentReplay: true`).
   - Added authenticated, user-scoped `GET /api/v1/payments/orders/:orderId/status` for safe client/server payment state reconciliation.
   - Added append-only `payment_audit_logs` table (migration `011`) with `ENABLE` + `FORCE ROW LEVEL SECURITY` and `SELECT, INSERT`-only privileges for `rideassist_app` (migration `012`), recording `order_created`, `signature_failed`, `payment_captured`, `payment_failed`, `webhook_captured`, `webhook_failed`, `refund_initiated`, `refund_processed`, `refund_failed`, and `dispute_created`.
   - Added `payment.dispute.created` handling in `handleRazorpayWebhook()`.
   - Preserved HMAC-SHA256 order & raw-body webhook signature verification, `razorpay_webhook_events` deduplication, integer-paise cumulative refund accounting, over-refund prevention, full-refund subscription revocation, and ES256 signed entitlement leases.

---

## 4. Verification Evidence & Status

| Check | Status | Evidence |
|---|---|---|
| Duplicate pending-order reuse (`idempotentReplay: true`) | **PASS** | `backend/tests/phase2.hardening.test.ts` |
| Order status endpoint ownership isolation (`GET /payments/orders/:orderId/status`) | **PASS** | Owner 200, cross-driver 404 (`phase2.hardening.test.ts`) |
| Append-only `payment_audit_logs` full transition chain (including `payment.dispute.created`) | **PASS** | Verified exact sequence `order_created -> signature_failed -> payment_captured -> dispute_created -> refund_initiated -> refund_processed` |
| Live PostgreSQL 18.7 migrations `001`–`012` + `FORCE RLS` on `payment_audit_logs` | **PASS** | `tests/p0.realPostgresRls.test.ts` 2/2 passed on Neon PG 18.7 (anonymous sees 0, admin INSERT allowed, DELETE denied by PostgreSQL) |
| Payment signature, webhook replay, concurrent/partial/full refunds, integer-paise checks | **PASS** | `p0.securityRemediation.test.ts` (5/5), `phase2.subscriptionsPaymentsRidesAdmin.test.ts` (7/7), `phase6.e2e.security.perf.test.ts` (7/7) |
| Mobile process-death recovery (network retry vs. permanent 4xx clear vs. success) | **PASS** | `__tests__/rideassist.test.ts` (12/12 passed) |
| Live Razorpay Test Mode SDK checkout & live Razorpay webhook delivery | **BLOCKED** | Requires `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and a Razorpay Test Mode dashboard webhook endpoint |

---

## 5. Security Implications

- Subscriptions are never activated from client-side callbacks alone; server-side HMAC-SHA256 verification plus server-to-server Razorpay payment fetch/capture (or verified webhook) is strictly mandatory.
- Even if a compromised application session runs under `rideassist_app`, PostgreSQL `FORCE ROW LEVEL SECURITY` and revoked `UPDATE`/`DELETE` grants prevent tampering with `payment_audit_logs`, `payment_transactions`, `payment_refunds`, and `user_subscriptions`.
