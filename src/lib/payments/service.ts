/**
 * Payment orchestration. The ONLY way an order/settlement becomes paid is `applyPaymentResult`,
 * which is reached from (a) a signature-verified webhook or (b) a server-side status sync with the gateway.
 * Frontend "success" messages are never trusted.
 */
import crypto from "node:crypto";
import QRCode from "qrcode";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { driverSettlements, orders, paymentSplits, payments, refunds, shops, vendors, webhookEvents } from "@/db/schema";
import { ApiError } from "@/lib/router";
import { fromPaise, toPaise } from "@/lib/money";
import { onOrderPaymentVerified, postLedger, verifyDriverSettlement } from "@/lib/finance";
import { notify, audit } from "@/lib/notify";
import {
  cashfreeConfigured, cfCreateOrder, cfCreateUpiQr, cfGetOrderPayments, cfRefund, onlinePaymentsAvailable, paymentMode, signWebhook, verifyWebhookSignature,
} from "@/lib/payments/cashfree";

type Payment = typeof payments.$inferSelect;

export function publicPayment(p: Payment) {
  return {
    id: p.id, purpose: p.purpose, status: p.status, amount: p.amount, provider: p.provider, gatewayOrderId: p.gatewayOrderId,
    qrImage: p.qrImage, upiIntent: p.upiIntent, paymentSessionId: p.paymentSessionId, failureReason: p.failureReason,
    simulator: p.provider === "SIMULATOR", paidAt: p.paidAt,
  };
}

