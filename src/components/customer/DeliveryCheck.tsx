"use client";
import { useApi } from "@/lib/client";
import { useApp } from "@/components/providers";

/** Shows whether a shop delivers to the customer's chosen location. */
export function DeliveryCheck({ shopId }: { shopId: string }) {
  const { loc } = useApp();
  const { data } = useApi<{ shop: { distanceKm: number | null; delivers: boolean | null; deliveryRadiusKm: number; openNow: boolean } }>(`shops/${shopId}?lat=${loc.lat}&lng=${loc.lng}`);
  if (!data) return null;
  const s = data.shop;
  return (
    <div className="flex flex-wrap gap-2 text-sm font-semibold">
      <span className={`rounded-full px-3 py-1 ${s.openNow ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>{s.openNow ? "Open now" : "Closed now"}</span>
      <span className={`rounded-full px-3 py-1 ${s.delivers ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
        {s.delivers ? `Delivers to ${loc.label} (${s.distanceKm} km)` : `Does not deliver to ${loc.label} (${s.distanceKm} km, max ${s.deliveryRadiusKm} km)`}
      </span>
    </div>
  );
}
