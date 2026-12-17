/** Delivery-partner API – /api/v1/driver/* (role: DELIVERY_PARTNER) */
import { z } from "zod";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  deliveryPartners, driverCashCollections, driverDocuments, driverSettlements, driverTransactions, driverWallets, merchantCashLedger,
  orderItems, orders, payments, shops, users,
} from "@/db/schema";
import { ApiError, Router, phoneRe } from "@/lib/router";
import { audit } from "@/lib/notify";
import { acceptOffer, checkNearby, completeDelivery, declineOffer, listOffers, markPickedUp } from "@/lib/dispatch";
import { driverBlock, ensureWallet } from "@/lib/finance";
import { createPayment, publicPayment, syncPayment } from "@/lib/payments/service";
import { isOwnedPrivateUploadUrl } from "@/lib/upload-references";

export const router = new Router();
const r = router;
const DRV: ["DELIVERY_PARTNER"] = ["DELIVERY_PARTNER"];
const VEHICLES = ["Bicycle", "Motorcycle", "Scooter", "E-rickshaw", "Auto", "Other"] as const;

async function me(userId: string) {
  const [p] = await db.select().from(deliveryPartners).where(eq(deliveryPartners.userId, userId));
  if (!p) throw new ApiError(404, "Please complete delivery partner registration", { code: "NO_PROFILE" });
  return p;
}
async function approved(userId: string) {
  const p = await me(userId);
  if (p.status !== "APPROVED") throw new ApiError(403, p.status === "PENDING" ? "Your account is waiting for admin approval" : `Your account is ${p.status.toLowerCase()}`);
  return p;
}

r.post("register", DRV, async (c) => {
  const b = await c.body(z.object({
    fullName: z.string().trim().min(2).max(80), vehicleType: z.enum(VEHICLES), vehicleNumber: z.string().trim().max(20).optional(), licenceNumber: z.string().trim().max(30).optional(),
    address: z.string().trim().min(5).max(250), upiId: z.string().regex(/^[\w.-]{2,}@[a-zA-Z]{2,}$/).optional().or(z.literal("")),
    bankIfsc: z.string().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/).optional().or(z.literal("")), bankAccountNumber: z.string().regex(/^\d{6,18}$/).optional().or(z.literal("")),
    photoUrl: z.string().max(300).optional(), documents: z.array(z.object({ type: z.string().max(40), fileUrl: z.string().max(300) })).max(6).default([]),
  }));
  if (b.documents.some((d) => !isOwnedPrivateUploadUrl(d.fileUrl, c.me.id))) throw new ApiError(400, "Documents must be your own private uploads");
  const [ex] = await db.select().from(deliveryPartners).where(eq(deliveryPartners.userId, c.me.id));
  if (ex) throw new ApiError(409, "Already registered");
  const motor = b.vehicleType !== "Bicycle";
  if (motor && !b.vehicleNumber) throw new ApiError(400, "Vehicle registration number is required for motor vehicles");
  if (motor && !b.licenceNumber) throw new ApiError(400, "Driving licence number is required for motor vehicles");
  return db.transaction(async (tx) => {
    const [p] = await tx.insert(deliveryPartners).values({
      userId: c.me.id, fullName: b.fullName, vehicleType: b.vehicleType, vehicleNumber: b.vehicleNumber || null, licenceNumber: b.licenceNumber || null, address: b.address,
      upiId: b.upiId || null, bankIfsc: b.bankIfsc || null, bankAccountLast4: b.bankAccountNumber ? b.bankAccountNumber.slice(-4) : null, photoUrl: b.photoUrl,
    }).returning();
    await ensureWallet(tx, p.id);
    if (b.documents.length) await tx.insert(driverDocuments).values(b.documents.map((d) => ({ ...d, partnerId: p.id })));
    await tx.update(users).set({ name: b.fullName }).where(eq(users.id, c.me.id));
    await audit(c.me, "DRIVER_REGISTERED", "partner", p.id, undefined, tx);
    return { partner: p };
  });
});

r.get("me", DRV, async (c) => {
  const p = await me(c.me.id);
  await ensureWallet(db, p.id);
  const [w] = await db.select().from(driverWallets).where(eq(driverWallets.partnerId, p.id));
  const block = await driverBlock(p.id);
  const day = new Date(); day.setUTCHours(day.getUTCHours() + 5, day.getUTCMinutes() + 30); day.setUTCHours(0, 0, 0, 0); day.setTime(day.getTime() - 5.5 * 3600_000);
  const week = new Date(day.getTime() - 6 * 86400_000);
  const [e] = await db.select({
    today: sql<string>`coalesce(sum(${driverTransactions.earningAmount}) filter (where ${driverTransactions.createdAt} >= ${day}), 0)`,
    week: sql<string>`coalesce(sum(${driverTransactions.earningAmount}) filter (where ${driverTransactions.createdAt} >= ${week}), 0)`,
    count: sql<number>`count(*)::int`,
  }).from(driverTransactions).where(and(eq(driverTransactions.partnerId, p.id), eq(driverTransactions.type, "DELIVERY_EARNING")));
  return {
    partner: { id: p.id, fullName: p.fullName, status: p.status, rejectReason: p.rejectReason, isOnline: p.isOnline, vehicleType: p.vehicleType, lat: p.lat, lng: p.lng },
    wallet: w, block, earnings: { today: e.today, week: e.week, completedDeliveries: e.count },
  };
});