const baseUrl = () => {
  const configured = process.env.APP_BASE_URL;
  if (!configured && process.env.NODE_ENV === "production") throw new ApiError(503, "APP_BASE_URL must be configured for production payments.");
  if (!configured) return "http://localhost:3000";
  let url: URL;
  try { url = new URL(configured); } catch { throw new ApiError(503, "APP_BASE_URL must be a valid absolute URL."); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new ApiError(503, "APP_BASE_URL must use HTTP or HTTPS.");
  if (url.username || url.password || (process.env.NODE_ENV === "production" && url.protocol !== "https:"))
    throw new ApiError(503, "APP_BASE_URL must be an HTTPS URL without embedded credentials in production.");
  return url.origin;
};

export async function createPayment(p: {
  purpose: "ORDER" | "DRIVER_SETTLEMENT"; orderId?: string; settlementId?: string; amount: string; userId: string; phone: string;
  split?: { vendorProviderId: string; vendorId: string; vendorAmount: string; platformAmount: string };
}): Promise<Payment> {
  if (!onlinePaymentsAvailable()) {
    throw new ApiError(503, paymentMode() === "cashfree"
      ? "Cashfree is selected but its credentials are not configured."
      : "Online payments are disabled in production until a payment provider is configured.");
  }
  const gatewayOrderId = `VK${Date.now().toString(36)}${crypto.randomBytes(4).toString("hex")}`.toUpperCase();
  let provider = "SIMULATOR";
  let sessionId: string | null = `sim_${gatewayOrderId}`;
  let qrImage: string | null = null;
  let upiIntent: string | null = null;

  if (cashfreeConfigured()) {
    provider = "CASHFREE";
    const cfo = await cfCreateOrder({
      orderId: gatewayOrderId, amount: p.amount, customerId: p.userId.replace(/-/g, "").slice(0, 40), phone: p.phone,
      splits: p.split ? [{ vendor_id: p.split.vendorProviderId, amount: Number(p.split.vendorAmount) }] : undefined,
      notifyUrl: `${baseUrl()}/api/v1/payments/webhook`,
      returnUrl: `${baseUrl()}/${p.purpose === "ORDER" ? `orders/${p.orderId}` : "driver/wallet"}`,
    });
    sessionId = cfo.payment_session_id;
    try {
      const qr = await cfCreateUpiQr(cfo.payment_session_id);
      qrImage = qr.qrImage;
      upiIntent = qr.upiIntent;
    } catch (e) {
      console.warn("UPI QR creation failed; falling back to hosted checkout session", e);
    }
  } else {
    // Simulator: QR encodes a standard UPI intent for display only. No real money moves.
    const pa = process.env.PLATFORM_UPI_ID || "villagekart@upi";
    upiIntent = `upi://pay?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent("Village Kart")}&am=${p.amount}&cu=INR&tr=${gatewayOrderId}&tn=${encodeURIComponent("Order " + gatewayOrderId)}`;
    qrImage = await QRCode.toDataURL(upiIntent, { margin: 1, width: 280 });
  }

  return db.transaction(async (tx) => {
    const [row] = await tx.insert(payments).values({
      purpose: p.purpose, orderId: p.orderId, driverSettlementId: p.settlementId, provider, gatewayOrderId, paymentSessionId: sessionId,
      amount: p.amount, status: "PENDING", method: "UPI", qrImage, upiIntent,
    }).returning();
    if (p.split) {
      await tx.insert(paymentSplits).values([
        { paymentId: row.id, orderId: p.orderId, beneficiary: "VENDOR", vendorId: p.split.vendorId, amount: p.split.vendorAmount },
        { paymentId: row.id, orderId: p.orderId, beneficiary: "PLATFORM", amount: p.split.platformAmount },
      ]);
    }
    if (p.settlementId) await tx.update(driverSettlements).set({ paymentId: row.id }).where(eq(driverSettlements.id, p.settlementId));
    return row;
  });
}

/** Create (or reuse a fresh pending) online payment for an order. Only ACTIVE marketplace vendors can be paid online. */
export async function createOrderPayment(orderId: string, customer: { id: string; phone: string }) {
  const [o] = await db.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.customerId, customer.id)));
  if (!o) throw new ApiError(404, "Order not found");
  if (o.paymentMethod !== "ONLINE" || o.status !== "PENDING_PAYMENT") throw new ApiError(400, "This order is not awaiting online payment");
  const [existing] = await db.select().from(payments).where(and(eq(payments.orderId, o.id), eq(payments.status, "PENDING")));
  if (existing && Date.now() - existing.createdAt.getTime() < 15 * 60_000) return existing;
  if (existing) await db.update(payments).set({ status: "FAILED", failureReason: "EXPIRED" }).where(eq(payments.id, existing.id));
  const [v] = await db.select().from(vendors).where(eq(vendors.shopId, o.shopId));
  if (!v || v.status !== "ACTIVE") throw new ApiError(400, "This shop cannot accept online payments right now. Please choose Cash on Delivery.");
  return createPayment({
    purpose: "ORDER", orderId: o.id, amount: o.total, userId: customer.id, phone: o.contactPhone,
    split: {
      vendorProviderId: v.providerVendorId, vendorId: v.id, vendorAmount: o.merchantNet,
      platformAmount: fromPaise(toPaise(o.commissionAmount) + toPaise(o.deliveryFee)),
    },
  });
}

export type PaymentEvent = {
  provider: string; eventId: string; type: string; gatewayOrderId: string; providerPaymentId: string | null;
  status: "SUCCESS" | "FAILED" | "OTHER"; amount: string | null; method?: string | null; message?: string | null; raw: unknown;
};

