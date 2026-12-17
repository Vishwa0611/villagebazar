/**
 * Financial core. Every function that moves money expects to run inside a DB transaction.
 * Ledgers are append-only: reversals are posted as negative rows.
 *
 * Money separation:
 *  - Merchant money   → merchant_payable ledger, shop_settlements (online), merchant_cash_ledger (COD cash held by driver)
 *  - Driver money     → driver_wallets / driver_transactions
 *  - Platform revenue → PLATFORM_COMMISSION, DELIVERY_PLATFORM_SHARE, SUBSCRIPTION (minus GATEWAY_CHARGE)
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  driverCashCollections, driverTransactions, driverWallets, merchantCashLedger, orders, orderStatusHistory,
  platformTransactions, refunds, payments, shopCommissions, shopSettlements, shops, deliveryPartners, shopkeepers, driverSettlements,
} from "@/db/schema";
import { fromPaise, pctOf, toPaise } from "@/lib/money";
import { notify } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import type { Exec, Tx } from "@/lib/tx";

type Order = typeof orders.$inferSelect;

export async function postLedger(
  exec: Exec, ledger: string, amountPaise: number,
  ref: { orderId?: string; shopId?: string; partnerId?: string; paymentId?: string }, description: string,
) {
  if (amountPaise === 0) return;
  await exec.insert(platformTransactions).values({ ledger, amount: fromPaise(amountPaise), description, ...ref });
}

export async function ensureWallet(exec: Exec, partnerId: string) {
  await exec.insert(driverWallets).values({ partnerId }).onConflictDoNothing();
}

export async function addHistory(exec: Exec, orderId: string, status: string, actor: { id?: string; role?: string } | null, note?: string) {
  await exec.insert(orderStatusHistory).values({ orderId, status, actorId: actor?.id, actorRole: actor?.role ?? "SYSTEM", note });
}

async function shopOwnerUserId(exec: Exec, shopId: string): Promise<string | null> {
  const [r] = await exec.select({ uid: shopkeepers.userId }).from(shops).innerJoin(shopkeepers, eq(shops.shopkeeperId, shopkeepers.id)).where(eq(shops.id, shopId));
  return r?.uid ?? null;
}
export { shopOwnerUserId };

/** Is this driver allowed to receive/accept orders? Enforces the mandatory settlement rule. */
export async function driverBlock(partnerId: string, exec: Exec = db) {
  const s = await getSettings();
  await ensureWallet(exec, partnerId);
  const [w] = await exec.select().from(driverWallets).where(eq(driverWallets.partnerId, partnerId));
  const dues = toPaise(w.outstandingDues);
  const limit = toPaise(s.driver_dues_limit);
  if (dues > limit) {
    const [pending] = await exec.select({ n: sql<number>`count(*)::int` }).from(driverSettlements)
      .where(and(eq(driverSettlements.partnerId, partnerId), eq(driverSettlements.status, "PENDING")));
    return {
      blocked: true as const, dues: fromPaise(dues),
      reason: pending.n > 0 ? "Payment verification pending. Account stays restricted until the payment is verified." : `Unpaid platform dues of ₹${fromPaise(dues)}. Pay to continue receiving orders.`,
    };
  }
  return { blocked: false as const, dues: fromPaise(dues), reason: null };
}

/** Called inside the tx where a verified successful payment has been recorded. */
export async function onOrderPaymentVerified(tx: Tx, orderId: string, paymentId: string, amount: string) {
  const [o] = await tx.update(orders).set({ status: "NEW", paymentStatus: "PAID" })
    .where(and(eq(orders.id, orderId), eq(orders.status, "PENDING_PAYMENT"))).returning();
  if (!o) {
    // Paid for an order that is no longer payable (cancelled / expired) → refund automatically.
    const [ord] = await tx.select().from(orders).where(eq(orders.id, orderId));
    if (ord) {
      await tx.update(orders).set({ paymentStatus: "REFUND_PENDING" }).where(eq(orders.id, orderId));
      await tx.insert(refunds).values({ paymentId, orderId, amount, reason: "Payment received after order was cancelled" }).onConflictDoNothing();
      await postLedger(tx, "CUSTOMER_COLLECTION_ONLINE", toPaise(amount), { orderId, paymentId }, `Late payment ${ord.orderNo}`);
      await notify(ord.customerId, { type: "REFUND", title: "Refund initiated", body: `Your payment for order ${ord.orderNo} will be refunded.` }, tx);
    }
    return;
  }
  await addHistory(tx, o.id, "NEW", null, "Online payment verified");
  await tx.insert(shopCommissions).values({
    shopId: o.shopId, orderId: o.id, baseAmount: o.subtotal, ratePct: o.commissionPct, amount: o.commissionAmount, source: o.commissionSource,
  }).onConflictDoNothing();
  await tx.insert(shopSettlements).values({ shopId: o.shopId, orderId: o.id, amount: o.merchantNet }).onConflictDoNothing();
  const ref = { orderId: o.id, shopId: o.shopId, paymentId };
  const s = await getSettings();
  await postLedger(tx, "CUSTOMER_COLLECTION_ONLINE", toPaise(amount), ref, `Online payment ${o.orderNo}`);
  await postLedger(tx, "MERCHANT_PAYABLE", toPaise(o.merchantNet), ref, `Shop share ${o.orderNo}`);
  await postLedger(tx, "PLATFORM_COMMISSION", toPaise(o.commissionAmount), ref, `Commission ${o.commissionPct}% ${o.orderNo}`);
  await postLedger(tx, "GATEWAY_CHARGE", pctOf(toPaise(amount), s.gateway_fee_pct), ref, `Estimated gateway fee ${o.orderNo}`);
  await notify(o.customerId, { type: "PAYMENT_SUCCESS", title: "Payment successful", body: `₹${amount} received for order ${o.orderNo}.`, data: { orderId: o.id } }, tx);
  const owner = await shopOwnerUserId(tx, o.shopId);
  await notify(owner, { type: "NEW_ORDER", title: "New order (paid online)", body: `Order ${o.orderNo} – ₹${o.total}. Please accept it.`, data: { orderId: o.id } }, tx);
  await notify(owner, { type: "PAYMENT_RECEIVED", title: "Payment received", body: `₹${o.merchantNet} will be settled for order ${o.orderNo}.` }, tx);
}