r.post("status", DRV, async (c) => {
  const p = await approved(c.me.id);
  const b = await c.body(z.object({ online: z.boolean(), lat: z.number().optional(), lng: z.number().optional() }));
  if (b.online && (b.lat == null || b.lng == null) && (p.lat == null || p.lng == null)) throw new ApiError(400, "Location is required to go online");
  await db.update(deliveryPartners).set({ isOnline: b.online, ...(b.lat != null && b.lng != null ? { lat: b.lat, lng: b.lng, locationUpdatedAt: new Date() } : { locationUpdatedAt: new Date() }) }).where(eq(deliveryPartners.id, p.id));
  return { ok: true };
});
r.post("location", DRV, async (c) => {
  const p = await approved(c.me.id);
  const b = await c.body(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }));
  await db.update(deliveryPartners).set({ lat: b.lat, lng: b.lng, locationUpdatedAt: new Date() }).where(eq(deliveryPartners.id, p.id));
  await checkNearby(p.id, b.lat, b.lng);
  return { ok: true };
});

// ───────────── Offers & active delivery ─────────────
r.get("offers", DRV, async (c) => {
  const p = await approved(c.me.id);
  const block = await driverBlock(p.id);
  return { offers: block.blocked || !p.isOnline ? [] : await listOffers(p.id), block };
});
r.post("offers/:id/accept", DRV, async (c) => { const p = await approved(c.me.id); await acceptOffer(c.params.id, { id: p.id, userId: c.me.id }); return { ok: true }; });
r.post("offers/:id/decline", DRV, async (c) => { const p = await approved(c.me.id); await declineOffer(c.params.id, p.id); return { ok: true }; });

r.get("active", DRV, async (c) => {
  const p = await me(c.me.id);
  const [row] = await db.select({ o: orders, shop: shops, customerName: users.name }).from(orders).innerJoin(shops, eq(shops.id, orders.shopId)).innerJoin(users, eq(users.id, orders.customerId))
    .where(and(eq(orders.partnerId, p.id), inArray(orders.status, ["ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"]))).limit(1);
  if (!row) return { active: null };
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, row.o.id));
  const { o, shop } = row;
  const pickedUp = o.status === "PICKED_UP";
  return {
    active: {
      id: o.id, orderNo: o.orderNo, status: o.status, paymentMethod: o.paymentMethod, cashToCollect: o.paymentMethod === "COD" ? o.total : "0.00", earning: o.driverEarning, instructions: o.instructions,
      shop: { name: shop.name, phone: shop.phone, address: shop.address, lat: shop.lat, lng: shop.lng },
      customer: pickedUp ? { name: row.customerName, phone: o.contactPhone, address: o.addressSnapshot } : { name: row.customerName, address: { village: o.addressSnapshot.village, city: o.addressSnapshot.city, lat: o.addressSnapshot.lat, lng: o.addressSnapshot.lng } },
      items: items.map((i) => ({ name: i.name, quantity: i.quantity })), distanceKm: o.distanceKm,
    },
  };
});
r.post("orders/:id/pickup", DRV, async (c) => { const p = await approved(c.me.id); await markPickedUp(c.params.id, { id: p.id, userId: c.me.id }); return { ok: true }; });
r.post("orders/:id/deliver", DRV, async (c) => {
  const p = await approved(c.me.id);
  const b = await c.body(z.object({ otp: z.string().regex(/^\d{4}$/, "Enter the 4-digit OTP") }));
  const o = await completeDelivery(c.params.id, { id: p.id, userId: c.me.id }, b.otp);
  const block = await driverBlock(p.id);
  return { ok: true, cashCollected: o.paymentMethod === "COD" ? o.total : "0.00", driverEarning: o.driverEarning, block };
});

