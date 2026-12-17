"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { useApp } from "@/components/providers";

export function Header() {
  const { t, lang, setLang, user, loc, cartCount } = useApp();
  const router = useRouter();
  const [q, setQ] = useState("");
  const home = user?.role === "SHOPKEEPER" ? "/shop" : user?.role === "DELIVERY_PARTNER" ? "/driver" : user?.role === "ADMIN" || user?.role === "SUPER_ADMIN" ? "/admin" : null;
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-3 py-2">
        <Link href="/" className="flex items-center gap-1 text-xl font-extrabold text-emerald-700"><span aria-hidden>🛒</span> Village Kart</Link>
        <Link href="/location" className="ml-1 flex min-w-0 flex-1 items-center gap-1 rounded-xl bg-slate-100 px-3 py-2 text-sm sm:flex-none" aria-label="Change delivery location">
          <span aria-hidden>📍</span><span className="truncate"><span className="text-slate-500">{t("Delivery to")}: </span><b>{loc.label}</b></span>
        </Link>
        <form className="hidden flex-1 md:block" onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`); }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search products or shops")} aria-label="Search" className="w-full rounded-xl border border-slate-300 px-4 py-2.5 outline-none focus:border-emerald-600" />
        </form>
        <button onClick={() => setLang(lang === "en" ? "hi" : "en")} className="rounded-lg border border-slate-300 px-2 py-1 text-sm font-semibold" aria-label="Change language">{lang === "en" ? "हिं" : "EN"}</button>
        <nav className="hidden items-center gap-4 text-sm font-semibold md:flex">
          <Link href="/shops">{t("Shops")}</Link>
          <Link href="/cart" className="relative">{t("Cart")}{cartCount > 0 && <span className="ml-1 rounded-full bg-emerald-600 px-1.5 text-xs text-white">{cartCount}</span>}</Link>
          <Link href="/orders">{t("Orders")}</Link>
          {home && <Link href={home} className="rounded-lg bg-slate-900 px-2 py-1 text-white">Portal</Link>}
          <Link href={user ? "/profile" : "/login"}>{user ? t("Account") : t("Login")}</Link>
        </nav>
      </div>
      <form className="px-3 pb-2 md:hidden" onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search products or shops")} aria-label="Search" className="w-full rounded-xl border border-slate-300 px-4 py-2.5 outline-none focus:border-emerald-600" />
      </form>
    </header>
  );
}

export function BottomNav() {
  const { t, cartCount, user } = useApp();
  const path = usePathname();
  const items = [["/", "🏠", "Home"], ["/shops", "🏪", "Shops"], ["/cart", "🛒", "Cart"], ["/orders", "📦", "Orders"], [user ? "/profile" : "/login", "👤", user ? "Account" : "Login"]];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white md:hidden" aria-label="Main">
      {items.map(([href, icon, label]) => (
        <Link key={href} href={href} className={`relative flex flex-1 flex-col items-center py-2 text-xs font-semibold ${path === href ? "text-emerald-700" : "text-slate-600"}`}>
          <span className="text-xl" aria-hidden>{icon}</span>{t(label)}
          {label === "Cart" && cartCount > 0 && <span className="absolute right-1/4 top-1 rounded-full bg-emerald-600 px-1.5 text-[10px] text-white">{cartCount}</span>}
        </Link>
      ))}
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="mt-10 border-t border-slate-200 bg-white px-4 py-8 pb-24 text-sm text-slate-600 md:pb-8">
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-4">
        <div><div className="font-bold text-emerald-700">Village Kart</div><div>Shop local. Delivered home.</div></div>
        <div className="flex flex-wrap gap-4">
          <Link href="/about">About us</Link><Link href="/contact">Contact us</Link><Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms &amp; conditions</Link>
          <Link href="/register">Create account</Link><Link href="/register?type=shop">Sell on Village Kart</Link><Link href="/register?type=driver">Deliver with us</Link>
        </div>
      </div>
    </footer>
  );
}
