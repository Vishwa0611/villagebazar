import Link from "next/link";
import { listCategories } from "@/lib/catalog";
import { ensureSeeded } from "@/lib/seed";
import { HomeFeed } from "@/components/customer/HomeFeed";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  await ensureSeeded();
  const cats = await listCategories();
  return (
    <>
      <section className="rounded-3xl bg-gradient-to-br from-emerald-600 to-emerald-800 p-5 text-white md:p-8">
        <h1 className="text-2xl font-extrabold md:text-4xl">Shop from your village stores.<br />Delivered to your door.</h1>
        <p className="mt-2 max-w-xl text-emerald-50">Groceries, vegetables, mobile accessories and more from shops you already trust. Pay by UPI or Cash on Delivery.</p>
        <div className="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
          <span className="rounded-full bg-white/20 px-3 py-1">✓ Local shops</span><span className="rounded-full bg-white/20 px-3 py-1">✓ OTP-safe delivery</span><span className="rounded-full bg-white/20 px-3 py-1">✓ हिंदी / English</span>
        </div>
      </section>
      <section aria-label="Categories" className="mt-5">
        <h2 className="mb-2 text-lg font-bold">Categories</h2>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
          {cats.map((c) => (
            <Link key={c.id} href={`/category/${c.slug}`} className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-2 text-center text-xs font-semibold shadow-sm hover:border-emerald-400">
              <span className="text-3xl" aria-hidden>{c.icon}</span><span className="mt-1 line-clamp-2">{c.name}</span>
            </Link>
          ))}
        </div>
      </section>
      <HomeFeed />
    </>
  );
}
