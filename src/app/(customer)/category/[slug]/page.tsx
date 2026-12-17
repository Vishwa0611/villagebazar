import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { categories } from "@/db/schema";
import { ProductList, ShopList } from "@/components/customer/HomeFeed";

export const dynamic = "force-dynamic";

async function load(slug: string) {
  const [c] = await db.select().from(categories).where(eq(categories.slug, slug));
  return c;
}
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const c = await load((await params).slug);
  return c ? { title: c.name, description: `Buy ${c.name} products from local shops near you.` } : {};
}

export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = await load(slug);
  if (!c) notFound();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">{c.icon} {c.name}</h1>
      <h2 className="font-bold">Shops</h2>
      <ShopList category={slug} />
      <h2 className="font-bold">Products</h2>
      <ProductList query={`category=${slug}`} />
    </div>
  );
}
