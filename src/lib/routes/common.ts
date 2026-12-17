/**
 * Shared REST API (customer + common). Same endpoints serve the website and mobile apps.
 * Portal-specific APIs live in routes/shop.ts, routes/driver.ts and routes/admin.ts.
 */
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  addresses, cartItems, carts, customerProfiles, deliveryPartners, driverSettlements, inventory, notifications, orders, payments,
  products, reviews, shops, supportTickets, users, otpCodes,
} from "@/db/schema";
import { ApiError, Router, phoneRe } from "@/lib/router";
import { hashOtp, randomDigits, signToken, isStaff } from "@/lib/auth";
import { rateLimit } from "@/lib/ratelimit";
import { ensureSeeded } from "@/lib/seed";
import { DEFAULT_LOC, getProduct, homeFeed, listCategories, listProducts, listShops, type Loc } from "@/lib/catalog";
import { cancelOrder, cartContext, expireStaleOrders, getOrderDetail, placeOrder } from "@/lib/orders";
import { createOrderPayment, handleWebhook, publicPayment, simulatePayment, syncPayment } from "@/lib/payments/service";
import { onlinePaymentsAvailable, paymentMode } from "@/lib/payments/cashfree";
import { saveUpload, readUpload } from "@/lib/storage";
import { getSettings } from "@/lib/settings";
import { audit } from "@/lib/notify";

export const router = new Router();
const r = router;
const phone = z.string().regex(phoneRe, "Enter a valid 10-digit mobile number");
const locOf = (u: URL): Loc => {
  const lat = parseFloat(u.searchParams.get("lat") ?? ""), lng = parseFloat(u.searchParams.get("lng") ?? "");
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};
const safeUser = (u: typeof users.$inferSelect) => ({ id: u.id, phone: u.phone, name: u.name, role: u.role, language: u.language, avatarUrl: u.avatarUrl });

// ───────────── Auth (mobile number + OTP) ─────────────
r.post("auth/request-otp", "public", async (c) => {
  await ensureSeeded();
  const { phone: ph } = await c.body(z.object({ phone }));
  if (!rateLimit(`otp-ip:${c.ip}`, 15, 10 * 60_000) || !rateLimit(`otp-ph:${ph}`, 4, 10 * 60_000)) throw new ApiError(429, "Too many OTP requests. Please wait a few minutes.");
  const code = randomDigits(6);
  const expose = process.env.NODE_ENV !== "production" && process.env.EXPOSE_DEV_OTP === "true";
  if (!expose) throw new ApiError(503, "SMS OTP delivery is not configured. Enable OTP exposure only for local development.");
  await db.insert(otpCodes).values({ phone: ph, codeHash: hashOtp(ph, code), expiresAt: new Date(Date.now() + 5 * 60_000) });
  return { ok: true, devOtp: code };
});

r.post("auth/verify-otp", "public", async (c) => {
  const b = await c.body(z.object({
    phone, otp: z.string().length(6), name: z.string().trim().min(2).max(80).optional(),
    role: z.enum(["CUSTOMER", "SHOPKEEPER", "DELIVERY_PARTNER"]).optional(),
    mode: z.enum(["login", "register"]).default("login"),
  }));
  if (!rateLimit(`verify:${b.phone}`, 10, 10 * 60_000)) throw new ApiError(429, "Too many attempts. Please wait.");
  const [rec] = await db.select().from(otpCodes).where(and(eq(otpCodes.phone, b.phone), sql`${otpCodes.consumedAt} is null`)).orderBy(desc(otpCodes.createdAt)).limit(1);
  if (!rec || rec.expiresAt < new Date()) throw new ApiError(400, "OTP expired. Please request a new one.");
  if (rec.attempts >= 5) throw new ApiError(429, "Too many wrong attempts. Request a new OTP.");
  if (rec.codeHash !== hashOtp(b.phone, b.otp)) {
    await db.update(otpCodes).set({ attempts: sql`${otpCodes.attempts} + 1` }).where(eq(otpCodes.id, rec.id));
    throw new ApiError(400, "Wrong OTP");
  }
  await db.update(otpCodes).set({ consumedAt: new Date() }).where(eq(otpCodes.id, rec.id));
  let [u] = await db.select().from(users).where(eq(users.phone, b.phone));
  let isNew = false;
  if (b.mode === "register") {
    if (!b.name || !b.role) throw new ApiError(400, "Name and account type are required to register");
    if (u) throw new ApiError(409, "An account already exists for this mobile number. Please log in instead.");
    [u] = await db.insert(users).values({ phone: b.phone, name: b.name, role: b.role }).returning();
    isNew = true;
    if (u.role === "CUSTOMER") await db.insert(customerProfiles).values({ userId: u.id }).onConflictDoNothing();
  } else {
    if (!u) throw new ApiError(404, "No account found for this mobile number. Please register first.");
    if (u.status !== "ACTIVE") throw new ApiError(403, "This account is suspended");
    if ((b.role === "SHOPKEEPER" || b.role === "DELIVERY_PARTNER") && u.role !== b.role) {
      const registeredAs = u.role === "SHOPKEEPER" ? "shopkeeper" : u.role === "DELIVERY_PARTNER" ? "delivery partner" : "another account type";
      const requestedAs = b.role === "SHOPKEEPER" ? "shopkeeper" : "delivery partner";
      throw new ApiError(409, `This mobile number is registered as ${registeredAs}. Use another number to log in as a ${requestedAs}.`);
    }
  }
  const token = signToken(u.id, u.role);
  return new Response(JSON.stringify({ token, user: safeUser(u), isNew }), {
    headers: { "content-type": "application/json", "set-cookie": `vk_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${process.env.NODE_ENV === "production" || process.env.COOKIE_SECURE === "true" ? "; Secure" : ""}` },
  });
});

