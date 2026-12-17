/** Admin dashboard API – /api/v1/admin/* (roles: ADMIN, SUPER_ADMIN). Every mutation is written to audit_logs. */
import { z } from "zod";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  auditLogs, categories, deliveryPartners, driverDocuments, driverSettlements, driverTransactions, driverWallets, merchantCashLedger, orders, payments, platformTransactions,
  refunds, shopDocuments, shopkeepers, shopPaymentAccounts, shopSettlements, shops, supportTickets, users, vendors,
} from "@/db/schema";
import { ApiError, Router } from "@/lib/router";
import { audit, notify } from "@/lib/notify";
import { DEFAULT_SETTINGS, getSettings, setSetting, type SettingsMap } from "@/lib/settings";
import { cancelOrder, getOrderDetail } from "@/lib/orders";
import { ensureWallet, postLedger, shopOwnerUserId, verifyDriverSettlement } from "@/lib/finance";
import { adminVendorAction, requirementsFor, syncVendor } from "@/lib/payments/vendors";
import { processRefund } from "@/lib/payments/service";
import { advanceAllPending } from "@/lib/dispatch";
import { fromPaise, toPaise } from "@/lib/money";
import { paymentMode } from "@/lib/payments/cashfree";
import { ensureSeeded } from "@/lib/seed";

export const router = new Router();
const r = router;
const ADM: ("ADMIN" | "SUPER_ADMIN")[] = ["ADMIN", "SUPER_ADMIN"];
const num = (s: string | null) => (s == null || s === "" ? null : Number(s));

async function ledgerTotals() {
  const rows = await db.select({ ledger: platformTransactions.ledger, total: sql<string>`sum(${platformTransactions.amount})` }).from(platformTransactions).groupBy(platformTransactions.ledger);
  return Object.fromEntries(rows.map((x) => [x.ledger, Number(x.total)])) as Record<string, number>;
}

r.get("stats", ADM, async () => {
  await ensureSeeded();
  await advanceAllPending();
  const [u] = await db.select({ customers: sql<number>`count(*) filter (where ${users.role} = 'CUSTOMER')::int` }).from(users);
  const [s] = await db.select({ total: sql<number>`count(*)::int`, active: sql<number>`count(*) filter (where ${shops.status} = 'APPROVED')::int`, pending: sql<number>`count(*) filter (where ${shops.status} = 'PENDING')::int` }).from(shops);
  const [d] = await db.select({ total: sql<number>`count(*)::int`, online: sql<number>`count(*) filter (where ${deliveryPartners.isOnline} and ${deliveryPartners.status} = 'APPROVED')::int`, pending: sql<number>`count(*) filter (where ${deliveryPartners.status} = 'PENDING')::int` }).from(deliveryPartners);
  const [o] = await db.select({
    total: sql<number>`count(*) filter (where ${orders.status} <> 'PENDING_PAYMENT')::int`, completed: sql<number>`count(*) filter (where ${orders.status} = 'DELIVERED')::int`, cancelled: sql<number>`count(*) filter (where ${orders.status} = 'CANCELLED')::int`,
    active: sql<number>`count(*) filter (where ${orders.status} in ('NEW','ACCEPTED','PREPARING','READY_FOR_PICKUP','PICKED_UP'))::int`,
  }).from(orders);
  const [w] = await db.select({ dues: sql<string>`coalesce(sum(${driverWallets.outstandingDues}), 0)`, blocked: sql<number>`count(*) filter (where ${driverWallets.outstandingDues} > 0)::int` }).from(driverWallets);
  const [ss] = await db.select({ v: sql<string>`coalesce(sum(${shopSettlements.amount}), 0)` }).from(shopSettlements).where(eq(shopSettlements.status, "PENDING"));
  const [mc] = await db.select({ v: sql<string>`coalesce(sum(${merchantCashLedger.amount}), 0)` }).from(merchantCashLedger).where(eq(merchantCashLedger.status, "PENDING"));
  const [pf] = await db.select({ n: sql<number>`count(*)::int` }).from(payments).where(eq(payments.status, "FAILED"));
  const [tk] = await db.select({ n: sql<number>`count(*)::int` }).from(supportTickets).where(eq(supportTickets.status, "OPEN"));
  const [rq] = await db.select({ n: sql<number>`count(*)::int` }).from(refunds).where(eq(refunds.status, "REQUESTED"));
  const L = await ledgerTotals();
  const revenue = (L.PLATFORM_COMMISSION ?? 0) + (L.DELIVERY_PLATFORM_SHARE ?? 0) + (L.SUBSCRIPTION ?? 0);
  return {
    customers: u.customers, shops: s, partners: d, orders: o, platformRevenue: revenue.toFixed(2), pendingDriverSettlements: w.dues, driversWithDues: w.blocked,
    pendingMerchantSettlements: (Number(ss.v) + Number(mc.v)).toFixed(2), paymentFailures: pf.n, openTickets: tk.n, openRefunds: rq.n, paymentMode: paymentMode(),
  };
});

