/** Shopkeeper portal API – /api/v1/shop/* (role: SHOPKEEPER) */
import { z } from "zod";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  categories, inventory, merchantCashLedger, orderItems, orders, productImages, products, refunds, shopCommissions, shopDocuments,
  shopkeepers, shopPaymentAccounts, shopSettlements, shops, users, vendors,
} from "@/db/schema";
import { ApiError, Router, phoneRe } from "@/lib/router";
import { encryptField } from "@/lib/auth";
import { audit } from "@/lib/notify";
import { advanceAllPending } from "@/lib/dispatch";
import { cancelOrder, expireStaleOrders, shopAction } from "@/lib/orders";
import { postLedger, shopOwnerUserId } from "@/lib/finance";
import { requirementsFor, submitOnboarding, syncVendor } from "@/lib/payments/vendors";
import { toPaise } from "@/lib/money";
import { isOwnedPrivateUploadUrl, isPublicImageUploadUrl } from "@/lib/upload-references";

export const router = new Router();
const r = router;
const SHOP: ["SHOPKEEPER"] = ["SHOPKEEPER"];
const phone = z.string().regex(phoneRe, "Enter a valid 10-digit mobile number");

async function myShop(userId: string) {
  const [sk] = await db.select().from(shopkeepers).where(eq(shopkeepers.userId, userId));
  if (!sk) throw new ApiError(404, "Please register your shop first", { code: "NO_SHOP" });
  const [shop] = await db.select().from(shops).where(eq(shops.shopkeeperId, sk.id));
  if (!shop) throw new ApiError(404, "Please register your shop first", { code: "NO_SHOP" });
  return { sk, shop };
}

// ───────────── Registration & profile ─────────────
r.post("register", SHOP, async (c) => {
  const b = await c.body(z.object({
    ownerName: z.string().trim().min(2).max(80), email: z.string().email().optional().or(z.literal("")), businessDetails: z.string().max(500).optional(), gstin: z.string().max(20).optional(),
    shop: z.object({
      name: z.string().trim().min(2).max(100), categoryId: z.string().uuid(), phone, address: z.string().trim().min(5).max(250), village: z.string().max(80).optional(),
      city: z.string().max(80).optional(), pincode: z.string().regex(/^\d{6}$/).optional().or(z.literal("")), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
      description: z.string().max(400).optional(), photoUrl: z.string().max(300).optional(), opensAt: z.string().regex(/^\d\d:\d\d$/).default("08:00"), closesAt: z.string().regex(/^\d\d:\d\d$/).default("21:00"),
    }),
    documents: z.array(z.object({ type: z.string().max(40), fileUrl: z.string().max(300) })).max(8).default([]),
  }));
  if (b.documents.some((d) => !isOwnedPrivateUploadUrl(d.fileUrl, c.me.id))) throw new ApiError(400, "Documents must be your own private uploads");
  const [exists] = await db.select().from(shopkeepers).where(eq(shopkeepers.userId, c.me.id));
  if (exists) throw new ApiError(409, "You have already registered a shop");
  return db.transaction(async (tx) => {
    const [sk] = await tx.insert(shopkeepers).values({ userId: c.me.id, ownerName: b.ownerName, email: b.email || null, businessDetails: b.businessDetails, gstin: b.gstin }).returning();
    const [shop] = await tx.insert(shops).values({ ...b.shop, pincode: b.shop.pincode || null, shopkeeperId: sk.id }).returning();
    if (b.documents.length) await tx.insert(shopDocuments).values(b.documents.map((d) => ({ ...d, shopId: shop.id })));
    await tx.update(users).set({ name: b.ownerName }).where(eq(users.id, c.me.id));
    await audit(c.me, "SHOP_REGISTERED", "shop", shop.id, undefined, tx);
    return { shop };
  });
});

r.get("me", SHOP, async (c) => {
  const { sk, shop } = await myShop(c.me.id);
  const [acc] = await db.select().from(shopPaymentAccounts).where(eq(shopPaymentAccounts.shopId, shop.id));
  const [vendor] = await db.select().from(vendors).where(eq(vendors.shopId, shop.id));
  const docs = await db.select().from(shopDocuments).where(eq(shopDocuments.shopId, shop.id));
  const [cat] = shop.categoryId ? await db.select().from(categories).where(eq(categories.id, shop.categoryId)) : [];
  return {
    shopkeeper: sk, shop, category: cat ?? null, documents: docs,
    paymentAccount: acc ? { legalName: acc.legalName, mobile: acc.mobile, upiId: acc.upiId, accountHolder: acc.accountHolder, bankLast4: acc.bankAccountLast4, ifsc: acc.ifsc, upiVerified: acc.upiVerified, bankVerified: acc.bankVerified, kycStatus: acc.kycStatus } : null,
    vendor: { status: vendor?.status ?? "NOT_SUBMITTED", provider: vendor?.provider ?? null, rejectionReason: vendor?.rejectionReason ?? null, requirements: vendor ? requirementsFor(acc) : ["Submit your bank account and UPI details"] },
  };
});