r.get("history", DRV, async (c) => {
  const p = await me(c.me.id);
  const rows = await db.select({ o: orders, shopName: shops.name }).from(orders).innerJoin(shops, eq(shops.id, orders.shopId))
    .where(and(eq(orders.partnerId, p.id), eq(orders.status, "DELIVERED"))).orderBy(desc(orders.deliveredAt)).limit(50);
  return { deliveries: rows.map(({ o, shopName }) => ({ id: o.id, orderNo: o.orderNo, shopName, deliveredAt: o.deliveredAt, earning: o.driverEarning, method: o.paymentMethod, cash: o.paymentMethod === "COD" ? o.total : "0.00" })) };
});

// ───────────── Wallet & mandatory settlement ─────────────
r.get("wallet", DRV, async (c) => {
  const p = await me(c.me.id);
  await ensureWallet(db, p.id);
  const [w] = await db.select().from(driverWallets).where(eq(driverWallets.partnerId, p.id));
  const [tx, st, cash, merchant] = await Promise.all([
    db.select().from(driverTransactions).where(eq(driverTransactions.partnerId, p.id)).orderBy(desc(driverTransactions.createdAt)).limit(50),
    db.select().from(driverSettlements).where(eq(driverSettlements.partnerId, p.id)).orderBy(desc(driverSettlements.createdAt)).limit(20),
    db.select({ c: driverCashCollections, orderNo: orders.orderNo }).from(driverCashCollections).innerJoin(orders, eq(orders.id, driverCashCollections.orderId)).where(eq(driverCashCollections.partnerId, p.id)).orderBy(desc(driverCashCollections.createdAt)).limit(30),
    db.select({ m: merchantCashLedger, shopName: shops.name, orderNo: orders.orderNo }).from(merchantCashLedger).innerJoin(shops, eq(shops.id, merchantCashLedger.shopId)).innerJoin(orders, eq(orders.id, merchantCashLedger.orderId)).where(and(eq(merchantCashLedger.partnerId, p.id), eq(merchantCashLedger.status, "PENDING"))),
  ]);
  return {
    wallet: w, block: await driverBlock(p.id), transactions: tx, settlements: st,
    cashCollections: cash.map((x) => ({ ...x.c, orderNo: x.orderNo })), merchantCashToHandOver: merchant.map((x) => ({ ...x.m, shopName: x.shopName, orderNo: x.orderNo })),
  };
});

/** Start a settlement: creates a gateway payment (UPI QR/link) for the full outstanding dues. */
r.post("settle", DRV, async (c) => {
  const p = await me(c.me.id);
  await ensureWallet(db, p.id);
  const [w] = await db.select().from(driverWallets).where(eq(driverWallets.partnerId, p.id));
  if (Number(w.outstandingDues) <= 0) throw new ApiError(400, "You have no outstanding dues");
  const [pending] = await db.select().from(driverSettlements).where(and(eq(driverSettlements.partnerId, p.id), eq(driverSettlements.status, "PENDING")));
  if (pending) {
    const [pay] = pending.paymentId ? await db.select().from(payments).where(eq(payments.id, pending.paymentId)) : [];
    if (pay && pay.status === "PENDING" && pending.amount === w.outstandingDues && Date.now() - pay.createdAt.getTime() < 15 * 60_000) return { settlementId: pending.id, payment: publicPayment(pay) };
    await db.update(driverSettlements).set({ status: "FAILED", note: "Superseded by a new attempt" }).where(eq(driverSettlements.id, pending.id));
    if (pay?.status === "PENDING") await db.update(payments).set({ status: "FAILED", failureReason: "SUPERSEDED" }).where(eq(payments.id, pay.id));
  }
  const [st] = await db.insert(driverSettlements).values({ partnerId: p.id, amount: w.outstandingDues }).returning();
  try {
    const pay = await createPayment({ purpose: "DRIVER_SETTLEMENT", settlementId: st.id, amount: w.outstandingDues, userId: c.me.id, phone: c.me.phone });
    return { settlementId: st.id, payment: publicPayment(pay) };
  } catch (e) {
    await db.update(driverSettlements).set({ status: "FAILED", note: "Could not create payment" }).where(eq(driverSettlements.id, st.id));
    throw e;
  }
});
/** Poll settlement. Account unlocks ONLY after the gateway confirms the real payment (webhook or server-side sync). */
r.get("settlements/:id", DRV, async (c) => {
  const p = await me(c.me.id);
  const [st] = await db.select().from(driverSettlements).where(and(eq(driverSettlements.id, c.params.id), eq(driverSettlements.partnerId, p.id)));
  if (!st) throw new ApiError(404, "Settlement not found");
  if (st.paymentId) await syncPayment(st.paymentId);
  const [fresh] = await db.select().from(driverSettlements).where(eq(driverSettlements.id, st.id));
  const [pay] = fresh.paymentId ? await db.select().from(payments).where(eq(payments.id, fresh.paymentId)) : [];
  return { settlement: fresh, payment: pay ? publicPayment(pay) : null, block: await driverBlock(p.id) };
});
void gte;