/** Reverse financial effects of a cancelled order (before delivery). Creates a refund request if it was paid online. */
export async function reverseOrderFinance(tx: Tx, o: Order) {
  if (o.paymentMethod !== "ONLINE" || o.paymentStatus !== "PAID") return;
  const [pay] = await tx.select().from(payments).where(and(eq(payments.orderId, o.id), eq(payments.status, "SUCCESS")));
  const ref = { orderId: o.id, shopId: o.shopId, paymentId: pay?.id };
  await tx.update(shopCommissions).set({ status: "VOID" }).where(eq(shopCommissions.orderId, o.id));
  await tx.update(shopSettlements).set({ status: "VOID" }).where(and(eq(shopSettlements.orderId, o.id), eq(shopSettlements.status, "PENDING")));
  await postLedger(tx, "MERCHANT_PAYABLE", -toPaise(o.merchantNet), ref, `Reversal ${o.orderNo}`);
  await postLedger(tx, "PLATFORM_COMMISSION", -toPaise(o.commissionAmount), ref, `Reversal ${o.orderNo}`);
  if (pay) await tx.insert(refunds).values({ paymentId: pay.id, orderId: o.id, amount: o.total, reason: o.cancelReason ?? "Order cancelled" }).onConflictDoNothing();
  await tx.update(orders).set({ paymentStatus: "REFUND_PENDING" }).where(eq(orders.id, o.id));
  await notify(o.customerId, { type: "REFUND", title: "Refund requested", body: `₹${o.total} will be refunded for order ${o.orderNo}.`, data: { orderId: o.id } }, tx);
}