// ───────────── Shops ─────────────
r.get("shops", ADM, async (c) => {
  const status = c.url.searchParams.get("status");
  const rows = await db.select({ s: shops, owner: shopkeepers.ownerName, phone: users.phone, vendorStatus: vendors.status, catName: categories.name }).from(shops)
    .innerJoin(shopkeepers, eq(shopkeepers.id, shops.shopkeeperId)).innerJoin(users, eq(users.id, shopkeepers.userId)).leftJoin(vendors, eq(vendors.shopId, shops.id)).leftJoin(categories, eq(categories.id, shops.categoryId))
    .where(status ? eq(shops.status, status as "PENDING") : undefined).orderBy(desc(shops.createdAt)).limit(200);
  return { shops: rows.map((x) => ({ ...x.s, ownerName: x.owner, ownerPhone: x.phone, vendorStatus: x.vendorStatus ?? "NOT_SUBMITTED", categoryName: x.catName })) };
});
r.get("shops/:id", ADM, async (c) => {
  const [s] = await db.select().from(shops).where(eq(shops.id, c.params.id));
  if (!s) throw new ApiError(404, "Shop not found");
  const [docs, acc, vendor] = await Promise.all([
    db.select().from(shopDocuments).where(eq(shopDocuments.shopId, s.id)),
    db.select().from(shopPaymentAccounts).where(eq(shopPaymentAccounts.shopId, s.id)),
    db.select().from(vendors).where(eq(vendors.shopId, s.id)),
  ]);
  const a = acc[0];
  return {
    shop: s, documents: docs, vendor: vendor[0] ? { ...vendor[0], requirements: requirementsFor(a) } : null, simulator: paymentMode() === "simulator",
    paymentAccount: a ? { legalName: a.legalName, upiId: a.upiId, accountHolder: a.accountHolder, bankLast4: a.bankAccountLast4, ifsc: a.ifsc, pan: a.pan, upiVerified: a.upiVerified, bankVerified: a.bankVerified, kycStatus: a.kycStatus } : null,
  };
});
r.post("shops/:id/action", ADM, async (c) => {
  const b = await c.body(z.object({ action: z.enum(["APPROVE", "REJECT", "SUSPEND", "REINSTATE"]), reason: z.string().max(300).optional() }));
  if ((b.action === "REJECT" || b.action === "SUSPEND") && !b.reason) throw new ApiError(400, "A reason is required");
  const status = { APPROVE: "APPROVED", REJECT: "REJECTED", SUSPEND: "SUSPENDED", REINSTATE: "APPROVED" }[b.action] as "APPROVED" | "REJECTED" | "SUSPENDED";
  const [s] = await db.update(shops).set({ status, rejectReason: b.reason ?? null }).where(eq(shops.id, c.params.id)).returning();
  if (!s) throw new ApiError(404, "Shop not found");
  await audit(c.me, `SHOP_${b.action}`, "shop", s.id, { reason: b.reason });
  await notify(await shopOwnerUserId(db, s.id), { type: "SHOP_STATUS", title: `Shop ${status.toLowerCase()}`, body: status === "APPROVED" ? "Your shop is now live for customers." : `Your shop is ${status.toLowerCase()}. ${b.reason ?? ""}` });
  return { ok: true };
});
r.patch("shops/:id/commission", ADM, async (c) => {
  const b = await c.body(z.object({
    commissionPct: z.number().min(0).max(50).nullable().optional(), promoCommissionPct: z.number().min(0).max(50).nullable().optional(), promoDays: z.number().int().min(1).max(365).optional(),
    featured: z.boolean().optional(), promotedDays: z.number().int().min(0).max(365).optional(), subscriptionPlan: z.string().max(30).nullable().optional(), subscriptionFee: z.number().min(0).max(100000).optional(),
  }));
  const set: Partial<typeof shops.$inferInsert> = {};
  if (b.commissionPct !== undefined) set.commissionPct = b.commissionPct == null ? null : b.commissionPct.toFixed(2);
  if (b.promoCommissionPct !== undefined) {
    set.promoCommissionPct = b.promoCommissionPct == null ? null : b.promoCommissionPct.toFixed(2);
    set.promoCommissionUntil = b.promoCommissionPct == null ? null : new Date(Date.now() + (b.promoDays ?? 30) * 86400_000);
  }
  if (b.featured !== undefined) set.featured = b.featured;
  if (b.promotedDays !== undefined) set.promotedUntil = b.promotedDays ? new Date(Date.now() + b.promotedDays * 86400_000) : null;
  if (b.subscriptionPlan !== undefined) set.subscriptionPlan = b.subscriptionPlan;
  if (b.subscriptionFee !== undefined) set.subscriptionFee = b.subscriptionFee.toFixed(2);
  await db.update(shops).set(set).where(eq(shops.id, c.params.id));
  await audit(c.me, "SHOP_COMMISSION_CHANGED", "shop", c.params.id, b);
  return { ok: true };
});
r.post("shops/:id/vendor", ADM, async (c) => {
  const b = await c.body(z.object({ action: z.enum(["VERIFY_BANK", "VERIFY_UPI", "VERIFY_KYC", "ACTIVATE", "REJECT", "SUSPEND"]), reason: z.string().max(300).optional() }));
  return { status: await adminVendorAction(c.params.id, b.action, b.reason, c.me) };
});
r.post("shops/:id/vendor-sync", ADM, async (c) => ({ status: (await syncVendor(c.params.id))?.status ?? "NOT_SUBMITTED" }));
r.post("shops/:id/subscription-charge", ADM, async (c) => {
  const [s] = await db.select().from(shops).where(eq(shops.id, c.params.id));
  if (!s || Number(s.subscriptionFee) <= 0) throw new ApiError(400, "No subscription fee is set for this shop");
  await db.transaction(async (tx) => {
    await postLedger(tx, "SUBSCRIPTION", toPaise(s.subscriptionFee), { shopId: s.id }, `Monthly subscription (${s.subscriptionPlan ?? "plan"})`);
    await tx.update(shops).set({ subscriptionPaidUntil: new Date(Date.now() + 30 * 86400_000) }).where(eq(shops.id, s.id));
    await audit(c.me, "SUBSCRIPTION_RECORDED", "shop", s.id, { amount: s.subscriptionFee }, tx);
  });
  return { ok: true };
});

