/**
 * Delivery dispatch: offers an order to the nearest eligible driver, with a timeout, then the next one,
 * widening the radius as configured. Offers are advanced lazily whenever a client polls (driver/shop/admin);
 * in a larger deployment run `advanceAllPending` from a worker/cron.
 */
import { and, asc, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { deliveryAssignments, deliveryPartners, notifications, orders, shops, users } from "@/db/schema";
import { ApiError } from "@/lib/router";
import { getSettings } from "@/lib/settings";
import { haversineKm } from "@/lib/geo";
import { addHistory, driverBlock, finalizeDelivery, shopOwnerUserId } from "@/lib/finance";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/ratelimit";

const ACTIVE: ("ACCEPTED" | "PREPARING" | "READY_FOR_PICKUP" | "PICKED_UP")[] = ["ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"];
const DISPATCHABLE = ["ACCEPTED", "PREPARING", "READY_FOR_PICKUP"] as const;

export async function advanceDispatch(orderId: string) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${orderId}))`);
    const [o] = await tx.select().from(orders).where(eq(orders.id, orderId));
    if (!o || o.partnerId || !(DISPATCHABLE as readonly string[]).includes(o.status)) return;
    const now = new Date();
    await tx.update(deliveryAssignments).set({ status: "EXPIRED", respondedAt: now })
      .where(and(eq(deliveryAssignments.orderId, orderId), eq(deliveryAssignments.status, "OFFERED"), lt(deliveryAssignments.expiresAt, now)));
    const [active] = await tx.select().from(deliveryAssignments).where(and(eq(deliveryAssignments.orderId, orderId), eq(deliveryAssignments.status, "OFFERED")));
    if (active) return;

    const s = await getSettings();
    const [shop] = await tx.select().from(shops).where(eq(shops.id, o.shopId));
    const prior = await tx.select().from(deliveryAssignments).where(eq(deliveryAssignments.orderId, orderId));
    const exclude = new Set(prior.filter((a) => a.status === "DECLINED" || (a.status === "EXPIRED" && now.getTime() - a.offeredAt.getTime() < 120_000)).map((a) => a.partnerId));
    const busyRows = await tx.select({ p: orders.partnerId }).from(orders).where(and(inArray(orders.status, ACTIVE), sql`${orders.partnerId} is not null`));
    const busy = new Set(busyRows.map((r) => r.p));
    const fresh = new Date(now.getTime() - 10 * 60_000);
    const partners = await tx.select().from(deliveryPartners)
      .where(and(eq(deliveryPartners.status, "APPROVED"), eq(deliveryPartners.isOnline, true), gt(deliveryPartners.locationUpdatedAt, fresh)));
    const withDist = partners
      .filter((p) => p.lat != null && p.lng != null && !exclude.has(p.id) && !busy.has(p.id))
      .map((p) => ({ p, d: haversineKm(shop.lat, shop.lng, p.lat!, p.lng!) })).sort((a, b) => a.d - b.d);

    for (const radius of [...s.dispatch_radii_km].sort((a, b) => a - b)) {
      for (const c of withDist.filter((x) => x.d <= radius)) {
        const block = await driverBlock(c.p.id, tx);
        if (block.blocked) continue; // unpaid dues → not eligible
        await tx.insert(deliveryAssignments).values({
          orderId, partnerId: c.p.id, radiusKm: radius, distanceKm: Math.round(c.d * 10) / 10,
          expiresAt: new Date(now.getTime() + s.offer_timeout_seconds * 1000),
        });
        await notify(c.p.userId, { type: "DELIVERY_OFFER", title: "New delivery offer", body: `Pickup from ${shop.name}, ${c.d.toFixed(1)} km away. Earn ₹${o.driverEarning}.`, data: { orderId } }, tx);
        return;
      }
    }
  });
}

/** Advance every order still waiting for a driver. */
export async function advanceAllPending() {
  const rows = await db.select({ id: orders.id }).from(orders)
    .where(and(isNull(orders.partnerId), inArray(orders.status, [...DISPATCHABLE]))).limit(50);
  for (const r of rows) await advanceDispatch(r.id).catch((e) => console.error("dispatch", e));
}

export async function listOffers(partnerId: string) {
  await advanceAllPending();
  const rows = await db.select({ a: deliveryAssignments, o: orders, shop: shops }).from(deliveryAssignments)
    .innerJoin(orders, eq(orders.id, deliveryAssignments.orderId)).innerJoin(shops, eq(shops.id, orders.shopId))
    .where(and(eq(deliveryAssignments.partnerId, partnerId), eq(deliveryAssignments.status, "OFFERED"), gt(deliveryAssignments.expiresAt, new Date())));
  return rows.map(({ a, o, shop }) => ({
    id: a.id, expiresAt: a.expiresAt, distanceToShopKm: a.distanceKm, orderNo: o.orderNo, earning: o.driverEarning, paymentMethod: o.paymentMethod,
    cashToCollect: o.paymentMethod === "COD" ? o.total : "0.00", deliveryDistanceKm: o.distanceKm,
    shop: { name: shop.name, address: shop.address, lat: shop.lat, lng: shop.lng },
    dropoff: { area: [o.addressSnapshot.village, o.addressSnapshot.city].filter(Boolean).join(", ") || o.addressSnapshot.line1 },
  }));
}

export async function acceptOffer(assignmentId: string, partner: { id: string; userId: string }) {
  await db.transaction(async (tx) => {
    const block = await driverBlock(partner.id, tx);
    if (block.blocked) throw new ApiError(403, block.reason!);
    const [a] = await tx.update(deliveryAssignments).set({ status: "ACCEPTED", respondedAt: new Date() })
      .where(and(eq(deliveryAssignments.id, assignmentId), eq(deliveryAssignments.partnerId, partner.id), eq(deliveryAssignments.status, "OFFERED"), gt(deliveryAssignments.expiresAt, new Date()))).returning();
    if (!a) throw new ApiError(409, "This offer has expired");
    const [busy] = await tx.select({ id: orders.id }).from(orders).where(and(eq(orders.partnerId, partner.id), inArray(orders.status, ACTIVE)));
    if (busy) throw new ApiError(409, "Finish your current delivery first");
    // Atomic: only one driver can ever be set on an order.
    const [o] = await tx.update(orders).set({ partnerId: partner.id })
      .where(and(eq(orders.id, a.orderId), isNull(orders.partnerId), inArray(orders.status, [...DISPATCHABLE]))).returning();
    if (!o) throw new ApiError(409, "Another driver already took this order");
    await tx.update(deliveryAssignments).set({ status: "CANCELLED", respondedAt: new Date() })
      .where(and(eq(deliveryAssignments.orderId, o.id), eq(deliveryAssignments.status, "OFFERED")));
    const [drv] = await tx.select({ name: deliveryPartners.fullName }).from(deliveryPartners).where(eq(deliveryPartners.id, partner.id));
    await addHistory(tx, o.id, o.status, { id: partner.userId, role: "DELIVERY_PARTNER" }, `Driver assigned: ${drv.name}`);
    await notify(o.customerId, { type: "DRIVER_ASSIGNED", title: "Delivery partner assigned", body: `${drv.name} will deliver order ${o.orderNo}. Your delivery OTP is ${o.deliveryOtp}.`, data: { orderId: o.id } }, tx);
    await notify(await shopOwnerUserId(tx, o.shopId), { type: "DRIVER_ASSIGNED", title: "Driver assigned", body: `${drv.name} is coming to pick up order ${o.orderNo}.` }, tx);
    await notify(partner.userId, { type: "DELIVERY_ASSIGNED", title: "Delivery assigned", body: `Go to the shop to pick up order ${o.orderNo}.` }, tx);
  });
}

export async function declineOffer(assignmentId: string, partnerId: string) {
  const [a] = await db.update(deliveryAssignments).set({ status: "DECLINED", respondedAt: new Date() })
    .where(and(eq(deliveryAssignments.id, assignmentId), eq(deliveryAssignments.partnerId, partnerId), eq(deliveryAssignments.status, "OFFERED"))).returning();
  if (a) await advanceDispatch(a.orderId);
}

export async function markPickedUp(orderId: string, partner: { id: string; userId: string }) {
  const [o] = await db.update(orders).set({ status: "PICKED_UP", pickedUpAt: new Date() })
    .where(and(eq(orders.id, orderId), eq(orders.partnerId, partner.id), eq(orders.status, "READY_FOR_PICKUP"))).returning();
  if (!o) {
    const [cur] = await db.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.partnerId, partner.id)));
    if (cur && (cur.status === "ACCEPTED" || cur.status === "PREPARING")) throw new ApiError(409, "The shop is still preparing this order");
    throw new ApiError(409, "Cannot mark as picked up");
  }
  await addHistory(db, o.id, "PICKED_UP", { id: partner.userId, role: "DELIVERY_PARTNER" });
  await notify(o.customerId, { type: "ORDER_PICKED_UP", title: "Order picked up", body: `Order ${o.orderNo} is on its way. Track it live.`, data: { orderId: o.id } });
  await notify(await shopOwnerUserId(db, o.shopId), { type: "ORDER_PICKED_UP", title: "Order picked up", body: `Driver picked up order ${o.orderNo}.` });
}

export async function completeDelivery(orderId: string, partner: { id: string; userId: string }, otp: string) {
  if (!rateLimit(`deliver:${orderId}`, 6, 10 * 60_000)) throw new ApiError(429, "Too many wrong OTP attempts. Try again later or contact support.");
  return db.transaction(async (tx) => {
    const [cur] = await tx.select().from(orders).where(and(eq(orders.id, orderId), eq(orders.partnerId, partner.id))).for("update");
    if (!cur || cur.status !== "PICKED_UP") throw new ApiError(409, "Order is not out for delivery");
    if (cur.deliveryOtp !== otp) throw new ApiError(400, "Wrong delivery OTP. Ask the customer for the 4-digit code.");
    const [o] = await tx.update(orders).set({ status: "DELIVERED", deliveredAt: new Date() }).where(eq(orders.id, orderId)).returning();
    await tx.update(deliveryAssignments).set({ status: "COMPLETED" }).where(and(eq(deliveryAssignments.orderId, orderId), eq(deliveryAssignments.partnerId, partner.id), eq(deliveryAssignments.status, "ACCEPTED")));
    await addHistory(tx, o.id, "DELIVERED", { id: partner.userId, role: "DELIVERY_PARTNER" }, "Delivery confirmed with customer OTP");
    await finalizeDelivery(tx, o, partner.id);
    await notify(o.customerId, { type: "ORDER_DELIVERED", title: "Order delivered", body: `Order ${o.orderNo} was delivered. Thank you!`, data: { orderId: o.id } }, tx);
    return o;
  });
}

/** Called on every driver location ping: sends a one-time "driver nearby" notice to the customer. */
export async function checkNearby(partnerId: string, lat: number, lng: number) {
  const [o] = await db.select().from(orders).where(and(eq(orders.partnerId, partnerId), eq(orders.status, "PICKED_UP")));
  const a = o?.addressSnapshot;
  if (!o || a?.lat == null || a?.lng == null) return;
  if (haversineKm(lat, lng, a.lat, a.lng) > 0.5) return;
  const [sent] = await db.select({ id: notifications.id }).from(notifications)
    .where(and(eq(notifications.userId, o.customerId), eq(notifications.type, "DRIVER_NEARBY"), sql`${notifications.data}->>'orderId' = ${o.id}`)).limit(1);
  if (!sent) await notify(o.customerId, { type: "DRIVER_NEARBY", title: "Driver is nearby", body: `Keep your delivery OTP ready for order ${o.orderNo}.`, data: { orderId: o.id } });
}

export { desc, users };
