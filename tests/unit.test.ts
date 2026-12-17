/**
 * Unit tests for pure business logic (money, commission, COD split, signatures, geo).
 * Run: JWT_SECRET=test-secret-123456 npx tsx --test tests/unit.test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fromPaise, pctOf, toPaise } from "../src/lib/money";
import { computeAmounts, resolveCommission } from "../src/lib/pricing";
import { deliveryFeeFor, haversineKm, isOpenNow } from "../src/lib/geo";
import { onlinePaymentsAvailable, signWebhook, verifyWebhookSignature, mapVendorStatus } from "../src/lib/payments/cashfree";
import { safeInternalPath } from "../src/lib/safe-redirect";
import { isOwnedPrivateUploadUrl, isPublicImageUploadUrl } from "../src/lib/upload-references";

process.env.JWT_SECRET ||= "test-secret-123456";
const S = { tax_pct: 0, driver_share_pct: 70 };

test("money helpers use exact paise arithmetic", () => {
  assert.equal(toPaise("0.1") + toPaise("0.2"), 30);
  assert.equal(fromPaise(12345), "123.45");
  assert.equal(pctOf(100000, 3), 3000);
});

test("₹1000 order at 3% commission: shop gets ₹970, platform ₹30", () => {
  const a = computeAmounts([{ price: "1000", mrp: "1000", qty: 1 }], 30, 3, S);
  assert.equal(a.subtotal, "1000.00");
  assert.equal(a.commissionAmount, "30.00");
  assert.equal(a.merchantNet, "970.00");
  assert.equal(a.total, "1030.00"); // delivery charged separately
  assert.equal(a.driverEarning, "21.00");
  assert.equal(a.platformDeliveryShare, "9.00");
});

test("discount is MRP − selling price", () => {
  const a = computeAmounts([{ price: "80", mrp: "100", qty: 2 }], 20, 3, S);
  assert.equal(a.discountTotal, "40.00");
  assert.equal(a.subtotal, "160.00");
});

test("COD split invariant: driver earning + platform due + merchant net == cash collected", () => {
  for (let i = 0; i < 500; i++) {
    const price = (Math.random() * 900 + 1).toFixed(2), qty = 1 + Math.floor(Math.random() * 5), fee = Math.floor(Math.random() * 90) + 10;
    const pct = Math.round(Math.random() * 100) / 10, tax = [0, 5, 12][i % 3];
    const a = computeAmounts([{ price, mrp: price, qty }], fee, pct, { tax_pct: tax, driver_share_pct: 66.67 });
    const total = toPaise(a.total);
    const sum = toPaise(a.driverEarning) + (toPaise(a.platformDeliveryShare) + toPaise(a.commissionAmount)) + toPaise(a.merchantNet);
    assert.equal(sum, total);
  }
});

test("commission precedence: promo > shop > category > global", () => {
  const future = new Date(Date.now() + 86400000), past = new Date(Date.now() - 86400000);
  const base = { commissionPct: null, promoCommissionPct: null, promoCommissionUntil: null };
  assert.deepEqual(resolveCommission(base, null, 3), { pct: 3, source: "GLOBAL" });
  assert.deepEqual(resolveCommission(base, "5.00", 3), { pct: 5, source: "CATEGORY" });
  assert.deepEqual(resolveCommission({ ...base, commissionPct: "2.00" }, "5.00", 3), { pct: 2, source: "SHOP" });
  assert.deepEqual(resolveCommission({ commissionPct: "2.00", promoCommissionPct: "1.00", promoCommissionUntil: future }, "5.00", 3), { pct: 1, source: "PROMO" });
  assert.equal(resolveCommission({ commissionPct: "2.00", promoCommissionPct: "1.00", promoCommissionUntil: past }, "5.00", 3).source, "SHOP"); // expired promo
});

test("distance-based delivery fee tiers", () => {
  const tiers = [{ upToKm: 1, fee: 20 }, { upToKm: 3, fee: 30 }, { upToKm: 6, fee: 50 }];
  assert.equal(deliveryFeeFor(0.4, tiers), 20);
  assert.equal(deliveryFeeFor(2.5, tiers), 30);
  assert.equal(deliveryFeeFor(6, tiers), 50);
  assert.equal(deliveryFeeFor(6.1, tiers), null);
});

test("haversine and opening hours", () => {
  assert.ok(Math.abs(haversineKm(26.9, 80.95, 26.91, 80.95) - 1.11) < 0.05);
  const noon = new Date("2025-01-01T06:30:00Z"); // 12:00 IST
  assert.equal(isOpenNow({ isOpen: true, opensAt: "09:00", closesAt: "21:00" }, noon), true);
  assert.equal(isOpenNow({ isOpen: true, opensAt: "13:00", closesAt: "21:00" }, noon), false);
  assert.equal(isOpenNow({ isOpen: false, opensAt: "00:00", closesAt: "23:59" }, noon), false);
});

test("webhook signature verification rejects tampering", () => {
  const raw = JSON.stringify({ data: { order: { order_id: "X1" }, payment: { payment_status: "SUCCESS", payment_amount: 100 } } });
  const ts = String(Date.now());
  const sig = signWebhook(raw, ts);
  assert.equal(verifyWebhookSignature(raw, ts, sig), true);
  assert.equal(verifyWebhookSignature(raw.replace("100", "1"), ts, sig), false);
  assert.equal(verifyWebhookSignature(raw, ts + "1", sig), false);
  assert.equal(verifyWebhookSignature(raw, ts, null), false);
  assert.equal(verifyWebhookSignature(raw, null, sig), false);
});

test("vendor status mapping", () => {
  assert.equal(mapVendorStatus("ACTIVE"), "ACTIVE");
  assert.equal(mapVendorStatus("KYC_PENDING"), "KYC_PENDING");
  assert.equal(mapVendorStatus("BANK_VERIFICATION_FAILED"), "REJECTED");
  assert.equal(mapVendorStatus("BLOCKED"), "SUSPENDED");
});

test("online payment simulator is unavailable in production", () => {
  const originalMode = process.env.PAYMENT_MODE;
  const originalAppId = process.env.CASHFREE_APP_ID;
  const originalSecret = process.env.CASHFREE_SECRET_KEY;
  try {
    process.env.PAYMENT_MODE = "simulator";
    delete process.env.CASHFREE_APP_ID;
    delete process.env.CASHFREE_SECRET_KEY;
    assert.equal(onlinePaymentsAvailable("production"), false);
    assert.equal(onlinePaymentsAvailable("development"), true);
    process.env.PAYMENT_MODE = "cashfree";
    assert.equal(onlinePaymentsAvailable("development"), false);
  } finally {
    if (originalMode === undefined) delete process.env.PAYMENT_MODE;
    else process.env.PAYMENT_MODE = originalMode;
    if (originalAppId === undefined) delete process.env.CASHFREE_APP_ID;
    else process.env.CASHFREE_APP_ID = originalAppId;
    if (originalSecret === undefined) delete process.env.CASHFREE_SECRET_KEY;
    else process.env.CASHFREE_SECRET_KEY = originalSecret;
  }
});

test("login return path only accepts same-origin local paths", () => {
  assert.equal(safeInternalPath("/checkout?step=2", "https://shop.example"), "/checkout?step=2");
  assert.equal(safeInternalPath("https://evil.example", "https://shop.example"), null);
  assert.equal(safeInternalPath("//evil.example/path", "https://shop.example"), null);
  assert.equal(safeInternalPath("/\\\\evil.example", "https://shop.example"), null);
});

test("upload references keep private documents owner-scoped and product images public", () => {
  assert.equal(isOwnedPrivateUploadUrl("/api/v1/files/private/user-1_doc.pdf", "user-1"), true);
  assert.equal(isOwnedPrivateUploadUrl("/api/v1/files/private/user-2_doc.pdf", "user-1"), false);
  assert.equal(isOwnedPrivateUploadUrl("/api/v1/files/doc.jpg", "user-1"), false);
  assert.equal(isPublicImageUploadUrl("/api/v1/files/abc-123.webp"), true);
  assert.equal(isPublicImageUploadUrl("/api/v1/files/private/user-1_doc.pdf"), false);
});