// ───────────── Drivers ─────────────
r.get("drivers", ADM, async (c) => {
  const status = c.url.searchParams.get("status");
  const rows = await db.select({ p: deliveryPartners, phone: users.phone, dues: driverWallets.outstandingDues, payable: driverWallets.earningsPayable, earned: driverWallets.totalEarned }).from(deliveryPartners)
    .innerJoin(users, eq(users.id, deliveryPartners.userId)).leftJoin(driverWallets, eq(driverWallets.partnerId, deliveryPartners.id))
    .where(status ? eq(deliveryPartners.status, status as "PENDING") : undefined).orderBy(desc(deliveryPartners.createdAt)).limit(200);
  return { drivers: rows.map((x) => ({ ...x.p, phone: x.phone, outstandingDues: x.dues ?? "0.00", earningsPayable: x.payable ?? "0.00", totalEarned: x.earned ?? "0.00" })) };
});
r.get("drivers/:id", ADM, async (c) => {
  const [p] = await db.select().from(deliveryPartners).where(eq(deliveryPartners.id, c.params.id));
  if (!p) throw new ApiError(404, "Driver not found");
  const [docs, hist, tx, st, w] = await Promise.all([
    db.select().from(driverDocuments).where(eq(driverDocuments.partnerId, p.id)),
    db.select().from(orders).where(and(eq(orders.partnerId, p.id), eq(orders.status, "DELIVERED"))).orderBy(desc(orders.deliveredAt)).limit(30),
    db.select().from(driverTransactions).where(eq(driverTransactions.partnerId, p.id)).orderBy(desc(driverTransactions.createdAt)).limit(40),
    db.select().from(driverSettlements).where(eq(driverSettlements.partnerId, p.id)).orderBy(desc(driverSettlements.createdAt)).limit(20),
    db.select().from(driverWallets).where(eq(driverWallets.partnerId, p.id)),
  ]);
  return { partner: p, documents: docs, wallet: w[0] ?? null, deliveries: hist.map((o) => ({ orderNo: o.orderNo, at: o.deliveredAt, earning: o.driverEarning, method: o.paymentMethod })), transactions: tx, settlements: st };
});
r.post("drivers/:id/action", ADM, async (c) => {
  const b = await c.body(z.object({ action: z.enum(["APPROVE", "REJECT", "SUSPEND", "REINSTATE"]), reason: z.string().max(300).optional() }));
  if ((b.action === "REJECT" || b.action === "SUSPEND") && !b.reason) throw new ApiError(400, "A reason is required");
  const status = { APPROVE: "APPROVED", REJECT: "REJECTED", SUSPEND: "SUSPENDED", REINSTATE: "APPROVED" }[b.action] as "APPROVED" | "REJECTED" | "SUSPENDED";
  const [p] = await db.update(deliveryPartners).set({ status, rejectReason: b.reason ?? null, ...(status !== "APPROVED" ? { isOnline: false } : {}) }).where(eq(deliveryPartners.id, c.params.id)).returning();
  if (!p) throw new ApiError(404, "Driver not found");
  await audit(c.me, `DRIVER_${b.action}`, "partner", p.id, { reason: b.reason });
  await notify(p.userId, { type: "DRIVER_STATUS", title: `Account ${status.toLowerCase()}`, body: status === "APPROVED" ? "You are approved. Go online to receive orders." : `Your account is ${status.toLowerCase()}. ${b.reason ?? ""}` });
  return { ok: true };
});
/** Manual adjustment of a driver's dues (e.g. dispute outcome). Signed amount; negative reduces dues. */
r.post("drivers/:id/adjust", ADM, async (c) => {
  const b = await c.body(z.object({ amount: z.number().refine((v) => v !== 0 && Math.abs(v) <= 100000), note: z.string().trim().min(5).max(200) }));
  await db.transaction(async (tx) => {
    await ensureWallet(tx, c.params.id);
    const [w] = await tx.select().from(driverWallets).where(eq(driverWallets.partnerId, c.params.id)).for("update");
    const after = Math.max(0, toPaise(w.outstandingDues) + toPaise(b.amount));
    await tx.update(driverWallets).set({ outstandingDues: fromPaise(after), updatedAt: new Date() }).where(eq(driverWallets.partnerId, c.params.id));
    await tx.insert(driverTransactions).values({ partnerId: c.params.id, type: "ADJUSTMENT", earningAmount: "0", duesDelta: b.amount.toFixed(2), duesAfter: fromPaise(after), note: `Admin: ${b.note}` });
    await postLedger(tx, "DRIVER_DUES_ADJUSTMENT", toPaise(b.amount), { partnerId: c.params.id }, b.note);
    await audit(c.me, "DRIVER_DUES_ADJUSTED", "partner", c.params.id, b, tx);
  });
  return { ok: true };
});