r.post("auth/logout", "public", () => new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "set-cookie": "vk_token=; Path=/; HttpOnly; Max-Age=0" } }));

r.get("me", "auth", (c) => ({ user: safeUser(c.me) }));
r.patch("me", "auth", async (c) => {
  const b = await c.body(z.object({ name: z.string().trim().min(2).max(80).optional(), language: z.enum(["en", "hi"]).optional(), avatarUrl: z.string().max(300).optional(), fcmToken: z.string().max(500).optional() }));
  const [u] = await db.update(users).set({ ...b, updatedAt: new Date() }).where(eq(users.id, c.me.id)).returning();
  return { user: safeUser(u) };
});

// ───────────── Notifications ─────────────
r.get("notifications", "auth", async (c) => {
  const rows = await db.select().from(notifications).where(eq(notifications.userId, c.me.id)).orderBy(desc(notifications.createdAt)).limit(40);
  return { notifications: rows, unread: rows.filter((n) => !n.readAt).length };
});
r.post("notifications/read", "auth", async (c) => {
  await db.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, c.me.id), sql`${notifications.readAt} is null`));
  return { ok: true };
});

// ───────────── Public config & catalog ─────────────
r.get("config", "public", async () => {
  const s = await getSettings();
  return {
    platformName: s.platform_name, supportPhone: s.support_phone, deliveryFeeTiers: s.delivery_fee_tiers,
    paymentMode: paymentMode(), simulatorAllowed: paymentMode() === "simulator" && onlinePaymentsAvailable(),
    devOtpAllowed: process.env.NODE_ENV !== "production" && process.env.EXPOSE_DEV_OTP === "true",
    defaultLocation: DEFAULT_LOC, demo: process.env.SEED_DEMO_DATA === "true",
  };
});
r.get("categories", "public", async () => { await ensureSeeded(); return { categories: await listCategories() }; });
r.get("localities", "public", async () => {
  await ensureSeeded();
  const rows = await db.execute<{ name: string; lat: number; lng: number; shops: number }>(
    sql`select coalesce(village, city) as name, avg(lat) as lat, avg(lng) as lng, count(*)::int as shops from shops where status='APPROVED' and coalesce(village, city) is not null group by 1 order by 1`);
  return { localities: rows.rows.map((x) => ({ ...x, lat: Number(x.lat), lng: Number(x.lng) })) };
});
r.get("home", "public", async (c) => { await ensureSeeded(); return homeFeed(locOf(c.url)); });
r.get("shops", "public", async (c) => {
  await ensureSeeded();
  const q = c.url.searchParams;
  return { shops: await listShops({ loc: locOf(c.url), categorySlug: q.get("category") ?? undefined, q: q.get("q") ?? undefined, sort: (q.get("sort") as "distance") ?? undefined }) };
});
r.get("shops/:id", "public", async (c) => {
  const loc = locOf(c.url);
  if (!/^[0-9a-f-]{36}$/i.test(c.params.id)) throw new ApiError(404, "Shop not found");
  const [s] = await listShops({ id: c.params.id, loc, limit: 1 });
  if (!s) throw new ApiError(404, "Shop not found");
  return { shop: s, products: await listProducts({ shopId: s.id, includeUnavailable: true, limit: 200 }) };
});
r.get("products", "public", async (c) => {
  await ensureSeeded();
  const q = c.url.searchParams;
  const ids = q.get("ids")?.split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 20);
  return { products: await listProducts({ loc: locOf(c.url), q: q.get("q") ?? undefined, categorySlug: q.get("category") ?? undefined, shopId: q.get("shopId") ?? undefined, ids, sort: (q.get("sort") as "popular") ?? undefined }) };
});
r.get("products/:id", "public", async (c) => {
  const p = await getProduct(c.params.id);
  if (!p) throw new ApiError(404, "Product not found");
  return { product: p };
});

