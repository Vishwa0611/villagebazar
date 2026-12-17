/** Geo helpers. Uses haversine distance (PostGIS can replace this in large deployments). */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Is the shop open right now (India Standard Time)? */
export function isOpenNow(shop: { isOpen: boolean; opensAt: string; closesAt: string }, now = new Date()): boolean {
  if (!shop.isOpen) return false;
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const [oh, om] = shop.opensAt.split(":").map(Number);
  const [ch, cm] = shop.closesAt.split(":").map(Number);
  const open = oh * 60 + om;
  const close = ch * 60 + cm;
  return close > open ? mins >= open && mins < close : mins >= open || mins < close;
}

export type FeeTier = { upToKm: number; fee: number };
/** Delivery fee from admin-configured distance tiers. Returns null if beyond the last tier. */
export function deliveryFeeFor(distanceKm: number, tiers: FeeTier[]): number | null {
  const sorted = [...tiers].sort((a, b) => a.upToKm - b.upToKm);
  for (const t of sorted) if (distanceKm <= t.upToKm) return t.fee;
  return null;
}
