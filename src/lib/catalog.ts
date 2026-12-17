/** Read-side queries shared by the REST API and the server-rendered (SEO) pages. */
import { and, asc, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { categories, inventory, products, shops } from "@/db/schema";
import { haversineKm, isOpenNow } from "@/lib/geo";

export type Loc = { lat: number; lng: number } | null;
const esc = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);
export const DEFAULT_LOC = { lat: 26.9, lng: 80.95, label: "Rampur (demo area)" };

export async function listCategories(all = false) {
  return db.select().from(categories).where(all ? undefined : eq(categories.active, true)).orderBy(asc(categories.sortOrder), asc(categories.name));
}

export async function listShops(o: { id?: string; loc?: Loc; categorySlug?: string; q?: string; sort?: "distance" | "popularity" | "rating"; limit?: number; featuredOnly?: boolean }) {
  const conds = [eq(shops.status, "APPROVED")];
  if (o.id) conds.push(eq(shops.id, o.id));
  if (o.q) conds.push(ilike(shops.name, `%${esc(o.q)}%`));
  if (o.featuredOnly) conds.push(eq(shops.featured, true));
  if (o.categorySlug) {
    const [c] = await db.select().from(categories).where(eq(categories.slug, o.categorySlug));
    if (!c) return [];
    conds.push(eq(shops.categoryId, c.id));
  }
  const rows = await db.select({ s: shops, catName: categories.name, catIcon: categories.icon, catSlug: categories.slug }).from(shops)
    .leftJoin(categories, eq(categories.id, shops.categoryId)).where(and(...conds)).limit(300);
  const now = new Date();
  let list = rows.map(({ s, catName, catIcon, catSlug }) => {
    const distanceKm = o.loc ? Math.round(haversineKm(o.loc.lat, o.loc.lng, s.lat, s.lng) * 10) / 10 : null;
    return {
      id: s.id, name: s.name, description: s.description, village: s.village, city: s.city, address: s.address, photoUrl: s.photoUrl,
      lat: s.lat, lng: s.lng, rating: s.rating, ratingCount: s.ratingCount, orderCount: s.orderCount, featured: s.featured,
      promoted: !!s.promotedUntil && s.promotedUntil > now, opensAt: s.opensAt, closesAt: s.closesAt, openNow: isOpenNow(s, now),
      deliveryRadiusKm: s.deliveryRadiusKm, minOrderAmount: s.minOrderAmount, distanceKm,
      delivers: distanceKm != null ? distanceKm <= s.deliveryRadiusKm : null,
      category: catName ? { name: catName, icon: catIcon, slug: catSlug } : null,
    };
  });
  if (o.loc) list = list.filter((s) => s.distanceKm! <= Math.max(s.deliveryRadiusKm, 15));
  const sort = o.sort ?? (o.loc ? "distance" : "popularity");
  list.sort((a, b) => {
    if (a.promoted !== b.promoted) return a.promoted ? -1 : 1; // promoted listings first
    if (sort === "distance" && a.distanceKm != null && b.distanceKm != null) return a.distanceKm - b.distanceKm;
    if (sort === "rating") return Number(b.rating) - Number(a.rating);
    return b.orderCount - a.orderCount;
  });
  return list.slice(0, o.limit ?? 50);
}

export async function listProducts(o: {
  q?: string; categorySlug?: string; shopId?: string; ids?: string[]; loc?: Loc; sort?: "popular" | "discount" | "price"; limit?: number; offersOnly?: boolean; includeUnavailable?: boolean;
}) {
  const conds = [eq(products.isDeleted, false), eq(shops.status, "APPROVED")];
  if (!o.includeUnavailable) conds.push(eq(products.isAvailable, true));
  if (o.q) conds.push(ilike(products.name, `%${esc(o.q)}%`));
  if (o.shopId) conds.push(eq(products.shopId, o.shopId));
  if (o.ids?.length) conds.push(inArray(products.id, o.ids));
  if (o.offersOnly) conds.push(sql`${products.mrp} > ${products.price}`);
  if (o.categorySlug) {
    const [c] = await db.select().from(categories).where(eq(categories.slug, o.categorySlug));
    if (!c) return [];
    conds.push(eq(products.categoryId, c.id));
  }
  const order =
    o.sort === "discount" ? [desc(sql`(${products.mrp} - ${products.price})`)]
    : o.sort === "price" ? [asc(products.price)]
    : [desc(products.sponsored), desc(shops.orderCount), asc(products.name)];
  const rows = await db.select({
    p: products, stock: inventory.quantity, icon: categories.icon,
    shop: { id: shops.id, name: shops.name, lat: shops.lat, lng: shops.lng, radius: shops.deliveryRadiusKm, isOpen: shops.isOpen, opensAt: shops.opensAt, closesAt: shops.closesAt },
    img: sql<string | null>`(select url from product_images pi where pi.product_id = ${products.id} order by pi.sort_order limit 1)`,
  }).from(products).innerJoin(shops, eq(shops.id, products.shopId)).leftJoin(inventory, eq(inventory.productId, products.id))
    .leftJoin(categories, eq(categories.id, products.categoryId)).where(and(...conds)).orderBy(...order).limit(300);
  let list = rows.map((r) => {
    const mrp = Number(r.p.mrp), price = Number(r.p.price);
    const dist = o.loc ? haversineKm(o.loc.lat, o.loc.lng, r.shop.lat, r.shop.lng) : null;
    return {
      id: r.p.id, name: r.p.name, description: r.p.description, unit: r.p.unit, price: r.p.price, mrp: r.p.mrp,
      discountPct: mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0, image: r.img, icon: r.icon ?? "🛒",
      stock: r.stock ?? 0, available: r.p.isAvailable && (r.stock ?? 0) > 0, sponsored: r.p.sponsored,
      shopId: r.shop.id, shopName: r.shop.name, shopOpen: isOpenNow(r.shop), distanceKm: dist != null ? Math.round(dist * 10) / 10 : null,
      delivers: dist != null ? dist <= r.shop.radius : null,
    };
  });
  if (o.loc) list = list.filter((p) => p.delivers);
  return list.slice(0, o.limit ?? 60);
}

export async function getProduct(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [p] = await listProducts({ ids: [id], includeUnavailable: true, limit: 1 });
  if (!p) return null;
  const imgs = await db.execute<{ url: string }>(sql`select url from product_images where product_id = ${id} order by sort_order`);
  return { ...p, images: imgs.rows.map((r) => r.url) };
}

export async function homeFeed(loc: Loc) {
  const [cats, nearby, featured, popular, offers] = await Promise.all([
    listCategories(),
    listShops({ loc, limit: 12 }),
    listShops({ loc, featuredOnly: true, limit: 6 }),
    listProducts({ loc, sort: "popular", limit: 12 }),
    listProducts({ loc, sort: "discount", offersOnly: true, limit: 8 }),
  ]);
  const popIds = new Set(popular.map((p) => p.id));
  const recommended = (await listProducts({ loc, sort: "price", limit: 30 })).filter((p) => !popIds.has(p.id)).slice(0, 8);
  return { categories: cats, nearbyShops: nearby, featuredShops: featured, popularProducts: popular, offers, recommended };
}
