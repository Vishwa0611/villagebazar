import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  addresses, cartItems, carts, categories, deliveryAssignments, deliveryPartners, inventory, orderItems, orders, orderStatusHistory,
  payments, productImages, products, shops, users, vendors, type OrderStatus,
} from "@/db/schema";
import { ApiError } from "@/lib/router";
import { getSettings } from "@/lib/settings";
import { deliveryFeeFor, haversineKm, isOpenNow } from "@/lib/geo";
import { computeAmounts, resolveCommission } from "@/lib/pricing";
import { addHistory, reverseOrderFinance, shopOwnerUserId } from "@/lib/finance";
import { notify } from "@/lib/notify";
import { createOrderPayment, publicPayment } from "@/lib/payments/service";
import { cashfreeConfigured, onlinePaymentsAvailable, paymentMode } from "@/lib/payments/cashfree";
import { advanceDispatch } from "@/lib/dispatch";
import { randomDigits } from "@/lib/auth";
import type { AuthUser } from "@/lib/auth";

type Order = typeof orders.$inferSelect;

/** Cart + live totals for the checkout screen. Totals are always computed on the server. */
export async function cartContext(userId: string, addressId?: string | null) {
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId));
  if (!cart || !cart.shopId) return { empty: true as const };
  const rows = await db.select({ ci: cartItems, p: products, stock: inventory.quantity }).from(cartItems)
    .innerJoin(products, eq(cartItems.productId, products.id)).leftJoin(inventory, eq(inventory.productId, products.id))
    .where(eq(cartItems.cartId, cart.id)).orderBy(asc(products.name));
  if (!rows.length) return { empty: true as const };
  const [shop] = await db.select().from(shops).where(eq(shops.id, cart.shopId));
  const imgs = await db.select().from(productImages).where(inArray(productImages.productId, rows.map((r) => r.p.id))).orderBy(asc(productImages.sortOrder));
  const [cat] = shop.categoryId ? await db.select().from(categories).where(eq(categories.id, shop.categoryId)) : [];
  const s = await getSettings();
  const problems: string[] = [];
  const items = rows.map((r) => {
    const stock = r.stock ?? 0;
    const unavailable = r.p.isDeleted || !r.p.isAvailable;
    if (unavailable) problems.push(`${r.p.name} is currently unavailable`);
    else if (stock < r.ci.quantity) problems.push(`Only ${stock} of ${r.p.name} left in stock`);
    return {
      productId: r.p.id, name: r.p.name, unit: r.p.unit, price: r.p.price, mrp: r.p.mrp, qty: r.ci.quantity, stock, unavailable,
      image: imgs.find((i) => i.productId === r.p.id)?.url ?? null,
    };
  });
  if (shop.status !== "APPROVED") problems.push("This shop is not accepting orders");
  else if (!isOpenNow(shop)) problems.push(`${shop.name} is closed right now (opens ${shop.opensAt}, closes ${shop.closesAt})`);

  let address: typeof addresses.$inferSelect | undefined;
  let distanceKm: number | null = null;
  let fee: number | null = null;
  if (addressId) {
    [address] = await db.select().from(addresses).where(and(eq(addresses.id, addressId), eq(addresses.userId, userId)));
    if (!address) throw new ApiError(400, "Address not found");
    if (address.lat == null || address.lng == null) problems.push("Please set a location for this address");
    else {
      distanceKm = Math.round(haversineKm(shop.lat, shop.lng, address.lat, address.lng) * 10) / 10;
      if (distanceKm > shop.deliveryRadiusKm) problems.push(`This shop delivers within ${shop.deliveryRadiusKm} km. Your address is ${distanceKm} km away.`);
      fee = deliveryFeeFor(distanceKm, s.delivery_fee_tiers);
      if (fee == null && distanceKm <= shop.deliveryRadiusKm) problems.push("Delivery is not available for this distance");
    }
  }
  const commission = resolveCommission(shop, cat?.commissionPct, s.commission_global_pct);
  const lines = items.map((i) => ({ price: i.price, mrp: i.mrp, qty: i.qty }));
  const amounts = computeAmounts(lines, fee ?? 0, commission.pct, s);
  if (Number(amounts.subtotal) < Number(shop.minOrderAmount)) problems.push(`Minimum order for this shop is ₹${shop.minOrderAmount}`);
  const [vendor] = await db.select().from(vendors).where(eq(vendors.shopId, shop.id));
  const providerMatchesMode = paymentMode() === "cashfree"
    ? cashfreeConfigured() && vendor?.provider === "CASHFREE"
    : vendor?.provider === "SIMULATOR";
  return {
    empty: false as const, cartId: cart.id, shop: { id: shop.id, name: shop.name, lat: shop.lat, lng: shop.lng, minOrderAmount: shop.minOrderAmount, onlinePayments: onlinePaymentsAvailable() && vendor?.status === "ACTIVE" && providerMatchesMode },
    items, address, distanceKm, deliveryFeeKnown: fee != null, amounts, commission, problems, canCheckout: problems.length === 0 && !!address && fee != null,
  };
}