r.patch("me", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const b = await c.body(z.object({
    isOpen: z.boolean().optional(), opensAt: z.string().regex(/^\d\d:\d\d$/).optional(), closesAt: z.string().regex(/^\d\d:\d\d$/).optional(), description: z.string().max(400).optional(),
    minOrderAmount: z.number().min(0).max(5000).optional(), deliveryRadiusKm: z.number().min(0.5).max(25).optional(), photoUrl: z.string().max(300).optional(), phone: phone.optional(),
    address: z.string().min(5).max(250).optional(), lat: z.number().optional(), lng: z.number().optional(),
  }));
  const { minOrderAmount, ...rest } = b;
  const [u] = await db.update(shops).set({ ...rest, ...(minOrderAmount != null ? { minOrderAmount: minOrderAmount.toFixed(2) } : {}) }).where(eq(shops.id, shop.id)).returning();
  return { shop: u };
});

r.post("documents", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const b = await c.body(z.object({ type: z.string().max(40), fileUrl: z.string().max(300) }));
  if (!isOwnedPrivateUploadUrl(b.fileUrl, c.me.id)) throw new ApiError(400, "Documents must be your own private uploads");
  const [d] = await db.insert(shopDocuments).values({ ...b, shopId: shop.id }).returning();
  return { document: d };
});

// ───────────── Payment onboarding ─────────────
r.post("payment-account", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const b = await c.body(z.object({
    legalName: z.string().trim().min(2).max(100), mobile: phone, email: z.string().email().optional().or(z.literal("")),
    upiId: z.string().regex(/^[\w.-]{2,}@[a-zA-Z]{2,}$/, "Invalid UPI ID").optional().or(z.literal("")),
    accountHolder: z.string().trim().min(2).max(100), bankAccountNumber: z.string().regex(/^\d{6,18}$/, "Account number must be 6-18 digits"),
    ifsc: z.string().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid IFSC code"), pan: z.string().toUpperCase().regex(/^[A-Z]{5}\d{4}[A-Z]$/, "Invalid PAN").optional().or(z.literal("")),
  }));
  const values = {
    legalName: b.legalName, mobile: b.mobile, email: b.email || null, upiId: b.upiId || null, accountHolder: b.accountHolder,
    bankAccountEnc: encryptField(b.bankAccountNumber), bankAccountLast4: b.bankAccountNumber.slice(-4), ifsc: b.ifsc, pan: b.pan || null,
    upiVerified: false, bankVerified: false, kycStatus: "PENDING", updatedAt: new Date(),
  };
  await db.insert(shopPaymentAccounts).values({ shopId: shop.id, ...values }).onConflictDoUpdate({ target: shopPaymentAccounts.shopId, set: values });
  const status = await submitOnboarding(shop.id);
  await audit(c.me, "PAYMENT_ACCOUNT_SUBMITTED", "shop", shop.id, { status });
  return { status };
});
r.post("payment-account/sync", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const v = await syncVendor(shop.id);
  return { status: v?.status ?? "NOT_SUBMITTED" };
});