// ───────────── Orders ─────────────
r.get("orders", ADM, async (c) => {
  const q = c.url.searchParams, status = q.get("status"), s = q.get("q");
  const conds = [];
  if (status) conds.push(eq(orders.status, status as "NEW"));
  if (s) conds.push(ilike(orders.orderNo, `%${s.replace(/[\\%_]/g, "")}%`));
  const rows = await db.select({ o: orders, shopName: shops.name, customer: users.name, phone: users.phone }).from(orders).innerJoin(shops, eq(shops.id, orders.shopId)).innerJoin(users, eq(users.id, orders.customerId))
    .where(conds.length ? and(...conds) : undefined).orderBy(desc(orders.createdAt)).limit(100);
  return { orders: rows.map(({ o, shopName, customer, phone }) => ({ id: o.id, orderNo: o.orderNo, status: o.status, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, total: o.total, commission: o.commissionAmount, createdAt: o.createdAt, shopName, customer, phone, driverAssigned: !!o.partnerId })) };
});
r.get("orders/:id", ADM, async (c) => {
  const d = await getOrderDetail(c.params.id);
  if (!d) throw new ApiError(404, "Order not found");
  return { ...d, payment: d.payment ? { ...d.payment, qrImage: null } : null };
});
r.post("orders/:id/cancel", ADM, async (c) => {
  const b = await c.body(z.object({ reason: z.string().trim().min(3).max(200) }));
  await cancelOrder(c.params.id, { id: c.me.id, role: c.me.role }, `Cancelled by admin: ${b.reason}`);
  await audit(c.me, "ORDER_CANCELLED_BY_ADMIN", "order", c.params.id, b);
  return { ok: true };
});