/** Run when the driver confirms delivery with the correct OTP. Splits money into the separate ledgers. */
export async function finalizeDelivery(tx: Tx, o: Order, partnerId: string) {
  await ensureWallet(tx, partnerId);
  const earn = toPaise(o.driverEarning);
  const share = toPaise(o.platformDeliveryShare);
  const ref = { orderId: o.id, shopId: o.shopId, partnerId };
  const [wallet] = await tx.select().from(driverWallets).where(eq(driverWallets.partnerId, partnerId)).for("update");

  await postLedger(tx, "DELIVERY_PLATFORM_SHARE", share, ref, `Delivery commission ${o.orderNo}`);
  await postLedger(tx, "DRIVER_EARNING", earn, ref, `Driver earning ${o.orderNo}`);

  if (o.paymentMethod === "COD") {
    const total = toPaise(o.total);
    const commission = toPaise(o.commissionAmount);
    const merchantNet = toPaise(o.merchantNet);
    const platformDue = share + commission; // what the driver must remit to the platform
    // total = driver earning (kept) + platform due + merchant net  (invariant)
    if (earn + platformDue + merchantNet !== total) throw new Error("COD split invariant violated");
    await tx.insert(driverCashCollections).values({
      orderId: o.id, partnerId, totalCollected: o.total, productAmount: o.subtotal, deliveryFee: o.deliveryFee,
      driverEarning: o.driverEarning, platformDeliveryShare: o.platformDeliveryShare, shopCommission: o.commissionAmount,
      merchantNet: o.merchantNet, platformDue: fromPaise(platformDue),
    });
    await tx.insert(merchantCashLedger).values({ shopId: o.shopId, orderId: o.id, partnerId, amount: o.merchantNet });
    await tx.insert(shopCommissions).values({
      shopId: o.shopId, orderId: o.id, baseAmount: o.subtotal, ratePct: o.commissionPct, amount: o.commissionAmount, source: o.commissionSource,
    }).onConflictDoNothing();
    await postLedger(tx, "CUSTOMER_COLLECTION_COD", total, ref, `COD collected ${o.orderNo}`);
    await postLedger(tx, "PLATFORM_COMMISSION", commission, ref, `Commission ${o.commissionPct}% ${o.orderNo}`);
    await postLedger(tx, "MERCHANT_CASH_HELD", merchantNet, ref, `Cash held for shop ${o.orderNo}`);
    await postLedger(tx, "DRIVER_DUES_ACCRUED", platformDue, ref, `Dues ${o.orderNo}`);
    const duesAfter = toPaise(wallet.outstandingDues) + platformDue;
    await tx.update(driverWallets).set({
      outstandingDues: fromPaise(duesAfter), totalEarned: fromPaise(toPaise(wallet.totalEarned) + earn), updatedAt: new Date(),
    }).where(eq(driverWallets.partnerId, partnerId));
    await tx.insert(driverTransactions).values([
      { partnerId, orderId: o.id, type: "DELIVERY_EARNING", earningAmount: fromPaise(earn), duesDelta: "0", duesAfter: wallet.outstandingDues, note: `Kept from COD cash ${o.orderNo}` },
      { partnerId, orderId: o.id, type: "PLATFORM_DUE", earningAmount: "0", duesDelta: fromPaise(platformDue), duesAfter: fromPaise(duesAfter), note: `Delivery commission + shop commission ${o.orderNo}` },
    ]);
    await tx.update(orders).set({ paymentStatus: "COD_COLLECTED" }).where(eq(orders.id, o.id));
    const block = await driverBlock(partnerId, tx);
    const [dp] = await tx.select({ uid: deliveryPartners.userId }).from(deliveryPartners).where(eq(deliveryPartners.id, partnerId));
    await notify(dp?.uid, {
      type: "PAYMENT_DUE", title: block.blocked ? "Payment due – account restricted" : "Payment due",
      body: `You owe ₹${fromPaise(duesAfter)} to the platform. ${block.blocked ? "Pay it to receive new orders." : ""}`,
    }, tx);
    const owner = await shopOwnerUserId(tx, o.shopId);
    await notify(owner, { type: "COD_CASH", title: "Cash to receive from driver", body: `₹${o.merchantNet} (order ${o.orderNo}) – confirm once the driver hands it over.` }, tx);
  } else {
    // Online: the platform holds the delivery fee; it owes the driver their earning.
    await tx.update(driverWallets).set({
      earningsPayable: fromPaise(toPaise(wallet.earningsPayable) + earn), totalEarned: fromPaise(toPaise(wallet.totalEarned) + earn), updatedAt: new Date(),
    }).where(eq(driverWallets.partnerId, partnerId));
    await tx.insert(driverTransactions).values({
      partnerId, orderId: o.id, type: "DELIVERY_EARNING", earningAmount: fromPaise(earn), duesDelta: "0", duesAfter: wallet.outstandingDues, note: `Online order ${o.orderNo}`,
    });
  }
  await tx.update(shops).set({ orderCount: sql`${shops.orderCount} + 1` }).where(eq(shops.id, o.shopId));
}

/** Driver paid dues and the gateway verified it. Unlocks the account when dues fall within the limit. */
export async function verifyDriverSettlement(tx: Tx, settlementId: string) {
  const [st] = await tx.update(driverSettlements).set({ status: "VERIFIED", verifiedAt: new Date(), receiptNo: "RCPT-" + Date.now().toString(36).toUpperCase() })
    .where(and(eq(driverSettlements.id, settlementId), eq(driverSettlements.status, "PENDING"))).returning();
  if (!st) return;
  await ensureWallet(tx, st.partnerId);
  const [w] = await tx.select().from(driverWallets).where(eq(driverWallets.partnerId, st.partnerId)).for("update");
  const after = Math.max(0, toPaise(w.outstandingDues) - toPaise(st.amount));
  await tx.update(driverWallets).set({
    outstandingDues: fromPaise(after), totalSettled: fromPaise(toPaise(w.totalSettled) + toPaise(st.amount)), updatedAt: new Date(),
  }).where(eq(driverWallets.partnerId, st.partnerId));
  await tx.insert(driverTransactions).values({
    partnerId: st.partnerId, type: "SETTLEMENT", earningAmount: "0", duesDelta: fromPaise(-toPaise(st.amount)), duesAfter: fromPaise(after), note: `Settlement ${st.receiptNo}`,
  });
  await postLedger(tx, "DRIVER_DUES_COLLECTED", toPaise(st.amount), { partnerId: st.partnerId, paymentId: st.paymentId ?? undefined }, `Driver settlement ${st.receiptNo}`);
  const [dp] = await tx.select({ uid: deliveryPartners.userId }).from(deliveryPartners).where(eq(deliveryPartners.id, st.partnerId));
  await notify(dp?.uid, { type: "PAYMENT_VERIFIED", title: "Payment verified", body: `₹${st.amount} received. Receipt ${st.receiptNo}.` }, tx);
  const block = await driverBlock(st.partnerId, tx);
  if (!block.blocked) await notify(dp?.uid, { type: "ACCOUNT_UNLOCKED", title: "Account unlocked", body: "You can accept new orders again." }, tx);
}