// ───────────── Dashboard ─────────────
r.get("dashboard", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const istStart = new Date(); istStart.setUTCHours(istStart.getUTCHours() + 5, istStart.getUTCMinutes() + 30);
  istStart.setUTCHours(0, 0, 0, 0); istStart.setTime(istStart.getTime() - 5.5 * 3600_000);
  const [o] = await db.select({
    total: sql<number>`count(*) filter (where ${orders.status} <> 'PENDING_PAYMENT')::int`,
    today: sql<number>`count(*) filter (where ${orders.createdAt} >= ${istStart} and ${orders.status} <> 'PENDING_PAYMENT')::int`,
    pending: sql<number>`count(*) filter (where ${orders.status} in ('NEW','ACCEPTED','PREPARING','READY_FOR_PICKUP','PICKED_UP'))::int`,
    completed: sql<number>`count(*) filter (where ${orders.status} = 'DELIVERED')::int`,
    cancelled: sql<number>`count(*) filter (where ${orders.status} = 'CANCELLED')::int`,
    sales: sql<string>`coalesce(sum(${orders.subtotal} + ${orders.taxAmount}) filter (where ${orders.status} = 'DELIVERED'), 0)`,
    commission: sql<string>`coalesce(sum(${orders.commissionAmount}) filter (where ${orders.status} = 'DELIVERED'), 0)`,
    net: sql<string>`coalesce(sum(${orders.merchantNet}) filter (where ${orders.status} = 'DELIVERED'), 0)`,
  }).from(orders).where(eq(orders.shopId, shop.id));
  const [p] = await db.select({ available: sql<number>`count(*) filter (where ${products.isAvailable} and ${inventory.quantity} > 0)::int`, all: sql<number>`count(*)::int` })
    .from(products).leftJoin(inventory, eq(inventory.productId, products.id)).where(and(eq(products.shopId, shop.id), eq(products.isDeleted, false)));
  const low = await db.select({ id: products.id, name: products.name, quantity: inventory.quantity, threshold: inventory.lowStockThreshold }).from(products)
    .innerJoin(inventory, eq(inventory.productId, products.id)).where(and(eq(products.shopId, shop.id), eq(products.isDeleted, false), sql`${inventory.quantity} <= ${inventory.lowStockThreshold}`)).limit(10);
  return { shop: { id: shop.id, name: shop.name, status: shop.status, isOpen: shop.isOpen }, stats: o, products: p, lowStock: low };
});

// ───────────── Products & inventory ─────────────
const productBody = z.object({
  name: z.string().trim().min(2).max(120), description: z.string().max(600).optional(), unit: z.string().trim().min(1).max(30).default("1 pc"),
  categoryId: z.string().uuid().optional(), mrp: z.number().positive().max(1_000_000), price: z.number().positive().max(1_000_000),
  isAvailable: z.boolean().default(true), quantity: z.number().int().min(0).max(100000).default(0), lowStockThreshold: z.number().int().min(0).max(1000).default(5),
  images: z.array(z.string().max(300).refine(isPublicImageUploadUrl, "Use a public uploaded product image")).max(5).default([]),
});
r.get("products", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const rows = await db.select({
    p: products, qty: inventory.quantity, low: inventory.lowStockThreshold,
    images: sql<string[]>`coalesce((select array_agg(url order by sort_order) from product_images pi where pi.product_id = ${products.id}), '{}')`,
  }).from(products).leftJoin(inventory, eq(inventory.productId, products.id)).where(and(eq(products.shopId, shop.id), eq(products.isDeleted, false))).orderBy(products.name);
  return { products: rows.map((x) => ({ ...x.p, quantity: x.qty ?? 0, lowStockThreshold: x.low ?? 5, images: x.images })) };
});
r.post("products", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const b = await c.body(productBody);
  if (b.price > b.mrp) throw new ApiError(400, "Selling price cannot be more than MRP");
  return db.transaction(async (tx) => {
    const [p] = await tx.insert(products).values({
      shopId: shop.id, categoryId: b.categoryId ?? shop.categoryId, name: b.name, description: b.description, unit: b.unit, mrp: b.mrp.toFixed(2), price: b.price.toFixed(2), isAvailable: b.isAvailable,
    }).returning();
    await tx.insert(inventory).values({ productId: p.id, quantity: b.quantity, lowStockThreshold: b.lowStockThreshold });
    if (b.images.length) await tx.insert(productImages).values(b.images.map((url, i) => ({ productId: p.id, url, sortOrder: i })));
    return { product: p };
  });
});
r.patch("products/:id", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const b = await c.body(productBody.partial());
  const [cur] = await db.select().from(products).where(and(eq(products.id, c.params.id), eq(products.shopId, shop.id), eq(products.isDeleted, false)));
  if (!cur) throw new ApiError(404, "Product not found");
  const mrp = b.mrp ?? Number(cur.mrp), price = b.price ?? Number(cur.price);
  if (price > mrp) throw new ApiError(400, "Selling price cannot be more than MRP");
  await db.transaction(async (tx) => {
    await tx.update(products).set({
      ...(b.name ? { name: b.name } : {}), ...(b.description !== undefined ? { description: b.description } : {}), ...(b.unit ? { unit: b.unit } : {}),
      ...(b.categoryId ? { categoryId: b.categoryId } : {}), mrp: mrp.toFixed(2), price: price.toFixed(2), ...(b.isAvailable !== undefined ? { isAvailable: b.isAvailable } : {}),
    }).where(eq(products.id, cur.id));
    if (b.quantity !== undefined || b.lowStockThreshold !== undefined)
      await tx.insert(inventory).values({ productId: cur.id, quantity: b.quantity ?? 0, lowStockThreshold: b.lowStockThreshold ?? 5 })
        .onConflictDoUpdate({ target: inventory.productId, set: { ...(b.quantity !== undefined ? { quantity: b.quantity } : {}), ...(b.lowStockThreshold !== undefined ? { lowStockThreshold: b.lowStockThreshold } : {}), updatedAt: new Date() } });
    if (b.images) {
      await tx.delete(productImages).where(eq(productImages.productId, cur.id));
      if (b.images.length) await tx.insert(productImages).values(b.images.map((url, i) => ({ productId: cur.id, url, sortOrder: i })));
    }
  });
  return { ok: true };
});
/** Soft delete: products referenced by past orders must stay for audit. */
r.del("products/:id", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  await db.update(products).set({ isDeleted: true, isAvailable: false }).where(and(eq(products.id, c.params.id), eq(products.shopId, shop.id)));
  return { ok: true };
});