// ───────────── Finance ─────────────
r.get("finance", ADM, async () => {
  const L = await ledgerTotals();
  const g = (k: string) => L[k] ?? 0;
  const [w] = await db.select({ dues: sql<string>`coalesce(sum(${driverWallets.outstandingDues}),0)`, payable: sql<string>`coalesce(sum(${driverWallets.earningsPayable}),0)` }).from(driverWallets);
  const [ss] = await db.select({ pending: sql<string>`coalesce(sum(${shopSettlements.amount}) filter (where ${shopSettlements.status}='PENDING'),0)`, done: sql<string>`coalesce(sum(${shopSettlements.amount}) filter (where ${shopSettlements.status}='COMPLETED'),0)` }).from(shopSettlements);
  const [mc] = await db.select({ pending: sql<string>`coalesce(sum(${merchantCashLedger.amount}) filter (where ${merchantCashLedger.status}='PENDING'),0)` }).from(merchantCashLedger);
  const net = g("PLATFORM_COMMISSION") + g("DELIVERY_PLATFORM_SHARE") + g("SUBSCRIPTION") - g("GATEWAY_CHARGE");
  return {
    totals: {
      customerCollections: (g("CUSTOMER_COLLECTION_ONLINE") + g("CUSTOMER_COLLECTION_COD")).toFixed(2), onlineCollections: g("CUSTOMER_COLLECTION_ONLINE").toFixed(2), codCollections: g("CUSTOMER_COLLECTION_COD").toFixed(2),
      platformCommissions: g("PLATFORM_COMMISSION").toFixed(2), deliveryPlatformShare: g("DELIVERY_PLATFORM_SHARE").toFixed(2), subscriptions: g("SUBSCRIPTION").toFixed(2),
      shopkeeperSettlementsCompleted: ss.done, shopkeeperSettlementsPending: ss.pending, merchantCodCashPending: mc.pending, driverEarnings: g("DRIVER_EARNING").toFixed(2), driverOutstandingDues: w.dues, driverEarningsPayable: w.payable,
      driverDuesCollected: g("DRIVER_DUES_COLLECTED").toFixed(2), refunds: g("REFUND").toFixed(2), gatewayChargesEstimated: g("GATEWAY_CHARGE").toFixed(2), netPlatformRevenue: net.toFixed(2),
    },
    ledgers: L,
  };
});
r.get("ledger", ADM, async (c) => {
  const l = c.url.searchParams.get("ledger");
  const rows = await db.select().from(platformTransactions).where(l ? eq(platformTransactions.ledger, l) : undefined).orderBy(desc(platformTransactions.createdAt)).limit(150);
  return { entries: rows };
});
r.get("shop-settlements", ADM, async (c) => {
  const st = c.url.searchParams.get("status") ?? "PENDING";
  const rows = await db.select({ s: shopSettlements, shopName: shops.name, orderNo: orders.orderNo }).from(shopSettlements).innerJoin(shops, eq(shops.id, shopSettlements.shopId)).innerJoin(orders, eq(orders.id, shopSettlements.orderId))
    .where(eq(shopSettlements.status, st as "PENDING")).orderBy(desc(shopSettlements.createdAt)).limit(100);
  return { settlements: rows.map((x) => ({ ...x.s, shopName: x.shopName, orderNo: x.orderNo })) };
});
r.post("shop-settlements/:id/complete", ADM, async (c) => {
  const b = await c.body(z.object({ reference: z.string().trim().min(3).max(60) }));
  const [s] = await db.update(shopSettlements).set({ status: "COMPLETED", reference: b.reference, settledAt: new Date() }).where(and(eq(shopSettlements.id, c.params.id), eq(shopSettlements.status, "PENDING"))).returning();
  if (!s) throw new ApiError(409, "Settlement is not pending");
  await postLedger(db, "SHOP_SETTLEMENT_PAID", toPaise(s.amount), { shopId: s.shopId, orderId: s.orderId }, `Settled ref ${b.reference}`);
  await audit(c.me, "SHOP_SETTLEMENT_COMPLETED", "settlement", s.id, b);
  await notify(await shopOwnerUserId(db, s.shopId), { type: "SETTLEMENT", title: "Settlement completed", body: `₹${s.amount} settled (ref ${b.reference}).` });
  return { ok: true };
});
r.get("merchant-cash", ADM, async () => {
  const rows = await db.select({ m: merchantCashLedger, shopName: shops.name, orderNo: orders.orderNo, driver: deliveryPartners.fullName }).from(merchantCashLedger)
    .innerJoin(shops, eq(shops.id, merchantCashLedger.shopId)).innerJoin(orders, eq(orders.id, merchantCashLedger.orderId)).innerJoin(deliveryPartners, eq(deliveryPartners.id, merchantCashLedger.partnerId))
    .orderBy(desc(merchantCashLedger.createdAt)).limit(100);
  return { entries: rows.map((x) => ({ ...x.m, shopName: x.shopName, orderNo: x.orderNo, driver: x.driver })) };
});
r.get("refunds", ADM, async () => {
  const rows = await db.select({ f: refunds, orderNo: orders.orderNo }).from(refunds).innerJoin(orders, eq(orders.id, refunds.orderId)).orderBy(desc(refunds.createdAt)).limit(100);
  return { refunds: rows.map((x) => ({ ...x.f, orderNo: x.orderNo })) };
});
r.post("refunds/:id/process", ADM, async (c) => ({ refund: await processRefund(c.params.id, c.me) }));
r.get("payments", ADM, async () => {
  const rows = await db.select().from(payments).orderBy(desc(payments.createdAt)).limit(100);
  return { payments: rows.map((p) => ({ ...p, qrImage: null, paymentSessionId: null })) };
});

