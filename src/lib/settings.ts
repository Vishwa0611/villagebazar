import { db } from "@/db";
import { settings } from "@/db/schema";
import type { FeeTier } from "@/lib/geo";

/** Admin-configurable platform settings. Nothing financial is hardcoded elsewhere. */
export const DEFAULT_SETTINGS = {
  commission_global_pct: 3, // % of product subtotal
  tax_pct: 0, // % GST on product subtotal (many staples are exempt; admin-configurable)
  delivery_fee_tiers: [
    { upToKm: 1, fee: 20 }, { upToKm: 3, fee: 30 }, { upToKm: 6, fee: 50 }, { upToKm: 10, fee: 80 },
  ] as FeeTier[],
  driver_share_pct: 70, // % of delivery fee earned by the driver; the rest is the platform's delivery commission
  offer_timeout_seconds: 30,
  dispatch_radii_km: [3, 6, 10] as number[],
  driver_dues_limit: 0, // ₹ outstanding allowed before a driver is blocked (0 = any unpaid dues block)
  gateway_fee_pct: 2, // estimated gateway MDR, for net revenue reporting only
  platform_name: "Village Kart",
  support_phone: "1800-000-0000",
};
export type SettingsMap = typeof DEFAULT_SETTINGS;

let cache: { at: number; value: SettingsMap } | null = null;

export async function getSettings(): Promise<SettingsMap> {
  if (cache && Date.now() - cache.at < 5000) return cache.value;
  const rows = await db.select().from(settings);
  const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) merged[r.key] = r.value;
  cache = { at: Date.now(), value: merged as SettingsMap };
  return cache.value;
}

export async function setSetting(key: keyof SettingsMap, value: unknown) {
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
  cache = null;
}