// ───────────── Orders ─────────────
r.get("orders", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  await expireStaleOrders();
  await advanceAllPending();
  const view = c.url.searchParams.get("view") === "history" ? "history" : "active";
  const statuses = view === "history" ? ["DELIVERED", "CANCELLED"] : ["NEW", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"];
  const rows = await db.select({ o: orders, customerName: users.name }).from(orders).innerJoin(users, eq(users.id, orders.customerId))
    .where(and(eq(orders.shopId, shop.id), inArray(orders.status, statuses as never[]))).orderBy(desc(orders.createdAt)).limit(60);
  const items = rows.length ? await db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((x) => x.o.id))) : [];
  return {
    orders: rows.map(({ o, customerName }) => ({
      id: o.id, orderNo: o.orderNo, status: o.status, createdAt: o.createdAt, customerName: customerName ?? "Customer", area: [o.addressSnapshot.village, o.addressSnapshot.city].filter(Boolean).join(", "),
      instructions: o.instructions, paymentMethod: o.paymentMethod, paymentStatus: o.paymentStatus, subtotal: o.subtotal, total: o.total, commissionAmount: o.commissionAmount, merchantNet: o.merchantNet,
      driverAssigned: !!o.partnerId, cancelReason: o.cancelReason, items: items.filter((i) => i.orderId === o.id).map((i) => ({ name: i.name, unit: i.unit, quantity: i.quantity, lineTotal: i.lineTotal })),
    })),
  };
});
r.post("orders/:id/action", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const b = await c.body(z.object({ action: z.enum(["ACCEPT", "PREPARING", "READY"]) }));
  await shopAction(c.params.id, shop.id, b.action, c.me);
  return { ok: true };
});
r.post("orders/:id/reject", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const b = await c.body(z.object({ reason: z.string().trim().min(3).max(200) }));
  const [o] = await db.select().from(orders).where(and(eq(orders.id, c.params.id), eq(orders.shopId, shop.id)));
  if (!o) throw new ApiError(404, "Order not found");
  await cancelOrder(o.id, { id: c.me.id, role: "SHOPKEEPER" }, `Rejected by shop: ${b.reason}`);
  return { ok: true };
});