/** Idempotent, transactional application of a gateway payment event. */
export async function applyPaymentResult(evt: PaymentEvent): Promise<string> {
  return db.transaction(async (tx) => {
    const ins = await tx.insert(webhookEvents).values({
      provider: evt.provider, eventId: evt.eventId, type: evt.type, payload: evt.raw as object,
    }).onConflictDoNothing().returning({ id: webhookEvents.id });
    if (!ins.length) return "duplicate-ignored";

    const [pay] = await tx.select().from(payments).where(eq(payments.gatewayOrderId, evt.gatewayOrderId)).for("update");
    if (!pay) return "unknown-payment";
    if (evt.status === "OTHER") return "ignored";
    if (pay.status === "SUCCESS" || pay.status === "REFUNDED") return "already-processed";

    if (evt.status === "FAILED") {
      await tx.update(payments).set({ status: "FAILED", failureReason: evt.message ?? "Payment failed", providerPaymentId: evt.providerPaymentId }).where(eq(payments.id, pay.id));
      if (pay.orderId) {
        const [o] = await tx.select().from(orders).where(eq(orders.id, pay.orderId));
        if (o) {
          await tx.update(orders).set({ paymentStatus: "FAILED" }).where(and(eq(orders.id, o.id), eq(orders.status, "PENDING_PAYMENT")));
          await notify(o.customerId, { type: "PAYMENT_FAILED", title: "Payment failed", body: `Payment for order ${o.orderNo} failed. You can try again.`, data: { orderId: o.id } }, tx);
        }
      }
      if (pay.driverSettlementId) await tx.update(driverSettlements).set({ status: "FAILED" }).where(and(eq(driverSettlements.id, pay.driverSettlementId), eq(driverSettlements.status, "PENDING")));
      return "failed-recorded";
    }

    // SUCCESS – the amount must exactly match what we asked for.
    if (evt.amount == null || toPaise(evt.amount) !== toPaise(pay.amount)) {
      await tx.update(payments).set({ status: "FAILED", failureReason: `AMOUNT_MISMATCH expected ${pay.amount} got ${evt.amount}` }).where(eq(payments.id, pay.id));
      await audit(null, "PAYMENT_AMOUNT_MISMATCH", "payment", pay.id, { expected: pay.amount, got: evt.amount }, tx);
      return "amount-mismatch";
    }
    await tx.update(payments).set({
      status: "SUCCESS", providerPaymentId: evt.providerPaymentId, method: evt.method ?? pay.method, paidAt: new Date(), failureReason: null,
    }).where(eq(payments.id, pay.id));
    if (pay.purpose === "ORDER" && pay.orderId) {
      await onOrderPaymentVerified(tx, pay.orderId, pay.id, pay.amount);
      await tx.update(paymentSplits).set({ status: "SETTLED" }).where(eq(paymentSplits.paymentId, pay.id));
    } else if (pay.purpose === "DRIVER_SETTLEMENT" && pay.driverSettlementId) {
      await verifyDriverSettlement(tx, pay.driverSettlementId);
    }
    return "success-applied";
  });
}

/** Gateway webhook entry point (signature verified against the raw body). */
export async function handleWebhook(raw: string, timestamp: string | null, signature: string | null) {
  if (!verifyWebhookSignature(raw, timestamp, signature)) throw new ApiError(401, "Invalid webhook signature");
  let body: { type?: string; data?: { order?: { order_id?: string; order_amount?: number | string }; payment?: { cf_payment_id?: string | number; payment_status?: string; payment_amount?: number | string; payment_group?: string; payment_message?: string } } };
  try { body = JSON.parse(raw); } catch { throw new ApiError(400, "Bad payload"); }
  const pay = body.data?.payment;
  const gw = body.data?.order?.order_id;
  if (!gw || !pay) return { result: "ignored" };
  const st = String(pay.payment_status ?? "").toUpperCase();
  const status = st === "SUCCESS" ? "SUCCESS" : st === "FAILED" || st === "USER_DROPPED" ? "FAILED" : "OTHER";
  const result = await applyPaymentResult({
    provider: paymentMode().toUpperCase(), eventId: `${pay.cf_payment_id ?? gw}:${st}`, type: body.type ?? "UNKNOWN",
    gatewayOrderId: gw, providerPaymentId: pay.cf_payment_id != null ? String(pay.cf_payment_id) : null,
    status, amount: pay.payment_amount != null ? String(pay.payment_amount) : null, method: pay.payment_group, message: pay.payment_message, raw: body,
  });
  return { result };
}

/** Actively verify with the gateway (used when the webhook is delayed). No-op in simulator mode. */
export async function syncPayment(paymentId: string) {
  const [p] = await db.select().from(payments).where(eq(payments.id, paymentId));
  if (!p || p.status !== "PENDING" || p.provider !== "CASHFREE" || !cashfreeConfigured()) return p;
  try {
    const list = await cfGetOrderPayments(p.gatewayOrderId);
    const ok = list.find((x) => x.payment_status === "SUCCESS");
    if (ok) {
      await applyPaymentResult({
        provider: "CASHFREE", eventId: `${ok.cf_payment_id}:SUCCESS`, type: "SYNC", gatewayOrderId: p.gatewayOrderId,
        providerPaymentId: String(ok.cf_payment_id), status: "SUCCESS", amount: String(ok.payment_amount), method: ok.payment_group, raw: ok,
      });
    }
  } catch (e) {
    console.warn("syncPayment failed", e);
  }
  const [fresh] = await db.select().from(payments).where(eq(payments.id, paymentId));
  return fresh;
}

