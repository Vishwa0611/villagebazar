import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getProduct } from "@/lib/catalog";
import { CartControl } from "@/components/customer/cards";
import { TrackView } from "@/components/customer/HomeFeed";
import { DeliveryCheck } from "@/components/customer/DeliveryCheck";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const p = await getProduct((await params).id);
  return p ? { title: `${p.name} ${p.unit}`, description: `Buy ${p.name} (${p.unit}) for ₹${Number(p.price)} from ${p.shopName}. Home delivery available.` } : {};
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const p = await getProduct((await params).id);
  if (!p) notFound();
  const jsonLd = {
    "@context": "https://schema.org", "@type": "Product", name: p.name, description: p.description ?? p.name, image: p.images,
    offers: { "@type": "Offer", priceCurrency: "INR", price: p.price, availability: p.available ? "https://schema.org/InStock" : "https://schema.org/OutOfStock" },
  };
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <TrackView id={p.id} />
      <div className="space-y-2">
        <div className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl border bg-emerald-50 text-9xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.images[0] ? <img src={p.images[0]} alt={p.name} className="h-full w-full object-cover" /> : <span aria-hidden>{p.icon}</span>}
        </div>
        {p.images.length > 1 && <div className="flex gap-2">{p.images.slice(1).map((u) => /* eslint-disable-next-line @next/next/no-img-element */ <img key={u} src={u} alt="" className="h-16 w-16 rounded-lg border object-cover" />)}</div>}
      </div>
      <div className="space-y-3">
        <h1 className="text-2xl font-extrabold">{p.name}</h1>
        <div className="text-slate-600">{p.unit}</div>
        <div className="flex items-baseline gap-3">
          <span className="text-3xl font-extrabold">₹{Number(p.price)}</span>
          {p.discountPct > 0 && <><span className="text-slate-400 line-through">₹{Number(p.mrp)}</span><span className="rounded-md bg-red-600 px-2 py-0.5 text-sm font-bold text-white">{p.discountPct}% OFF</span></>}
        </div>
        <div className={`text-sm font-semibold ${p.available ? (p.stock <= 5 ? "text-amber-600" : "text-emerald-700") : "text-red-600"}`}>{p.available ? (p.stock <= 5 ? `Only ${p.stock} left` : `In stock (${p.stock} available)`) : "Out of stock"}</div>
        <div className="max-w-xs"><CartControl p={p} /></div>
        {p.description && <p className="text-slate-700">{p.description}</p>}
        <div className="rounded-2xl border bg-white p-4">
          <div className="text-xs uppercase text-slate-500">Sold by</div>
          <Link href={`/shops/${p.shopId}`} className="text-lg font-bold text-emerald-700">{p.shopName}</Link>
          <div className="mt-2"><DeliveryCheck shopId={p.shopId} /></div>
        </div>
      </div>
    </div>
  );
}