// ───────────── Finance ─────────────
r.get("finance", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const [s] = await db.select({
    sales: sql<string>`coalesce(sum(${orders.subtotal} + ${orders.taxAmount}) filter (where ${orders.status} = 'DELIVERED'), 0)`,
    online: sql<string>`coalesce(sum(${orders.subtotal} + ${orders.taxAmount}) filter (where ${orders.status} = 'DELIVERED' and ${orders.paymentMethod} = 'ONLINE'), 0)`,
    cod: sql<string>`coalesce(sum(${orders.subtotal} + ${orders.taxAmount}) filter (where ${orders.status} = 'DELIVERED' and ${orders.paymentMethod} = 'COD'), 0)`,
    commission: sql<string>`coalesce(sum(${orders.commissionAmount}) filter (where ${orders.status} = 'DELIVERED'), 0)`,
  }).from(orders).where(eq(orders.shopId, shop.id));
  const [st] = await db.select({
    pending: sql<string>`coalesce(sum(${shopSettlements.amount}) filter (where ${shopSettlements.status} = 'PENDING'), 0)`,
    completed: sql<string>`coalesce(sum(${shopSettlements.amount}) filter (where ${shopSettlements.status} = 'COMPLETED'), 0)`,
  }).from(shopSettlements).where(eq(shopSettlements.shopId, shop.id));
  const [cash] = await db.select({
    pending: sql<string>`coalesce(sum(${merchantCashLedger.amount}) filter (where ${merchantCashLedger.status} = 'PENDING'), 0)`,
    received: sql<string>`coalesce(sum(${merchantCashLedger.amount}) filter (where ${merchantCashLedger.status} = 'HANDED_OVER'), 0)`,
  }).from(merchantCashLedger).where(eq(merchantCashLedger.shopId, shop.id));
  const [rf] = await db.select({ total: sql<string>`coalesce(sum(${refunds.amount}), 0)` }).from(refunds).innerJoin(orders, eq(orders.id, refunds.orderId)).where(eq(orders.shopId, shop.id));
  const tx = await db.select({ o: orders, comm: shopCommissions.status }).from(orders).leftJoin(shopCommissions, eq(shopCommissions.orderId, orders.id))
    .where(and(eq(orders.shopId, shop.id), inArray(orders.status, ["DELIVERED", "CANCELLED"]))).orderBy(desc(orders.createdAt)).limit(100);
  const cashRows = await db.select().from(merchantCashLedger).where(eq(merchantCashLedger.shopId, shop.id));
  return {
    summary: { totalSales: s.sales, onlineSales: s.online, codSales: s.cod, platformCommission: s.commission, pendingSettlements: st.pending, completedSettlements: st.completed, codCashPendingFromDrivers: cash.pending, codCashReceived: cash.received, refunds: rf.total },
    transactions: tx.map(({ o }) => ({
      orderId: o.id, orderNo: o.orderNo, date: o.createdAt, status: o.status, method: o.paymentMethod, subtotal: o.subtotal, tax: o.taxAmount, commission: o.commissionAmount, net: o.merchantNet,
      cash: cashRows.find((x) => x.orderId === o.id)?.status ?? null,
    })),
  };
});
/** Shopkeeper confirms the driver handed over the COD product cash. */
r.post("cash/:orderId/confirm", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  await db.transaction(async (tx) => {
    const [row] = await tx.update(merchantCashLedger).set({ status: "HANDED_OVER", confirmedAt: new Date() })
      .where(and(eq(merchantCashLedger.orderId, c.params.orderId), eq(merchantCashLedger.shopId, shop.id), eq(merchantCashLedger.status, "PENDING"))).returning();
    if (!row) throw new ApiError(409, "Nothing to confirm");
    await postLedger(tx, "MERCHANT_CASH_SETTLED", toPaise(row.amount), { orderId: row.orderId, shopId: shop.id, partnerId: row.partnerId }, "Shop confirmed COD cash receipt");
    await audit(c.me, "COD_CASH_CONFIRMED", "order", row.orderId, { amount: row.amount }, tx);
  });
  return { ok: true };
});
r.get("statement.csv", SHOP, async (c) => {
  const { shop } = await myShop(c.me.id);
  const since = c.url.searchParams.get("from") ? new Date(c.url.searchParams.get("from")!) : new Date(Date.now() - 90 * 86400_000);
  const rows = await db.select().from(orders).where(and(eq(orders.shopId, shop.id), gte(orders.createdAt, isNaN(+since) ? new Date(0) : since), inArray(orders.status, ["DELIVERED", "CANCELLED"]))).orderBy(desc(orders.createdAt));
  const stl = await db.select().from(shopSettlements).where(eq(shopSettlements.shopId, shop.id));
  const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`;
  const lines = [["Order No", "Date (UTC)", "Status", "Payment", "Product amount", "Tax", "Commission %", "Commission", "Net to shop", "Settlement status"].join(",")];
  for (const o of rows)
    lines.push([o.orderNo, o.createdAt.toISOString(), o.status, o.paymentMethod, o.subtotal, o.taxAmount, o.commissionPct, o.commissionAmount, o.merchantNet,
      o.paymentMethod === "ONLINE" ? stl.find((s) => s.orderId === o.id)?.status ?? "-" : "COD cash"].map(q).join(","));
  return new Response(lines.join("\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="settlement-statement-${shop.name.replace(/\W+/g, "_")}.csv"` } });
});
void shopOwnerUserId;
