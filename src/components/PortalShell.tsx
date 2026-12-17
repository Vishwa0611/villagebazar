"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { api, useApi } from "@/lib/client";
import { useApp, useRequireRole, type User } from "@/components/providers";
import { Btn, Loading, fmtDate } from "@/components/ui";

export function NotifBell() {
  const { data, reload } = useApi<{ notifications: { id: string; title: string; body: string; createdAt: string; readAt: string | null }[]; unread: number }>("notifications", { interval: 10000 });
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button aria-label="Notifications" className="relative rounded-lg px-2 py-1 text-xl" onClick={async () => { setOpen(!open); if (!open && data?.unread) { await api("notifications/read", { method: "POST", body: {} }); setTimeout(reload, 1500); } }}>
        🔔{!!data?.unread && <span className="absolute -right-1 -top-1 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{data.unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-50 max-h-96 w-80 max-w-[90vw] overflow-auto rounded-2xl border bg-white p-2 shadow-xl">
          {!data?.notifications.length && <div className="p-3 text-sm text-slate-500">No notifications</div>}
          {data?.notifications.slice(0, 15).map((n) => <div key={n.id} className={`rounded-lg p-2 text-sm ${n.readAt ? "" : "bg-emerald-50"}`}><b>{n.title}</b><div>{n.body}</div><div className="text-xs text-slate-400">{fmtDate(n.createdAt)}</div></div>)}
        </div>
      )}
    </div>
  );
}

export function PortalShell({ title, roles, as, nav, children, bottomNav = true }: {
  title: string; roles: User["role"][]; as: "shop" | "driver" | "admin"; nav: [string, string, string][]; children: ReactNode; bottomNav?: boolean;
}) {
  const { user, denied, loading } = useRequireRole(roles, as);
  const { logout, lang, setLang } = useApp();
  const path = usePathname();
  if (denied) return (
    <div className="mx-auto mt-20 max-w-md rounded-2xl border bg-white p-6 text-center">
      <div className="text-4xl">🚫</div><p className="my-3">This mobile number is signed in to a different account type. Each number can use one account type only. To open the {title}, log out and sign in with another number.</p>
      <Btn onClick={logout}>Logout</Btn>
    </div>
  );
  if (loading || !user) return <Loading />;
  const isActive = (href: string) => (href === nav[0][0] ? path === href : path.startsWith(href));
  return (
    <div className="min-h-screen pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-3 py-2">
          <Link href={nav[0][0]} className="text-lg font-extrabold">🛒 {title}</Link>
          <nav className="ml-4 hidden gap-1 md:flex">{nav.map(([href, , label]) => <Link key={href} href={href} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${isActive(href) ? "bg-emerald-600" : "hover:bg-slate-700"}`}>{label}</Link>)}</nav>
          <div className="ml-auto flex items-center gap-2 text-sm">
            {as !== "admin" && <NotifBell />}
            <button onClick={() => setLang(lang === "en" ? "hi" : "en")} className="rounded border border-slate-500 px-2 py-0.5">{lang === "en" ? "हिं" : "EN"}</button>
            <Link href="/" className="hidden underline sm:inline">Customer site</Link>
            <button onClick={logout} className="rounded bg-slate-700 px-2 py-1">Logout</button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-3 py-4">{children}</main>
      {bottomNav && (
        <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-white md:hidden" aria-label="Portal">
          {nav.map(([href, icon, label]) => <Link key={href} href={href} className={`flex flex-1 flex-col items-center py-2 text-[11px] font-semibold ${isActive(href) ? "text-emerald-700" : "text-slate-600"}`}><span className="text-xl" aria-hidden>{icon}</span>{label}</Link>)}
        </nav>
      )}
    </div>
  );
}