// ───────────── Addresses ─────────────
const addrSchema = z.object({
  label: z.string().trim().max(30).default("Home"), line1: z.string().trim().min(3).max(200), landmark: z.string().trim().max(120).optional(),
  village: z.string().trim().max(80).optional(), city: z.string().trim().max(80).optional(), pincode: z.string().regex(/^\d{6}$/, "6-digit PIN code").optional().or(z.literal("")),
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), contactPhone: phone.optional(), isDefault: z.boolean().optional(),
});
r.get("addresses", "auth", async (c) => ({ addresses: await db.select().from(addresses).where(eq(addresses.userId, c.me.id)).orderBy(desc(addresses.isDefault), desc(addresses.createdAt)) }));
r.post("addresses", "auth", async (c) => {
  const b = await c.body(addrSchema);
  const [n] = await db.select({ n: sql<number>`count(*)::int` }).from(addresses).where(eq(addresses.userId, c.me.id));
  if (n.n >= 10) throw new ApiError(400, "You can save up to 10 addresses");
  const makeDefault = b.isDefault || n.n === 0;
  if (makeDefault) await db.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, c.me.id));
  const [a] = await db.insert(addresses).values({ ...b, pincode: b.pincode || null, userId: c.me.id, isDefault: makeDefault }).returning();
  return { address: a };
});
r.del("addresses/:id", "auth", async (c) => {
  await db.delete(addresses).where(and(eq(addresses.id, c.params.id), eq(addresses.userId, c.me.id)));
  return { ok: true };
});

// ───────────── Cart (one shop per order) ─────────────
r.get("cart", "auth", async (c) => ({ cart: await cartContext(c.me.id, c.url.searchParams.get("addressId")) }));
r.post("cart/items", "auth", async (c) => {
  const b = await c.body(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(50).default(1), replace: z.boolean().optional() }));
  const [p] = await db.select({ p: products, stock: inventory.quantity, shopStatus: shops.status }).from(products).innerJoin(shops, eq(shops.id, products.shopId))
    .leftJoin(inventory, eq(inventory.productId, products.id)).where(eq(products.id, b.productId));
  if (!p || p.p.isDeleted || !p.p.isAvailable || p.shopStatus !== "APPROVED") throw new ApiError(404, "Product is not available");
  await db.insert(carts).values({ userId: c.me.id }).onConflictDoNothing();
  const [cart] = await db.select().from(carts).where(eq(carts.userId, c.me.id));
  if (cart.shopId && cart.shopId !== p.p.shopId) {
    if (!b.replace) throw new ApiError(409, "Your cart has items from another shop. Clear it to add this item?", { code: "DIFFERENT_SHOP" });
    await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  }
  await db.update(carts).set({ shopId: p.p.shopId, updatedAt: new Date() }).where(eq(carts.id, cart.id));
  const [ex] = await db.select().from(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.productId, b.productId)));
  const qty = Math.min((ex?.quantity ?? 0) + b.quantity, p.stock ?? 0);
  if (qty <= 0) throw new ApiError(409, "Out of stock");
  if (ex) await db.update(cartItems).set({ quantity: qty }).where(eq(cartItems.id, ex.id));
  else await db.insert(cartItems).values({ cartId: cart.id, productId: b.productId, quantity: qty });
  return { ok: true, quantity: qty };
});
r.put("cart/items/:productId", "auth", async (c) => {
  const b = await c.body(z.object({ quantity: z.number().int().min(0).max(50) }));
  const [cart] = await db.select().from(carts).where(eq(carts.userId, c.me.id));
  if (!cart) return { ok: true };
  if (b.quantity === 0) {
    await db.delete(cartItems).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.productId, c.params.productId)));
    const [left] = await db.select({ n: sql<number>`count(*)::int` }).from(cartItems).where(eq(cartItems.cartId, cart.id));
    if (!left.n) await db.update(carts).set({ shopId: null }).where(eq(carts.id, cart.id));
  } else {
    const [inv] = await db.select().from(inventory).where(eq(inventory.productId, c.params.productId));
    await db.update(cartItems).set({ quantity: Math.min(b.quantity, inv?.quantity ?? 0) }).where(and(eq(cartItems.cartId, cart.id), eq(cartItems.productId, c.params.productId)));
  }
  return { ok: true };
});
r.del("cart", "auth", async (c) => {
  const [cart] = await db.select().from(carts).where(eq(carts.userId, c.me.id));
  if (cart) { await db.delete(cartItems).where(eq(cartItems.cartId, cart.id)); await db.update(carts).set({ shopId: null }).where(eq(carts.id, cart.id)); }
  return { ok: true };
});