/**
 * Sandbox test harness (PAYMENT_MODE=simulator only). It builds a gateway-shaped webhook,
 * SIGNS it with the server-held webhook secret and feeds it through the same verification path as a real webhook.
 */
export async function simulatePayment(paymentId: string, outcome: "SUCCESS" | "FAILED" | "SUCCESS_TWICE") {
  if (paymentMode() !== "simulator" || !onlinePaymentsAvailable()) throw new ApiError(403, "Simulator is disabled");
  const [p] = await db.select().from(payments).where(eq(payments.id, paymentId));
  if (!p || p.provider !== "SIMULATOR") throw new ApiError(404, "Payment not found");
  const raw = JSON.stringify({
    type: outcome === "FAILED" ? "PAYMENT_FAILED_WEBHOOK" : "PAYMENT_SUCCESS_WEBHOOK",
    data: {
      order: { order_id: p.gatewayOrderId, order_amount: Number(p.amount) },
      payment: {
        cf_payment_id: "SIM" + crypto.randomBytes(5).toString("hex"), payment_status: outcome === "FAILED" ? "FAILED" : "SUCCESS",
        payment_amount: Number(p.amount), payment_group: "upi", payment_message: outcome === "FAILED" ? "Simulated failure" : "Simulated success",
      },
    },
  });
  const ts = String(Date.now());
  const sig = signWebhook(raw, ts);
  const results = [await handleWebhook(raw, ts, sig)];
  if (outcome === "SUCCESS_TWICE") results.push(await handleWebhook(raw, ts, sig)); // identical replay → must be ignored
  return results.map((r) => r.result);
}

/** Admin processes a refund request through the gateway (or the simulator) and records it in the ledger. */
export async function processRefund(refundId: string, admin: { id: string; role: string }) {
  const [r] = await db.select().from(refunds).where(eq(refunds.id, refundId));
  if (!r) throw new ApiError(404, "Refund not found");
  if (r.status === "PROCESSED") return r;
  const [p] = await db.select().from(payments).where(eq(payments.id, r.paymentId));
  if (!p) throw new ApiError(409, "Refund payment record is missing");
  if (p.provider === "SIMULATOR" && !onlinePaymentsAvailable()) throw new ApiError(403, "Simulator refunds are disabled in production");
  let providerRefundId = "SIMREF-" + refundId.slice(0, 8);
  if (p.provider === "CASHFREE") {
    if (!cashfreeConfigured()) throw new ApiError(400, "Cashfree is not configured");
    const res = await cfRefund(p.gatewayOrderId, refundId.replace(/-/g, "").slice(0, 40), r.amount, r.reason ?? "Refund");
    providerRefundId = res.cf_refund_id ?? providerRefundId;
  }
  return db.transaction(async (tx) => {
    const [done] = await tx.update(refunds).set({ status: "PROCESSED", processedAt: new Date(), processedBy: admin.id, providerRefundId })
      .where(and(eq(refunds.id, refundId), inArray(refunds.status, ["REQUESTED", "FAILED"]))).returning();
    if (!done) return r;
    await tx.update(payments).set({ status: "REFUNDED" }).where(eq(payments.id, p.id));
    const [o] = await tx.update(orders).set({ paymentStatus: "REFUNDED" }).where(eq(orders.id, r.orderId)).returning();
    await postLedger(tx, "REFUND", toPaise(r.amount), { orderId: r.orderId, paymentId: p.id, shopId: o?.shopId }, `Refund ${o?.orderNo ?? ""}`);
    await notify(o?.customerId, { type: "REFUND", title: "Refund processed", body: `₹${r.amount} refunded for order ${o?.orderNo}.`, data: { orderId: r.orderId } }, tx);
    await audit(admin, "REFUND_PROCESSED", "refund", refundId, { amount: r.amount }, tx);
    return done;
  });
}

export { shops };
