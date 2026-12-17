/**
 * Cashfree Payments + Easy Split client (server-side only; secrets never reach the browser).
 * NOTE: Easy Split (marketplace vendor onboarding) must be enabled on your Cashfree account by Cashfree.
 * Verify field names against the current docs (https://docs.cashfree.com) before going live.
 */
import crypto from "node:crypto";

const API_VERSION = "2023-08-01";
export const paymentMode = () => (process.env.PAYMENT_MODE === "cashfree" ? "cashfree" : "simulator") as "cashfree" | "simulator";
export const cashfreeConfigured = () => paymentMode() === "cashfree" && !!process.env.CASHFREE_APP_ID && !!process.env.CASHFREE_SECRET_KEY;
const validAppBaseUrl = (nodeEnv: string | undefined) => {
  const configured = process.env.APP_BASE_URL;
  if (!configured) return nodeEnv !== "production";
  try {
    const url = new URL(configured);
    return !url.username && !url.password &&
      (url.protocol === "http:" || url.protocol === "https:") &&
      (nodeEnv !== "production" || url.protocol === "https:");
  } catch {
    return false;
  }
};
export const onlinePaymentsAvailable = (nodeEnv = process.env.NODE_ENV) => {
  if (paymentMode() === "cashfree") return cashfreeConfigured() && validAppBaseUrl(nodeEnv);
  return nodeEnv !== "production";
};
const base = () => (process.env.CASHFREE_ENV === "production" ? "https://api.cashfree.com" : "https://sandbox.cashfree.com");

async function cf<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(base() + path, {
    method,
    headers: {
      "content-type": "application/json",
      "x-api-version": API_VERSION,
      "x-client-id": process.env.CASHFREE_APP_ID!,
      "x-client-secret": process.env.CASHFREE_SECRET_KEY!,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let json: unknown = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* non-JSON */ }
  if (!res.ok) throw new Error(`Cashfree ${method} ${path} failed (${res.status}): ${(json as { message?: string }).message ?? text.slice(0, 200)}`);
  return json as T;
}

export async function cfCreateOrder(p: {
  orderId: string; amount: string; customerId: string; phone: string;
  splits?: { vendor_id: string; amount: number }[]; notifyUrl: string; returnUrl: string;
}) {
  return cf<{ payment_session_id: string; cf_order_id: string }>("POST", "/pg/orders", {
    order_id: p.orderId,
    order_amount: Number(p.amount),
    order_currency: "INR",
    customer_details: { customer_id: p.customerId, customer_phone: p.phone },
    order_meta: { notify_url: p.notifyUrl, return_url: p.returnUrl },
    ...(p.splits?.length ? { order_splits: p.splits } : {}),
  });
}

/** Ask the gateway for a dynamic UPI QR for an existing order session. */
export async function cfCreateUpiQr(sessionId: string): Promise<{ qrImage: string | null; upiIntent: string | null }> {
  const r = await cf<{ data?: { payload?: { qrcode?: string; default?: string } } }>("POST", "/pg/orders/sessions", {
    payment_session_id: sessionId,
    payment_method: { upi: { channel: "qrcode" } },
  });
  const qr = r.data?.payload?.qrcode ?? null;
  return { qrImage: qr ? (qr.startsWith("data:") ? qr : `data:image/png;base64,${qr}`) : null, upiIntent: r.data?.payload?.default ?? null };
}

export async function cfGetOrderPayments(orderId: string) {
  return cf<{ cf_payment_id: string | number; payment_status: string; payment_amount: number; payment_group?: string }[]>(
    "GET", `/pg/orders/${encodeURIComponent(orderId)}/payments`);
}

export async function cfRefund(orderId: string, refundId: string, amount: string, note: string) {
  return cf<{ cf_refund_id?: string; refund_status?: string }>("POST", `/pg/orders/${encodeURIComponent(orderId)}/refunds`, {
    refund_id: refundId, refund_amount: Number(amount), refund_note: note,
  });
}

export async function cfCreateVendor(v: {
  vendorId: string; name: string; email: string; phone: string;
  bank: { account_number: string; account_holder: string; ifsc: string }; upi?: { vpa: string; account_holder: string };
  pan?: string | null; gst?: string | null;
}) {
  return cf<{ vendor_id: string; status: string; remarks?: string }>("POST", "/pg/easy-split/vendors", {
    vendor_id: v.vendorId, status: "ACTIVE", name: v.name, email: v.email, phone: v.phone,
    verify_account: true, dashboard_access: false, schedule_option: 1,
    bank: v.bank, ...(v.upi ? { upi: v.upi } : {}),
    kyc_details: { account_type: "Proprietorship", business_type: "Retail", ...(v.pan ? { pan: v.pan } : {}), ...(v.gst ? { gst: v.gst } : {}) },
  });
}
export async function cfGetVendor(vendorId: string) {
  return cf<{ vendor_id: string; status: string; remarks?: string }>("GET", `/pg/easy-split/vendors/${encodeURIComponent(vendorId)}`);
}

/** Webhook signature: base64(HMAC_SHA256(timestamp + rawBody, secret)). */
export function webhookSecret(): string {
  if (paymentMode() === "cashfree") return process.env.CASHFREE_WEBHOOK_SECRET || process.env.CASHFREE_SECRET_KEY || "";
  return crypto.createHash("sha256").update("sim-webhook:" + (process.env.JWT_SECRET ?? "")).digest("hex");
}
export function signWebhook(raw: string, timestamp: string, secret = webhookSecret()): string {
  return crypto.createHmac("sha256", secret).update(timestamp + raw).digest("base64");
}
export function verifyWebhookSignature(raw: string, timestamp: string | null, signature: string | null): boolean {
  const secret = webhookSecret();
  if (!secret || !timestamp || !signature) return false;
  const expected = Buffer.from(signWebhook(raw, timestamp, secret));
  const given = Buffer.from(signature);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

export function mapVendorStatus(s: string): "VERIFICATION_PENDING" | "KYC_PENDING" | "VERIFIED" | "REJECTED" | "ACTIVE" | "SUSPENDED" {
  const u = s.toUpperCase();
  if (u.includes("REJECT") || u.includes("FAIL")) return "REJECTED";
  if (u.includes("BLOCK") || u.includes("SUSPEND") || u.includes("INACTIVE")) return "SUSPENDED";
  if (u.includes("KYC")) return "KYC_PENDING";
  if (u === "ACTIVE") return "ACTIVE";
  if (u.includes("VERIFIED")) return "VERIFIED";
  return "VERIFICATION_PENDING";
}
