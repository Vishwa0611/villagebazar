/**
 * Marketplace vendor (shopkeeper) onboarding with the payment provider.
 * Online split payments are only possible for vendors in status ACTIVE.
 * With PAYMENT_MODE=cashfree the status comes from Cashfree; in simulator mode an admin walks the same state machine.
 */
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { shopPaymentAccounts, shops, vendors, type VendorStatus } from "@/db/schema";
import { decryptField } from "@/lib/auth";
import { ApiError } from "@/lib/router";
import { cashfreeConfigured, cfCreateVendor, cfGetVendor, mapVendorStatus, onlinePaymentsAvailable } from "@/lib/payments/cashfree";
import { audit, notify } from "@/lib/notify";
import { shopOwnerUserId } from "@/lib/finance";

export function requirementsFor(a: typeof shopPaymentAccounts.$inferSelect | null | undefined): string[] {
  if (!a) return ["Submit your bank account and UPI details"];
  const r: string[] = [];
  if (!a.bankVerified) r.push("Bank account verification (penny-drop / name match)");
  if (a.upiId && !a.upiVerified) r.push("UPI ID & beneficiary-name verification");
  if (a.kycStatus !== "VERIFIED") r.push("KYC: PAN card and address proof of the owner/business");
  return r;
}

export async function submitOnboarding(shopId: string) {
  if (!onlinePaymentsAvailable()) throw new ApiError(503, "Configure a payment provider before enabling online payments.");
  const [shop] = await db.select().from(shops).where(eq(shops.id, shopId));
  const [acc] = await db.select().from(shopPaymentAccounts).where(eq(shopPaymentAccounts.shopId, shopId));
  if (!shop || !acc) throw new ApiError(400, "Payment details missing");
  const providerVendorId = `shop_${shopId.replace(/-/g, "").slice(0, 24)}`;
  let status: VendorStatus = "VERIFICATION_PENDING";
  let provider = "SIMULATOR";
  let rejection: string | null = null;
  if (cashfreeConfigured()) {
    provider = "CASHFREE";
    try {
      const res = await cfCreateVendor({
        vendorId: providerVendorId, name: acc.legalName, email: acc.email || `${acc.mobile}@noemail.invalid`, phone: acc.mobile,
        bank: { account_number: decryptField(acc.bankAccountEnc), account_holder: acc.accountHolder, ifsc: acc.ifsc },
        upi: acc.upiId ? { vpa: acc.upiId, account_holder: acc.accountHolder } : undefined, pan: acc.pan,
      });
      status = mapVendorStatus(res.status);
      rejection = status === "REJECTED" ? res.remarks ?? "Rejected by payment provider" : null;
    } catch (e) {
      throw new ApiError(502, `Payment provider onboarding failed: ${(e as Error).message}`);
    }
  }
  const requirements = requirementsFor(acc);
  await db.insert(vendors).values({ shopId, provider, providerVendorId, status, requirements, rejectionReason: rejection, lastSyncedAt: new Date() })
    .onConflictDoUpdate({ target: vendors.shopId, set: { status, requirements, rejectionReason: rejection, provider, lastSyncedAt: new Date() } });
  return status;
}

export async function syncVendor(shopId: string) {
  const [v] = await db.select().from(vendors).where(eq(vendors.shopId, shopId));
  if (!v || v.provider !== "CASHFREE" || !cashfreeConfigured()) return v;
  const res = await cfGetVendor(v.providerVendorId);
  const status = mapVendorStatus(res.status);
  const [u] = await db.update(vendors).set({
    status, lastSyncedAt: new Date(), rejectionReason: status === "REJECTED" ? res.remarks ?? null : null, activatedAt: status === "ACTIVE" ? new Date() : v.activatedAt,
  }).where(eq(vendors.id, v.id)).returning();
  return u;
}

export type VendorAction = "VERIFY_BANK" | "VERIFY_UPI" | "VERIFY_KYC" | "ACTIVATE" | "REJECT" | "SUSPEND";

/** Simulator-only admin workflow that mirrors the provider's verification stages. */
export async function adminVendorAction(shopId: string, action: VendorAction, reason: string | undefined, admin: { id: string; role: string }) {
  if (!onlinePaymentsAvailable()) throw new ApiError(403, "Payment-provider simulation is disabled in production.");
  if (cashfreeConfigured()) throw new ApiError(400, "Vendor status is controlled by the payment provider. Use Sync instead.");
  const [v] = await db.select().from(vendors).where(eq(vendors.shopId, shopId));
  const [acc] = await db.select().from(shopPaymentAccounts).where(eq(shopPaymentAccounts.shopId, shopId));
  if (!v || !acc) throw new ApiError(400, "Shopkeeper has not submitted payment details");
  let status = v.status;
  if (action === "VERIFY_BANK") await db.update(shopPaymentAccounts).set({ bankVerified: true, beneficiaryName: acc.accountHolder }).where(eq(shopPaymentAccounts.id, acc.id));
  if (action === "VERIFY_UPI") await db.update(shopPaymentAccounts).set({ upiVerified: true }).where(eq(shopPaymentAccounts.id, acc.id));
  if (action === "VERIFY_KYC") await db.update(shopPaymentAccounts).set({ kycStatus: "VERIFIED" }).where(eq(shopPaymentAccounts.id, acc.id));
  const [fresh] = await db.select().from(shopPaymentAccounts).where(eq(shopPaymentAccounts.id, acc.id));
  if (["VERIFY_BANK", "VERIFY_UPI", "VERIFY_KYC"].includes(action)) {
    const bankOk = fresh.bankVerified && (!fresh.upiId || fresh.upiVerified);
    status = bankOk && fresh.kycStatus === "VERIFIED" ? "VERIFIED" : bankOk ? "KYC_PENDING" : "VERIFICATION_PENDING";
  }
  if (action === "ACTIVATE") {
    if (v.status !== "VERIFIED" && v.status !== "SUSPENDED") throw new ApiError(400, "Vendor must be VERIFIED before activation");
    status = "ACTIVE";
  }
  if (action === "REJECT") status = "REJECTED";
  if (action === "SUSPEND") status = "SUSPENDED";
  await db.update(vendors).set({
    status, requirements: requirementsFor(fresh), rejectionReason: action === "REJECT" ? reason ?? "Rejected" : null,
    activatedAt: status === "ACTIVE" ? new Date() : v.activatedAt, lastSyncedAt: new Date(),
  }).where(eq(vendors.id, v.id));
  await audit(admin, `VENDOR_${action}`, "shop", shopId, { status, reason });
  await notify(await shopOwnerUserId(db, shopId), { type: "VENDOR_STATUS", title: "Payment account update", body: `Your payment account status is now ${status.replace("_", " ")}.` });
  return status;
}
