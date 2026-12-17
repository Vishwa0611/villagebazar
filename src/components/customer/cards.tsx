"use client";
import Link from "next/link";
import { useApp } from "@/components/providers";
import { Btn, money } from "@/components/ui";

export type PCard = {
  id: string; name: string; unit: string; price: string; mrp: string; discountPct: number; image: string | null; icon: string; stock: number; available: boolean;
  shopId: string; shopName: string; shopOpen: boolean; distanceKm: number | null; sponsored?: boolean;
};
export type SCard = {
  id: string; name: string; village: string | null; city: string | null; photoUrl: string | null; rating: string; ratingCount: number; openNow: boolean; opensAt: string; closesAt: string;
  distanceKm: number | null; delivers: boolean | null; deliveryRadiusKm: number; category: { name: string; icon: string } | null; promoted?: boolean; featured?: boolean;
};

export function CartControl({ p }: { p: Pick<PCard, "id" | "available" | "stock"> }) {
  const { cart, addToCart, setQty, t } = useApp();
  const q = cart[p.id] ?? 0;
  if (!p.available) return <span className="text-sm font-semibold text-red-600">{t("Out of stock")}</span>;
  if (!q) return <Btn size="sm" variant="secondary" onClick={() => addToCart(p.id)} className="w-full">{t("Add")}</Btn>;
  return (
    <div className="flex w-full items-center justify-between rounded-xl bg-emerald-600 text-white">
      <button aria-label="Decrease" className="min-h-9 px-4 text-xl" onClick={() => setQty(p.id, q - 1)}>−</button>
      <span className="font-bold">{q}</span>
      <button aria-label="Increase" disabled={q >= p.stock} className="min-h-9 px-4 text-xl disabled:opacity-40" onClick={() => setQty(p.id, q + 1)}>+</button>
    </div>
  );
}

export function ProductCard({ p }: { p: PCard }) {
  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm">
      <Link href={`/products/${p.id}`} className="relative block">
        <div className="flex aspect-square items-center justify-center overflow-hidden rounded-xl bg-emerald-50 text-5xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.image ? <img src={p.image} alt={p.name} loading="lazy" className="h-full w-full object-cover" /> : <span aria-hidden>{p.icon}</span>}
        </div>
        {p.discountPct > 0 && <span className="absolute left-1 top-1 rounded-md bg-red-600 px-1.5 py-0.5 text-xs font-bold text-white">{p.discountPct}% OFF</span>}
        {p.sponsored && <span className="absolute right-1 top-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Ad</span>}
      </Link>
      <Link href={`/products/${p.id}`} className="mt-2 line-clamp-2 min-h-10 text-sm font-semibold leading-tight">{p.name}</Link>
      <div className="text-xs text-slate-500">{p.unit} · {p.shopName}</div>
      <div className="my-1.5 flex items-baseline gap-2"><span className="text-lg font-bold">{money(p.price)}</span>{p.discountPct > 0 && <span className="text-xs text-slate-400 line-through">{money(p.mrp)}</span>}</div>
      <div className="mt-auto"><CartControl p={p} /></div>
    </div>
  );
}

export function ShopCard({ s }: { s: SCard }) {
  const { t } = useApp();
  return (
    <Link href={`/shops/${s.id}`} className="flex gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm hover:border-emerald-400">
      <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-emerald-50 text-4xl">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {s.photoUrl ? <img src={s.photoUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : <span aria-hidden>{s.category?.icon ?? "🏪"}</span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2"><div className="truncate font-bold">{s.name}</div>{s.promoted && <span className="rounded bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">Promoted</span>}</div>
        <div className="truncate text-sm text-slate-500">{s.category?.name} · {s.village ?? s.city}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-amber-600">★ {Number(s.rating) > 0 ? Number(s.rating).toFixed(1) : "New"}{s.ratingCount > 0 && ` (${s.ratingCount})`}</span>
          {s.distanceKm != null && <span>{s.distanceKm} km {t("Away")}</span>}
          <span className={s.openNow ? "font-semibold text-emerald-700" : "font-semibold text-red-600"}>{s.openNow ? t("Open") : t("Closed")} · {s.opensAt}–{s.closesAt}</span>
        </div>
        {s.delivers != null && <div className={`mt-1 text-xs font-semibold ${s.delivers ? "text-emerald-700" : "text-red-600"}`}>{s.delivers ? `✓ ${t("Delivers to you")}` : `✗ ${t("Too far")} (max ${s.deliveryRadiusKm} km)`}</div>}
      </div>
    </Link>
  );
}

export const Grid = ({ children }: { children: React.ReactNode }) => <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">{children}</div>;
export const Section = ({ title, href, children }: { title: string; href?: string; children: React.ReactNode }) => (
  <section className="mt-6">
    <div className="mb-2 flex items-center justify-between"><h2 className="text-lg font-bold">{title}</h2>{href && <Link href={href} className="text-sm font-semibold text-emerald-700">See all →</Link>}</div>
    {children}
  </section>
);
