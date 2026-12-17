"use client";
import { useApp } from "@/components/providers";
import { Card, money } from "@/components/ui";
import type { CartData } from "@/components/customer/types";

export function CartLines({ cart, onChange }: { cart: CartData; onChange: () => void }) {
  const { setQty } = useApp();
  return (
    <div className="space-y-2">
      {cart.items.map((i) => (
        <Card key={i.productId} className="flex items-center gap-3 !p-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {i.image ? <img src={i.image} alt="" className="h-full w-full rounded-xl object-cover" /> : "🛒"}
          </div>
          <div className="min-w-0 flex-1"><div className="truncate font-semibold">{i.name}</div><div className="text-xs text-slate-500">{i.unit} · {money(i.price)}</div>{i.unavailable && <div className="text-xs font-semibold text-red-600">Unavailable</div>}</div>
          <div className="flex items-center rounded-xl border">
            <button aria-label="Decrease" className="min-h-10 px-3 text-lg" onClick={async () => { await setQty(i.productId, i.qty - 1); onChange(); }}>−</button>
            <span className="w-6 text-center font-bold">{i.qty}</span>
            <button aria-label="Increase" disabled={i.qty >= i.stock} className="min-h-10 px-3 text-lg disabled:opacity-30" onClick={async () => { await setQty(i.productId, i.qty + 1); onChange(); }}>+</button>
          </div>
          <div className="w-16 text-right font-bold">{money(Number(i.price) * i.qty)}</div>
        </Card>
      ))}
    </div>
  );
}

export function Totals({ cart, showFeeHint }: { cart: CartData; showFeeHint?: boolean }) {
  const { t } = useApp();
  const a = cart.amounts;
  const row = (l: string, v: string, cls = "") => <div className={`flex justify-between py-0.5 ${cls}`}><span>{l}</span><span>{v}</span></div>;
  return (
    <div className="text-sm">
      {row(t("Subtotal"), money(a.subtotal))}
      {Number(a.discountTotal) > 0 && row(`${t("Discount")} (already applied to prices)`, `− ${money(a.discountTotal)}`, "text-emerald-700")}
      {Number(a.taxAmount) > 0 && row(t("Tax"), money(a.taxAmount))}
      {cart.deliveryFeeKnown ? row(`${t("Delivery fee")}${cart.distanceKm != null ? ` (${cart.distanceKm} km)` : ""}`, money(a.deliveryFee)) : row(t("Delivery fee"), showFeeHint ? "Add address" : "–")}
      <div className="mt-1 flex justify-between border-t pt-2 text-lg font-extrabold"><span>{t("Total")}</span><span>{money(a.total)}</span></div>
      {Number(a.discountTotal) > 0 && <div className="mt-1 text-xs text-emerald-700">You save {money(a.discountTotal)} on MRP</div>}
    </div>
  );
}
