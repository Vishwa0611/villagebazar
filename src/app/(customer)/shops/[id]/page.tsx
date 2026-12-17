import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getShopPublic } from "@/lib/catalog-page";
import { listProducts } from "@/lib/catalog";
import { Grid, ProductCard } from "@/components/customer/cards";
import { DeliveryCheck } from "@/components/customer/DeliveryCheck";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const s = await getShopPublic((await params).id);
  return s ? { title: s.name, description: `Order from ${s.name} in ${s.village ?? s.city ?? "your area"} with home delivery.` } : {};
}

export default async function ShopPage({ params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  const s = await getShopPublic(id);
  if (!s) notFound();
  const products = await listProducts({ shopId: s.id, includeUnavailable: true, limit: 200 });
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border bg-white p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-emerald-50 text-4xl">{s.category?.icon ?? "🏪"}</div>
          <div>
            <h1 className="text-2xl font-extrabold">{s.name}</h1>
            <div className="text-sm text-slate-600">{s.category?.name} · {s.address}</div>
            <div className="text-sm"><b className="text-amber-600">★ {Number(s.rating) > 0 ? Number(s.rating).toFixed(1) : "New"}</b> ({s.ratingCount} reviews) · Hours {s.opensAt}–{s.closesAt} · Min order ₹{Number(s.minOrderAmount)} · Delivers within {s.deliveryRadiusKm} km</div>
          </div>
        </div>
        {s.description && <p className="mt-2 text-sm text-slate-600">{s.description}</p>}
        <div className="mt-3"><DeliveryCheck shopId={s.id} /></div>
      </div>
      <h2 className="text-lg font-bold">Products ({products.length})</h2>
      <Grid>{products.map((p) => <ProductCard key={p.id} p={p} />)}</Grid>
    </div>
  );
}
