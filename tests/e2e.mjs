/**
 * End-to-end API test against a running server in simulator mode with demo data.
 * Run: BASE_URL=http://localhost:3000 node tests/e2e.mjs
 * Covers: OTP login, RBAC, cart/checkout, COD delivery with OTP, driver dues + blocking, settlement + auto-unlock,
 * online payment (bad signature, failed, success, duplicate webhook), reject + refund, admin finance.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";

const BASE = process.env.BASE_URL || "http://localhost:3000";
let passed = 0;
const step = (name) => console.log(`\n• ${name}`);
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log(`  ✓ ${msg}`); };

async function call(method, path, { body, token, headers = {}, raw } = {}) {
  const res = await fetch(`${BASE}/api/v1/${path}`, {
    method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
async function login(phone, role) {
  const r = await call("POST", "auth/request-otp", { body: { phone } });
  assert.equal(r.status, 200, `request-otp ${phone}: ${JSON.stringify(r.data)}`);
  assert.ok(r.data.devOtp, "EXPOSE_DEV_OTP must be true for e2e");
  const v = await call("POST", "auth/verify-otp", { body: { phone, otp: r.data.devOtp, role, mode: "login" } });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  return v.data.token;
}

if (process.env.E2E_CONFIRM_DEMO_DATA !== "true") {
  throw new Error("Set E2E_CONFIRM_DEMO_DATA=true only when targeting a disposable demo database.");
}
const config = await call("GET", "config");
assert.equal(config.status, 200, "application config should be reachable");
assert.equal(config.data.demo, true, "E2E tests require SEED_DEMO_DATA=true");
assert.equal(config.data.simulatorAllowed, true, "E2E tests require non-production simulator mode");
assert.equal(config.data.devOtpAllowed, true, "E2E tests require EXPOSE_DEV_OTP=true outside production");

step("Separate registration and login");
const newPhone = `6${String(Date.now()).slice(-9)}`;
const unknownLoginOtp = await call("POST", "auth/request-otp", { body: { phone: newPhone } });
assert.equal(unknownLoginOtp.status, 200);
const unregisteredLogin = await call("POST", "auth/verify-otp", { body: { phone: newPhone, otp: unknownLoginOtp.data.devOtp, mode: "login" } });
ok(unregisteredLogin.status === 404 && !unregisteredLogin.data.token, "login does not silently create an account");
const registrationOtp = await call("POST", "auth/request-otp", { body: { phone: newPhone } });
assert.equal(registrationOtp.status, 200);
const registration = await call("POST", "auth/verify-otp", { body: { phone: newPhone, otp: registrationOtp.data.devOtp, name: "E2E Test Customer", role: "CUSTOMER", mode: "register" } });
ok(registration.status === 200 && registration.data.isNew && registration.data.user.role === "CUSTOMER", "registration creates the selected account type");
const existingLoginOtp = await call("POST", "auth/request-otp", { body: { phone: newPhone } });
assert.equal(existingLoginOtp.status, 200);
const existingLogin = await call("POST", "auth/verify-otp", { body: { phone: newPhone, otp: existingLoginOtp.data.devOtp, mode: "login" } });
ok(existingLogin.status === 200 && !existingLogin.data.isNew, "registered accounts can subsequently log in");

const C = process.env.CENTER || { lat: 26.9, lng: 80.95 };
const customer = await login("9000000010", "CUSTOMER");
const shopT = await login("9000000021", "SHOPKEEPER");
const driverT = await login("9000000031", "DELIVERY_PARTNER");
const adminT = await login(process.env.ADMIN_PHONE || "9000000001", "CUSTOMER");

step("Authentication & role-based access");
ok((await call("GET", "me")).status === 401, "unauthenticated /me → 401");
ok((await call("GET", "admin/stats", { token: customer })).status === 403, "customer cannot open admin API");
ok((await call("GET", "shop/dashboard", { token: customer })).status === 403, "customer cannot open shop API");
ok((await call("GET", "driver/wallet", { token: shopT })).status === 403, "shopkeeper cannot open driver API");
const roleOtp = await call("POST", "auth/request-otp", { body: { phone: "9000000021" } });
assert.equal(roleOtp.status, 200);
assert.ok(roleOtp.data.devOtp, "EXPOSE_DEV_OTP must be true for e2e");
const wrongPortal = await call("POST", "auth/verify-otp", { body: { phone: "9000000021", otp: roleOtp.data.devOtp, role: "DELIVERY_PARTNER" } });
ok(wrongPortal.status === 409 && !wrongPortal.data.token && /registered as shopkeeper/.test(wrongPortal.data.error), "shopkeeper number is rejected with clear driver-login guidance");
ok((await call("POST", "auth/verify-otp", { body: { phone: "9000000010", otp: "000000" } })).status === 400, "wrong OTP rejected");
ok((await call("GET", "admin/stats", { token: adminT })).status === 200, "admin can open admin API");

step("Shop discovery & search");
const shops = (await call("GET", `shops?lat=${C.lat + 0.012}&lng=${C.lng + 0.01}`)).data.shops;
const sharma = shops.find((s) => s.name === "Sharma Kirana Store");
ok(!!sharma && sharma.delivers, "nearby shop found and delivers to customer");
ok(!shops.some((s) => s.name === "New Style Garments"), "unapproved shop is hidden from customers");
const found = (await call("GET", `products?q=dal&lat=${C.lat + 0.012}&lng=${C.lng + 0.01}`)).data.products;
ok(found.some((p) => /Toor Dal/.test(p.name)), "product search works");
const products = (await call("GET", `shops/${sharma.id}`)).data.products;
const atta = products.find((p) => /Atta/.test(p.name)), sugar = products.find((p) => /Sugar/.test(p.name));

step("Cart (single-shop rule) & checkout totals");
await call("DELETE", "cart", { token: customer });
ok((await call("POST", "cart/items", { token: customer, body: { productId: atta.id, quantity: 2 } })).status === 200, "add to cart");
const other = (await call("GET", `products?q=Potato`)).data.products[0];
const mix = await call("POST", "cart/items", { token: customer, body: { productId: other.id } });
ok(mix.status === 409 && mix.data.code === "DIFFERENT_SHOP", "cannot mix products from two shops");
await call("POST", "cart/items", { token: customer, body: { productId: sugar.id, quantity: 1 } });
const addr = (await call("GET", "addresses", { token: customer })).data.addresses[0];
const cart = (await call("GET", `cart?addressId=${addr.id}`, { token: customer })).data.cart;
const expectedSub = (Number(atta.price) * 2 + Number(sugar.price)).toFixed(2);
ok(cart.amounts.subtotal === expectedSub, `server computed subtotal ₹${expectedSub}`);
ok(Number(cart.amounts.deliveryFee) > 0 && cart.canCheckout, "delivery fee computed from distance");

step("Cash on Delivery order → shop → driver → OTP delivery");
const placed = await call("POST", "orders", { token: customer, body: { addressId: addr.id, contactPhone: "9000000010", paymentMethod: "COD", instructions: "Call at gate" } });
ok(placed.status === 200 && !placed.data.payment, "COD order placed");
const orderId = placed.data.orderId;
const od = (await call("GET", `orders/${orderId}`, { token: customer })).data;
ok(od.order.status === "NEW" && od.order.paymentStatus === "COD_PENDING", "order is NEW, COD pending");
ok((await call("POST", `shop/orders/${orderId}/action`, { token: shopT, body: { action: "PREPARING" } })).status === 409, "cannot prepare before accepting");
ok((await call("POST", `shop/orders/${orderId}/action`, { token: shopT, body: { action: "ACCEPT" } })).status === 200, "shop accepts");
// driver goes online next to the shop
const drv0 = (await call("GET", "driver/me", { token: driverT })).data;
const owedBefore = Number(drv0.wallet.outstandingDues);
ok(!drv0.block.blocked, "driver starts unblocked");
await call("POST", "driver/status", { token: driverT, body: { online: true, lat: C.lat + 0.005, lng: C.lng + 0.002 } });
await call("POST", "driver/location", { token: driverT, body: { lat: C.lat + 0.005, lng: C.lng + 0.002 } });
let offers = (await call("GET", "driver/offers", { token: driverT })).data.offers;
ok(offers.length === 1, "nearest eligible driver receives the offer");
ok((await call("POST", `driver/offers/${offers[0].id}/accept`, { token: driverT, body: {} })).status === 200, "driver accepts offer");
ok((await call("POST", `driver/offers/${offers[0].id}/accept`, { token: driverT, body: {} })).status === 409, "offer cannot be accepted twice");
ok((await call("POST", `driver/orders/${orderId}/pickup`, { token: driverT, body: {} })).status === 409, "cannot pick up before shop marks ready");
await call("POST", `shop/orders/${orderId}/action`, { token: shopT, body: { action: "READY" } });
ok((await call("POST", `driver/orders/${orderId}/pickup`, { token: driverT, body: {} })).status === 200, "driver picks up");
ok((await call("POST", `driver/orders/${orderId}/deliver`, { token: driverT, body: { otp: "0000".replace(/0/g, od.order.deliveryOtp[0] === "0" ? "1" : "0") } })).status === 400, "wrong delivery OTP rejected");
const del = await call("POST", `driver/orders/${orderId}/deliver`, { token: driverT, body: { otp: od.order.deliveryOtp } });
ok(del.status === 200, "delivered with customer OTP");

step("COD cash split & driver dues");
const total = Number(od.order.total);
const w = (await call("GET", "driver/wallet", { token: driverT })).data;
const cc = w.cashCollections.find((c) => c.orderId === orderId);
ok(!!cc, "cash collection record created");
ok(Math.abs(Number(cc.driverEarning) + Number(cc.platformDue) + Number(cc.merchantNet) - total) < 0.001, `₹${total} = driver ₹${cc.driverEarning} + platform ₹${cc.platformDue} + shop ₹${cc.merchantNet}`);
ok(Number(w.wallet.outstandingDues) - owedBefore === Number(cc.platformDue), "driver dues increased by exactly the platform's share");
ok(w.block.blocked, "driver is blocked while dues are unpaid");
ok(w.merchantCashToHandOver.some((m) => m.orderNo === od.order.orderNo), "shop's COD cash is in the separate merchant ledger");
const nextOffers = (await call("GET", "driver/offers", { token: driverT })).data;
ok(nextOffers.offers.length === 0 && nextOffers.block.blocked, "blocked driver receives no offers");

step("Driver settlement with verified payment → automatic unlock");
const settle = await call("POST", "driver/settle", { token: driverT, body: {} });
ok(settle.status === 200 && settle.data.payment.qrImage, "settlement payment + UPI QR created");
let st = (await call("GET", `driver/settlements/${settle.data.settlementId}`, { token: driverT })).data;
ok(st.settlement.status === "PENDING" && st.block.blocked, "still restricted until the gateway confirms");
const sim = await call("POST", "payments/simulate", { token: driverT, body: { paymentId: settle.data.payment.id, outcome: "SUCCESS_TWICE" } });
ok(sim.data.results[0] === "success-applied" && sim.data.results[1] === "duplicate-ignored", "duplicate webhook is ignored (idempotent)");
st = (await call("GET", `driver/settlements/${settle.data.settlementId}`, { token: driverT })).data;
ok(st.settlement.status === "VERIFIED" && !st.block.blocked, "settlement VERIFIED and driver unlocked");
const w2 = (await call("GET", "driver/wallet", { token: driverT })).data;
ok(Number(w2.wallet.outstandingDues) === owedBefore, "dues back to previous balance exactly once");

step("Merchant confirms COD cash");
ok((await call("POST", `shop/cash/${orderId}/confirm`, { token: shopT, body: {} })).status === 200, "shopkeeper confirms cash received");
ok((await call("POST", `shop/cash/${orderId}/confirm`, { token: shopT, body: {} })).status === 409, "cannot confirm twice");

step("Online payment: signature, failure, success, refund");
await call("POST", "cart/items", { token: customer, body: { productId: atta.id, quantity: 1 } });
const o2 = await call("POST", "orders", { token: customer, body: { addressId: addr.id, contactPhone: "9000000010", paymentMethod: "ONLINE" } });
ok(o2.status === 200 && o2.data.payment?.status === "PENDING", "online order created with pending payment");
const o2d = (await call("GET", `orders/${o2.data.orderId}`, { token: customer })).data;
ok(o2d.order.status === "PENDING_PAYMENT", "order NOT paid until verified");
const bad = await call("POST", "payments/webhook", { headers: { "x-webhook-timestamp": String(Date.now()), "x-webhook-signature": crypto.randomBytes(8).toString("base64") }, raw: JSON.stringify({ data: { order: { order_id: o2.data.payment.gatewayOrderId }, payment: { cf_payment_id: "FAKE1", payment_status: "SUCCESS", payment_amount: Number(o2d.order.total) } } }) });
ok(bad.status === 401, "forged webhook (bad signature) rejected");
ok((await call("GET", `orders/${o2.data.orderId}`, { token: customer })).data.order.status === "PENDING_PAYMENT", "forged webhook did not mark order paid");
await call("POST", "payments/simulate", { token: customer, body: { paymentId: o2.data.payment.id, outcome: "FAILED" } });
const afterFail = (await call("GET", `orders/${o2.data.orderId}`, { token: customer })).data;
ok(afterFail.order.status === "PENDING_PAYMENT" && afterFail.payment.status === "FAILED", "failed payment recorded, order stays unpaid");
const retry = await call("POST", `orders/${o2.data.orderId}/pay`, { token: customer, body: {} });
ok(retry.status === 200 && retry.data.payment.id !== o2.data.payment.id, "customer can retry with a new payment");
await call("POST", "payments/simulate", { token: customer, body: { paymentId: retry.data.payment.id, outcome: "SUCCESS" } });
const paid = (await call("GET", `orders/${o2.data.orderId}`, { token: customer })).data;
ok(paid.order.status === "NEW" && paid.order.paymentStatus === "PAID", "verified payment → order PAID and NEW");
const pay = await call("GET", "admin/payments", { token: adminT });
ok(pay.data.payments.every((p) => !p.qrImage && !p.paymentSessionId), "admin payment list exposes no gateway session data");
const rej = await call("POST", `shop/orders/${o2.data.orderId}/reject`, { token: shopT, body: { reason: "Out of stock" } });
ok(rej.status === 200, "shop rejects the paid order");
const rf = (await call("GET", "admin/refunds", { token: adminT })).data.refunds.find((r) => r.orderNo === paid.order.orderNo);
ok(rf && rf.status === "REQUESTED", "refund request created automatically");
ok((await call("POST", `admin/refunds/${rf.id}/process`, { token: adminT, body: {} })).status === 200, "admin processes refund");
ok((await call("GET", `orders/${o2.data.orderId}`, { token: customer })).data.order.paymentStatus === "REFUNDED", "order marked REFUNDED");

step("Admin dashboards");
const fin = (await call("GET", "admin/finance", { token: adminT })).data.totals;
ok(Number(fin.codCollections) > 0 && Number(fin.platformCommissions) >= 0 && Number(fin.refunds) > 0, "finance ledgers populated");
const stats = (await call("GET", "admin/stats", { token: adminT })).data;
ok(stats.orders.completed >= 1 && stats.customers >= 1, "dashboard stats");

console.log(`\nAll ${passed} checks passed ✅`);