// ───────────── Orders ─────────────
r.post("orders", "auth", async (c) => {
  if (c.me.role !== "CUSTOMER") throw new ApiError(403, "Only customer accounts can place orders");
  const b = await c.body(z.object({ addressId: z.string().uuid(), contactPhone: phone, instructions: z.string().max(300).optional(), paymentMethod: z.enum(["ONLINE", "COD"]) }));
  const { order, payment } = await placeOrder(c.me, b);
  return { orderId: order.id, orderNo: order.orderNo, payment };
});
r.get("orders", "auth", async (c) => {
  await expireStaleOrders();
  const rows = await db.select({ o: orders, shopName: shops.name }).from(orders).innerJoin(shops, eq(shops.id, orders.shopId)).where(eq(orders.customerId, c.me.id)).orderBy(desc(orders.createdAt)).limit(50);
  return { orders: rows.map(({ o, shopName }) => ({ id: o.id, orderNo: o.orderNo, status: o.status, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, total: o.total, createdAt: o.createdAt, shopName })) };
});
r.get("orders/:id", "auth", async (c) => {
  const d = await getOrderDetail(c.params.id);
  if (!d || (d.order.customerId !== c.me.id && !isStaff(c.me.role))) throw new ApiError(404, "Order not found");
  const showDriver = d.order.status === "PICKED_UP" || d.order.status === "DELIVERED";
  const [rev] = await db.select().from(reviews).where(eq(reviews.orderId, d.order.id));
  return {
    order: d.order, items: d.items, history: d.history, shop: d.shop, reviewed: !!rev,
    driver: d.driver ? { ...d.driver, lat: showDriver ? d.driver.lat : null, lng: showDriver ? d.driver.lng : null } : null,
    payment: d.payment ? publicPayment(d.payment) : null,
  };
});
r.post("orders/:id/cancel", "auth", async (c) => {
  const b = await c.body(z.object({ reason: z.string().trim().min(2).max(200).default("Cancelled by customer") }));
  const [o] = await db.select().from(orders).where(and(eq(orders.id, c.params.id), eq(orders.customerId, c.me.id)));
  if (!o) throw new ApiError(404, "Order not found");
  await cancelOrder(o.id, { id: c.me.id, role: "CUSTOMER" }, b.reason);
  return { ok: true };
});
r.post("orders/:id/pay", "auth", async (c) => ({ payment: publicPayment(await createOrderPayment(c.params.id, c.me)) }));
/** Poll for payment confirmation. Status only ever changes via verified webhook / gateway sync. */
r.get("orders/:id/payment-status", "auth", async (c) => {
  const [o] = await db.select().from(orders).where(and(eq(orders.id, c.params.id), eq(orders.customerId, c.me.id)));
  if (!o) throw new ApiError(404, "Order not found");
  const [p] = await db.select().from(payments).where(eq(payments.orderId, o.id)).orderBy(desc(payments.createdAt)).limit(1);
  const fresh = p ? await syncPayment(p.id) : null;
  const [o2] = await db.select().from(orders).where(eq(orders.id, o.id));
  return { orderStatus: o2.status, paymentStatus: o2.paymentStatus, payment: fresh ? publicPayment(fresh) : null };
});
r.post("orders/:id/review", "auth", async (c) => {
  const b = await c.body(z.object({ rating: z.number().int().min(1).max(5), comment: z.string().max(500).optional() }));
  const [o] = await db.select().from(orders).where(and(eq(orders.id, c.params.id), eq(orders.customerId, c.me.id), eq(orders.status, "DELIVERED")));
  if (!o) throw new ApiError(400, "You can review delivered orders only");
  await db.insert(reviews).values({ orderId: o.id, customerId: c.me.id, shopId: o.shopId, ...b }).onConflictDoNothing();
  await db.execute(sql`update shops set rating = coalesce((select round(avg(rating)::numeric, 2) from reviews where shop_id = ${o.shopId}), 0), rating_count = (select count(*) from reviews where shop_id = ${o.shopId}) where id = ${o.shopId}`);
  return { ok: true };
});

