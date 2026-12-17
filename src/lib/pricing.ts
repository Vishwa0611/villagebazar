import { fromPaise, pctOf, toPaise } from "@/lib/money";
import type { SettingsMap } from "@/lib/settings";

export type Commission = { pct: number; source: "PROMO" | "SHOP" | "CATEGORY" | "GLOBAL" };

/** Commission precedence: active promo rate > shop-specific > category > global. Always computed on the backend. */
export function resolveCommission(
  shop: { commissionPct: string | null; promoCommissionPct: string | null; promoCommissionUntil: Date | null },
  categoryPct: string | null | undefined,
  globalPct: number,
  now = new Date(),
): Commission {
  if (shop.promoCommissionPct != null && shop.promoCommissionUntil && shop.promoCommissionUntil > now)
    return { pct: Number(shop.promoCommissionPct), source: "PROMO" };
  if (shop.commissionPct != null) return { pct: Number(shop.commissionPct), source: "SHOP" };
  if (categoryPct != null) return { pct: Number(categoryPct), source: "CATEGORY" };
  return { pct: globalPct, source: "GLOBAL" };
}

export type Line = { price: string; mrp: string; qty: number };

/**
 * Order money breakdown (all integer paise internally).
 *  subtotal  = Σ price×qty              (after product discounts)
 *  tax       = tax% × subtotal
 *  total     = subtotal + tax + delivery
 *  commission= commission% × subtotal   (platform's share of the goods)
 *  merchantNet = subtotal + tax − commission   (what the shopkeeper receives)
 *  driverEarning = driver_share% × deliveryFee ; platformDeliveryShare = rest
 */
export function computeAmounts(lines: Line[], deliveryFee: number, commissionPct: number, s: Pick<SettingsMap, "tax_pct" | "driver_share_pct">) {
  const mrp = lines.reduce((a, l) => a + toPaise(l.mrp) * l.qty, 0);
  const sub = lines.reduce((a, l) => a + toPaise(l.price) * l.qty, 0);
  const tax = pctOf(sub, s.tax_pct);
  const del = toPaise(deliveryFee);
  const commission = pctOf(sub, commissionPct);
  const driver = pctOf(del, s.driver_share_pct);
  return {
    mrpTotal: fromPaise(mrp),
    discountTotal: fromPaise(Math.max(0, mrp - sub)),
    subtotal: fromPaise(sub),
    taxAmount: fromPaise(tax),
    deliveryFee: fromPaise(del),
    total: fromPaise(sub + tax + del),
    commissionAmount: fromPaise(commission),
    merchantNet: fromPaise(sub + tax - commission),
    driverEarning: fromPaise(driver),
    platformDeliveryShare: fromPaise(del - driver),
  };
}