// ───────────── Disputes / tickets ─────────────
r.get("tickets", ADM, async (c) => {
  const st = c.url.searchParams.get("status") ?? "OPEN";
  const rows = await db.select({ t: supportTickets, name: users.name, phone: users.phone, role: users.role }).from(supportTickets).innerJoin(users, eq(users.id, supportTickets.userId))
    .where(eq(supportTickets.status, st as "OPEN")).orderBy(desc(supportTickets.createdAt)).limit(100);
  const sIds = rows.map((x) => x.t.settlementId).filter(Boolean) as string[];
  const sts = sIds.length ? await db.select().from(driverSettlements).where(inArray(driverSettlements.id, sIds)) : [];
  return { tickets: rows.map((x) => ({ ...x.t, userName: x.name, userPhone: x.phone, userRole: x.role, settlement: sts.find((s) => s.id === x.t.settlementId) ?? null })) };
});
/**
 * Resolve a ticket. For driver settlement disputes:
 *  CONFIRM_PAID – admin verified the payment in the bank/UPI statement (audited) → settlement verified, dues reduced, account unlocks
 *  WAIVE        – dues waived by admin → dues reduced, ledger adjustment
 *  REJECT       – dispute rejected → settlement returns to PENDING, driver still owes
 * A driver-uploaded screenshot alone never unlocks an account.
 */