// ───────────── Payments ─────────────
/** Gateway webhook – authenticated ONLY by its HMAC signature over the raw body. */
r.post("payments/webhook", "public", async (c) => {
  const raw = await c.req.text();
  return handleWebhook(raw, c.req.headers.get("x-webhook-timestamp"), c.req.headers.get("x-webhook-signature"));
});
/** Sandbox simulator (PAYMENT_MODE=simulator). Produces a signed webhook; no real money. */
r.post("payments/simulate", "auth", async (c) => {
  const b = await c.body(z.object({ paymentId: z.string().uuid(), outcome: z.enum(["SUCCESS", "FAILED", "SUCCESS_TWICE"]) }));
  const [p] = await db.select().from(payments).where(eq(payments.id, b.paymentId));
  if (!p) throw new ApiError(404, "Payment not found");
  let allowed = isStaff(c.me.role);
  if (p.orderId) { const [o] = await db.select().from(orders).where(eq(orders.id, p.orderId)); allowed ||= o?.customerId === c.me.id; }
  if (p.driverSettlementId) {
    const [s] = await db.select({ uid: deliveryPartners.userId }).from(driverSettlements).innerJoin(deliveryPartners, eq(deliveryPartners.id, driverSettlements.partnerId)).where(eq(driverSettlements.id, p.driverSettlementId));
    allowed ||= s?.uid === c.me.id;
  }
  if (!allowed) throw new ApiError(403, "Not your payment");
  return { results: await simulatePayment(b.paymentId, b.outcome) };
});

// ───────────── Support ─────────────
r.post("support/tickets", "auth", async (c) => {
  const b = await c.body(z.object({ subject: z.string().trim().min(3).max(120), message: z.string().trim().min(5).max(1000), orderId: z.string().uuid().optional(), settlementId: z.string().uuid().optional(), type: z.enum(["GENERAL", "ORDER", "PAYMENT", "DRIVER_SETTLEMENT_DISPUTE"]).default("GENERAL") }));
  if (b.settlementId) {
    const [s] = await db.select({ uid: deliveryPartners.userId }).from(driverSettlements).innerJoin(deliveryPartners, eq(deliveryPartners.id, driverSettlements.partnerId)).where(eq(driverSettlements.id, b.settlementId));
    if (s?.uid !== c.me.id) throw new ApiError(403, "Not your settlement");
    await db.update(driverSettlements).set({ status: "DISPUTED" }).where(and(eq(driverSettlements.id, b.settlementId), eq(driverSettlements.status, "PENDING")));
  }
  const [t] = await db.insert(supportTickets).values({ ...b, userId: c.me.id }).returning();
  await audit(c.me, "TICKET_CREATED", "ticket", t.id);
  return { ticket: t };
});
r.get("support/tickets", "auth", async (c) => ({ tickets: await db.select().from(supportTickets).where(eq(supportTickets.userId, c.me.id)).orderBy(desc(supportTickets.createdAt)).limit(30) }));
r.post("contact", "public", async (c) => {
  const b = await c.body(z.object({ name: z.string().trim().min(2).max(80), phone, message: z.string().trim().min(5).max(1000) }));
  if (!rateLimit(`contact:${c.ip}`, 5, 3600_000)) throw new ApiError(429, "Too many messages");
  const [anon] = await db.select().from(users).where(eq(users.phone, b.phone));
  if (!anon) throw new ApiError(404, "No account found for this number. Please use your registered mobile number.");
  await db.insert(supportTickets).values({ userId: anon.id, subject: `Contact form: ${b.name}`, message: b.message });
  return { ok: true, saved: true };
});

// ───────────── Uploads & files ─────────────
r.post("uploads", "auth", async (c) => {
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  const kind = form?.get("kind") === "document" ? "private" : "public";
  if (!(file instanceof File)) throw new ApiError(400, "No file");
  if (!rateLimit(`upload:${c.me.id}`, 40, 3600_000)) throw new ApiError(429, "Upload limit reached");
  return saveUpload(file, c.me.id, kind, kind === "public");
});
r.get("files/:name", "public", async (c) => {
  const f = await readUpload("public", c.params.name);
  return new Response(new Uint8Array(f.data), { headers: { "content-type": f.mime, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
});
r.get("files/private/:name", "auth", async (c) => {
  if (!isStaff(c.me.role) && !c.params.name.startsWith(c.me.id)) throw new ApiError(403, "Forbidden");
  const f = await readUpload("private", c.params.name);
  return new Response(new Uint8Array(f.data), { headers: { "content-type": f.mime, "cache-control": "private, no-store", "x-content-type-options": "nosniff" } });
});