function newOrderNo() {
  return "VK" + crypto.randomBytes(4).toString("hex").toUpperCase();
}

export async function placeOrder(user: AuthUser, input: { addressId: string; contactPhone: string; instructions?: string; paymentMethod: "ONLINE" | "COD" }) {
  await expireStaleOrders();
  const ctx = await cartContext(user.id, input.addressId);
  if (ctx.empty) throw new ApiError(400, "Your cart is empty");
  if (ctx.problems.length) throw new ApiError(400, ctx.problems[0], { problems: ctx.problems });
  if (!ctx.address || !ctx.deliveryFeeKnown) throw new ApiError(400, "Delivery address is required");
  if (input.paymentMethod === "ONLINE" && !onlinePaymentsAvailable())
    throw new ApiError(503, paymentMode() === "cashfree"
      ? "Cashfree is selected but its credentials are not configured."
      : "Online payments are disabled in production until a payment provider is configured.");
  if (input.paymentMethod === "ONLINE" && !ctx.shop.onlinePayments)
    throw new ApiError(400, "This shop has not activated online payments. Please choose Cash on Delivery.");
  const a = ctx.address;
  const am = ctx.amounts;

  const order = await db.transaction(async (tx) => {
    // Reserve stock atomically.
    for (const it of ctx.items) {
      const r = await tx.update(inventory).set({ quantity: sql`${inventory.quantity} - ${it.qty}`, updatedAt: new Date() })
        .where(and(eq(inventory.productId, it.productId), sql`${inventory.quantity} >= ${it.qty}`)).returning();
      if (!r.length) throw new ApiError(409, `${it.name} just went out of stock`);
    }
    const status: OrderStatus = input.paymentMethod === "ONLINE" ? "PENDING_PAYMENT" : "NEW";
    const [o] = await tx.insert(orders).values({
      orderNo: newOrderNo(), customerId: user.id, shopId: ctx.shop.id,
      addressSnapshot: { line1: a.line1, landmark: a.landmark, village: a.village, city: a.city, pincode: a.pincode, lat: a.lat, lng: a.lng },
      contactPhone: input.contactPhone, instructions: input.instructions || null, status,
      paymentMethod: input.paymentMethod, paymentStatus: input.paymentMethod === "ONLINE" ? "PENDING" : "COD_PENDING",
      ...am, commissionPct: String(ctx.commission.pct), commissionSource: ctx.commission.source,
      distanceKm: ctx.distanceKm ?? 0, deliveryOtp: randomDigits(4),
    }).returning();
    await tx.insert(orderItems).values(ctx.items.map((i) => ({
      orderId: o.id, productId: i.productId, name: i.name, unit: i.unit, unitPrice: i.price, mrp: i.mrp, quantity: i.qty,
      lineTotal: (Number(i.price) * i.qty).toFixed(2),
    })));
    await addHistory(tx, o.id, status, { id: user.id, role: user.role }, input.paymentMethod === "COD" ? "Order placed (Cash on Delivery)" : "Order placed, awaiting payment");
    await tx.delete(cartItems).where(eq(cartItems.cartId, ctx.cartId));
    await tx.update(carts).set({ shopId: null, updatedAt: new Date() }).where(eq(carts.id, ctx.cartId));
    await notify(user.id, { type: "ORDER_PLACED", title: "Order placed", body: `Your order ${o.orderNo} has been placed.`, data: { orderId: o.id } }, tx);
    if (input.paymentMethod === "COD") {
      await notify(await shopOwnerUserId(tx, o.shopId), { type: "NEW_ORDER", title: "New order (COD)", body: `Order ${o.orderNo} – ₹${o.total}. Please accept it.`, data: { orderId: o.id } }, tx);
    }
    return o;
  });
  // Low-stock alerts (best-effort)
  void lowStockAlerts(ctx.items.map((i) => i.productId), ctx.shop.id).catch(() => {});
  let payment = null;
  if (input.paymentMethod === "ONLINE") {
    try { payment = publicPayment(await createOrderPayment(order.id, user)); } catch (e) { console.error("payment creation failed", e); }
  }
  return { order, payment };
}