r.post("tickets/:id/resolve", ADM, async (c) => {
  const b = await c.body(z.object({ resolution: z.string().trim().min(3).max(500), outcome: z.enum(["RESOLVED", "REJECTED"]).default("RESOLVED"), settlementAction: z.enum(["CONFIRM_PAID", "WAIVE", "REJECT"]).optional() }));
  await db.transaction(async (tx) => {
    const [t] = await tx.select().from(supportTickets).where(eq(supportTickets.id, c.params.id)).for("update");
    if (!t || t.status !== "OPEN") throw new ApiError(409, "Ticket is not open");
    if (t.settlementId && b.settlementAction) {
      const [st] = await tx.select().from(driverSettlements).where(eq(driverSettlements.id, t.settlementId));
      if (!st || !["DISPUTED", "PENDING", "FAILED"].includes(st.status)) throw new ApiError(409, "Settlement is already closed");
      if (b.settlementAction === "CONFIRM_PAID") {
        await tx.update(driverSettlements).set({ status: "PENDING" }).where(eq(driverSettlements.id, st.id));
        await verifyDriverSettlement(tx, st.id);
        await tx.update(driverSettlements).set({ note: `Verified manually by admin: ${b.resolution}` }).where(eq(driverSettlements.id, st.id));
      } else if (b.settlementAction === "WAIVE") {
        await ensureWallet(tx, st.partnerId);
        const [w] = await tx.select().from(driverWallets).where(eq(driverWallets.partnerId, st.partnerId)).for("update");
        const after = Math.max(0, toPaise(w.outstandingDues) - toPaise(st.amount));
        await tx.update(driverWallets).set({ outstandingDues: fromPaise(after), updatedAt: new Date() }).where(eq(driverWallets.partnerId, st.partnerId));
        await tx.update(driverSettlements).set({ status: "WAIVED", note: b.resolution }).where(eq(driverSettlements.id, st.id));
        await tx.insert(driverTransactions).values({ partnerId: st.partnerId, type: "ADJUSTMENT", earningAmount: "0", duesDelta: fromPaise(-toPaise(st.amount)), duesAfter: fromPaise(after), note: `Dues waived: ${b.resolution}` });
        await postLedger(tx, "DRIVER_DUES_ADJUSTMENT", -toPaise(st.amount), { partnerId: st.partnerId }, `Waived: ${b.resolution}`);
      } else {
        await tx.update(driverSettlements).set({ status: "FAILED", note: `Dispute rejected: ${b.resolution}` }).where(eq(driverSettlements.id, st.id));
      }
    }
    await tx.update(supportTickets).set({ status: b.outcome, resolution: b.resolution, resolvedBy: c.me.id, resolvedAt: new Date() }).where(eq(supportTickets.id, t.id));
    await notify(t.userId, { type: "TICKET_RESOLVED", title: "Support request updated", body: b.resolution }, tx);
    await audit(c.me, "TICKET_RESOLVED", "ticket", t.id, b, tx);
  });
  return { ok: true };
});

