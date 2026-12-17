"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/components/providers";
import { api, useApi } from "@/lib/client";
import { Alert, Loading } from "@/components/ui";
import { Grid, ProductCard, Section, ShopCard, type PCard, type SCard } from "@/components/customer/cards";

type Feed = { nearbyShops: SCard[]; featuredShops: SCard[]; popularProducts: PCard[]; offers: PCard[]; recommended: PCard[] };

export function HomeFeed() {
  const { loc, t } = useApp();
  const { data, error, loading } = useApi<Feed>(`home?lat=${loc.lat}&lng=${loc.lng}`);
  const [recent, setRecent] = useState<PCard[]>([]);
  useEffect(() => {
    try {
      const ids: string[] = JSON.parse(localStorage.getItem("vk_recent") ?? "[]");
      if (ids.length) api<{ products: PCard[] }>(`products?ids=${ids.join(",")}`).then((r) => setRecent(ids.map((i) => r.products.find((p) => p.id === i)).filter(Boolean) as PCard[])).catch(() => {});
    } catch { /* ignore */ }
  }, []);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  if (!data) return null;
  return (
    <>
      {data.nearbyShops.length === 0 && <Alert kind="warn">No shops deliver to this location yet. Try picking a different village from the location page.</Alert>}
      {data.offers.length > 0 && <Section title={`🔥 ${t("Special offers")}`}><Grid>{data.offers.map((p) => <ProductCard key={p.id} p={p} />)}</Grid></Section>}
      {data.nearbyShops.length > 0 && <Section title={t("Nearby shops")} href="/shops"><div className="grid gap-3 md:grid-cols-2">{data.nearbyShops.slice(0, 6).map((s) => <ShopCard key={s.id} s={s} />)}</div></Section>}
      {data.featuredShops.length > 0 && <Section title={`⭐ ${t("Featured shops")}`}><div className="grid gap-3 md:grid-cols-2">{data.featuredShops.map((s) => <ShopCard key={s.id} s={s} />)}</div></Section>}
      {data.popularProducts.length > 0 && <Section title={t("Popular products")}><Grid>{data.popularProducts.map((p) => <ProductCard key={p.id} p={p} />)}</Grid></Section>}
      {data.recommended.length > 0 && <Section title={t("Recommended for you")}><Grid>{data.recommended.map((p) => <ProductCard key={p.id} p={p} />)}</Grid></Section>}
      {recent.length > 0 && <Section title={t("Recently viewed")}><Grid>{recent.map((p) => <ProductCard key={p.id} p={p} />)}</Grid></Section>}
    </>
  );
}

/** Product / category / search listing that respects the customer's delivery location. */
export function ProductList({ query }: { query: string }) {
  const { loc } = useApp();
  const { data, error, loading } = useApi<{ products: PCard[] }>(`products?${query}&lat=${loc.lat}&lng=${loc.lng}`);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  if (!data?.products.length) return <Alert kind="info">No products found for your location. Try another village or search again.</Alert>;
  return <Grid>{data.products.map((p) => <ProductCard key={p.id} p={p} />)}</Grid>;
}

export function ShopList({ category, sort, q }: { category?: string; sort?: string; q?: string }) {
  const { loc } = useApp();
  const qs = new URLSearchParams({ lat: String(loc.lat), lng: String(loc.lng) });
  if (category) qs.set("category", category);
  if (sort) qs.set("sort", sort);
  if (q) qs.set("q", q);
  const { data, error, loading } = useApi<{ shops: SCard[] }>(`shops?${qs}`);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  if (!data?.shops.length) return <Alert kind="info">No shops found near you for this filter.</Alert>;
  return <div className="grid gap-3 md:grid-cols-2">{data.shops.map((s) => <ShopCard key={s.id} s={s} />)}</div>;
}

/** Records recently viewed products locally (no tracking server-side). */
export function TrackView({ id }: { id: string }) {
  useEffect(() => {
    try {
      const ids: string[] = JSON.parse(localStorage.getItem("vk_recent") ?? "[]").filter((x: string) => x !== id);
      localStorage.setItem("vk_recent", JSON.stringify([id, ...ids].slice(0, 8)));
    } catch { /* ignore */ }
  }, [id]);
  return null;
}