async function lowStockAlerts(productIds: string[], shopId: string) {
  const low = await db.select({ name: products.name, q: inventory.quantity }).from(inventory).innerJoin(products, eq(products.id, inventory.productId))
    .where(and(inArray(inventory.productId, productIds), sql`${inventory.quantity} <= ${inventory.lowStockThreshold}`));
  if (!low.length) return;
  await notify(await shopOwnerUserId(db, shopId), { type: "LOW_STOCK", title: "Low stock", body: low.map((l) => `${l.name} (${l.q} left)`).join(", ") });
}

const CANCELLABLE: Record<string, OrderStatus[]> = {
  CUSTOMER: ["PENDING_PAYMENT", "NEW"],
  SHOPKEEPER: ["NEW"],
  ADMIN: ["PENDING_PAYMENT", "NEW", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP"],
  SUPER_ADMIN: ["PENDING_PAYMENT", "NEW", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP"],
  SYSTEM: ["PENDING_PAYMENT"],
};

export async function cancelOrder(orderId: string, actor: { id?: string; role: string }, reason: string) {
  return db.transaction(async (tx) => {
    const allowed = CANCELLABLE[actor.role] ?? [];
    const [o] = await tx.update(orders).set({ status: "CANCELLED", cancelReason: reason, cancelledBy: actor.role })
      .where(and(eq(orders.id, orderId), inArray(orders.status, allowed))).returning();
    if (!o) throw new ApiError(409, "This order can no longer be cancelled");
    // restore stock
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, o.id));
    for (const it of items) await tx.update(inventory).set({ quantity: sql`${inventory.quantity} + ${it.quantity}`, updatedAt: new Date() }).where(eq(inventory.productId, it.productId));
    await tx.update(payments).set({ status: "FAILED", failureReason: "ORDER_CANCELLED" }).where(and(eq(payments.orderId, o.id), eq(payments.status, "PENDING")));
    await tx.update(deliveryAssignments).set({ status: "CANCELLED", respondedAt: new Date() })
      .where(and(eq(deliveryAssignments.orderId, o.id), inArray(deliveryAssignments.status, ["OFFERED", "ACCEPTED"])));
    if (o.paymentStatus === "PENDING") await tx.update(orders).set({ paymentStatus: "FAILED" }).where(eq(orders.id, o.id));
    await addHistory(tx, o.id, "CANCELLED", actor, reason);
    await reverseOrderFinance(tx, o);
    await notify(o.customerId, { type: "ORDER_CANCELLED", title: "Order cancelled", body: `Order ${o.orderNo} was cancelled. ${reason}`, data: { orderId: o.id } }, tx);
    if (actor.role !== "SHOPKEEPER") await notify(await shopOwnerUserId(tx, o.shopId), { type: "ORDER_CANCELLED", title: "Order cancelled", body: `Order ${o.orderNo} was cancelled.` }, tx);
    if (o.partnerId) {
      const [dp] = await tx.select({ uid: deliveryPartners.userId }).from(deliveryPartners).where(eq(deliveryPartners.id, o.partnerId));
      await notify(dp?.uid, { type: "ORDER_CANCELLED", title: "Delivery cancelled", body: `Order ${o.orderNo} was cancelled.` }, tx);
    }
    return o;
  });
}