// ───────────── Settings, categories, users, audit ─────────────
const settingSchemas: { [K in keyof SettingsMap]: z.ZodType<SettingsMap[K]> } = {
  commission_global_pct: z.number().min(0).max(50), tax_pct: z.number().min(0).max(28),
  delivery_fee_tiers: z.array(z.object({ upToKm: z.number().positive().max(50), fee: z.number().min(0).max(1000) })).min(1).max(10),
  driver_share_pct: z.number().min(0).max(100), offer_timeout_seconds: z.number().int().min(10).max(300), dispatch_radii_km: z.array(z.number().positive().max(50)).min(1).max(5),
  driver_dues_limit: z.number().min(0).max(100000), gateway_fee_pct: z.number().min(0).max(10), platform_name: z.string().min(2).max(40), support_phone: z.string().min(5).max(20),
};
r.get("settings", ADM, async () => ({ settings: await getSettings(), defaults: DEFAULT_SETTINGS }));
r.put("settings", ADM, async (c) => {
  const b = await c.body(z.object({ key: z.string(), value: z.unknown() }));
  if (!(b.key in settingSchemas)) throw new ApiError(400, "Unknown setting");
  const k = b.key as keyof SettingsMap;
  const value = settingSchemas[k].parse(b.value);
  const before = (await getSettings())[k];
  await setSetting(k, value);
  await audit(c.me, "SETTING_CHANGED", "setting", k, { before, after: value });
  return { ok: true };
});
r.get("categories", ADM, async () => ({ categories: await db.select().from(categories).orderBy(categories.sortOrder, categories.name) }));
r.post("categories", ADM, async (c) => {
  const b = await c.body(z.object({ name: z.string().trim().min(2).max(60), nameHi: z.string().max(60).optional(), icon: z.string().max(8).default("🛒"), commissionPct: z.number().min(0).max(50).nullable().optional() }));
  const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const [cat] = await db.insert(categories).values({ name: b.name, nameHi: b.nameHi, icon: b.icon, slug, commissionPct: b.commissionPct == null ? null : b.commissionPct.toFixed(2), sortOrder: 100 }).onConflictDoNothing().returning();
  if (!cat) throw new ApiError(409, "Category already exists");
  await audit(c.me, "CATEGORY_CREATED", "category", cat.id, b);
  return { category: cat };
});
r.patch("categories/:id", ADM, async (c) => {
  const b = await c.body(z.object({ active: z.boolean().optional(), commissionPct: z.number().min(0).max(50).nullable().optional(), name: z.string().min(2).max(60).optional(), nameHi: z.string().max(60).optional() }));
  await db.update(categories).set({ ...(b.active !== undefined ? { active: b.active } : {}), ...(b.name ? { name: b.name } : {}), ...(b.nameHi !== undefined ? { nameHi: b.nameHi } : {}), ...(b.commissionPct !== undefined ? { commissionPct: b.commissionPct == null ? null : b.commissionPct.toFixed(2) } : {}) }).where(eq(categories.id, c.params.id));
  await audit(c.me, "CATEGORY_UPDATED", "category", c.params.id, b);
  return { ok: true };
});
r.get("users", ADM, async (c) => {
  const role = c.url.searchParams.get("role"), q = c.url.searchParams.get("q");
  const conds = [];
  if (role) conds.push(eq(users.role, role as "CUSTOMER"));
  if (q) conds.push(or(ilike(users.phone, `%${q.replace(/[\\%_]/g, "")}%`), ilike(users.name, `%${q.replace(/[\\%_]/g, "")}%`)));
  return { users: await db.select({ id: users.id, phone: users.phone, name: users.name, role: users.role, status: users.status, createdAt: users.createdAt }).from(users).where(conds.length ? and(...conds) : undefined).orderBy(desc(users.createdAt)).limit(100) };
});
r.patch("users/:id/status", ADM, async (c) => {
  const b = await c.body(z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]) }));
  const [t] = await db.select().from(users).where(eq(users.id, c.params.id));
  if (!t) throw new ApiError(404, "User not found");
  if (t.role === "SUPER_ADMIN" || (t.role === "ADMIN" && c.me.role !== "SUPER_ADMIN")) throw new ApiError(403, "Not allowed");
  await db.update(users).set({ status: b.status }).where(eq(users.id, t.id));
  await audit(c.me, "USER_STATUS_CHANGED", "user", t.id, b);
  return { ok: true };
});
r.get("audit-logs", ADM, async () => ({ logs: await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100) }));
