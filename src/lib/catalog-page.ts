import { listShops } from "@/lib/catalog";
import { ensureSeeded } from "@/lib/seed";

/** Server-side helper for SEO pages. Returns null for malformed ids / unknown shops. */
export async function getShopPublic(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  await ensureSeeded();
  const [s] = await listShops({ id, limit: 1 });
  return s ?? null;
}