/** Cancel online orders that were never paid within 30 minutes (releases reserved stock). */
export async function expireStaleOrders() {
  const stale = await db.select({ id: orders.id }).from(orders)
    .where(and(eq(orders.status, "PENDING_PAYMENT"), lt(orders.createdAt, new Date(Date.now() - 30 * 60_000)))).limit(50);
  for (const s of stale) await cancelOrder(s.id, { role: "SYSTEM" }, "Payment not completed in time").catch(() => {});
}

export type ShopAction = "ACCEPT" | "PREPARING" | "READY";
export async function shopAction(orderId: string, shopId: string, action: ShopAction, actor: { id: string; role: string }) {
  const map: Record<ShopAction, { from: OrderStatus[]; to: OrderStatus }> = {
    ACCEPT: { from: ["NEW"], to: "ACCEPTED" },
    PREPARING: { from: ["ACCEPTED"], to: "PREPARING" },
    READY: { from: ["ACCEPTED", "PREPARING"], to: "READY_FOR_PICKUP" },
  };
  const m = map[action];
  const [o] = await db.update(orders).set({ status: m.to, ...(action === "ACCEPT" ? { acceptedAt: new Date() } : {}) })
    .where(and(eq(orders.id, orderId), eq(orders.shopId, shopId), inArray(orders.status, m.from))).returning();
  if (!o) throw new ApiError(409, "This action is not allowed in the order's current state");
  await addHistory(db, o.id, m.to, actor);
  const msgs: Record<ShopAction, [string, string]> = {
    ACCEPT: ["Shop accepted your order", `Order ${o.orderNo} was accepted.`],
    PREPARING: ["Order is being prepared", `Order ${o.orderNo} is being prepared.`],
    READY: ["Order is ready", `Order ${o.orderNo} is packed and waiting for the delivery partner.`],
  };
  await notify(o.customerId, { type: `ORDER_${m.to}`, title: msgs[action][0], body: msgs[action][1], data: { orderId: o.id } });
  if (action === "ACCEPT" || !o.partnerId) await advanceDispatch(o.id);
  if (o.partnerId && action === "READY") {
    const [dp] = await db.select({ uid: deliveryPartners.userId }).from(deliveryPartners).where(eq(deliveryPartners.id, o.partnerId));
    await notify(dp?.uid, { type: "PICKUP_READY", title: "Pickup ready", body: `Order ${o.orderNo} is ready for pickup.` });
  }
  return o;
}

/** Full order detail used by customer/shop/driver/admin views (callers choose which fields to expose). */
export async function getOrderDetail(id: string) {
  const [o] = await db.select().from(orders).where(eq(orders.id, id));
  if (!o) return null;
  const [items, history, shopRow, pays, customer] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, id)),
    db.select().from(orderStatusHistory).where(eq(orderStatusHistory.orderId, id)).orderBy(asc(orderStatusHistory.createdAt)),
    db.select({ id: shops.id, name: shops.name, phone: shops.phone, address: shops.address, lat: shops.lat, lng: shops.lng }).from(shops).where(eq(shops.id, o.shopId)),
    db.select().from(payments).where(eq(payments.orderId, id)).orderBy(desc(payments.createdAt)),
    db.select({ id: users.id, name: users.name, phone: users.phone }).from(users).where(eq(users.id, o.customerId)),
  ]);
  let driver: { name: string; phone: string | null; vehicle: string; vehicleNumber: string | null; lat: number | null; lng: number | null } | null = null;
  if (o.partnerId) {
    const [d] = await db.select({ name: deliveryPartners.fullName, phone: users.phone, vehicle: deliveryPartners.vehicleType, vehicleNumber: deliveryPartners.vehicleNumber, lat: deliveryPartners.lat, lng: deliveryPartners.lng })
      .from(deliveryPartners).innerJoin(users, eq(users.id, deliveryPartners.userId)).where(eq(deliveryPartners.id, o.partnerId));
    driver = d ?? null;
  }
  return { order: o, items, history, shop: shopRow[0], payment: pays[0] ?? null, customer: customer[0], driver };
}
export type OrderDetail = NonNullable<Awaited<ReturnType<typeof getOrderDetail>>>;
export type { Order };
