"use client";
import Link from "next/link";
import { api, useApi } from "@/lib/client";
import { useShop } from "@/components/shop/useShop";
import { Alert, Badge, Btn, Card, Loading, Stat, money } from "@/components/ui";

type Dash = { shop: { name: string; status: string; isOpen: boolean }; stats: { total: number; today: number; pending: number; completed: number; cancelled: number; sales: string; commission: string; net: string }; products: { available: number; all: number }; lowStock: { id: string; name: string; quantity: number }[] };

export default function ShopDashboard() {
  const me = useShop();
  const d = useApi<Dash>(me.data ? "shop/dashboard" : null, { interval: 10000 });
  if (me.loading || d.loading) return <Loading />;
  if (!me.data || !d.data) return me.error && !/register/i.test(me.error) ? <Alert>{me.error}</Alert> : <Loading />;
  const { shop, vendor } = me.data, s = d.data.stats;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-extrabold">{shop.name} <Badge s={shop.status} /></h1>
        <Btn variant={shop.isOpen ? "secondary" : "primary"} onClick={async () => { await api("shop/me", { method: "PATCH", body: { isOpen: !shop.isOpen } }); await me.reload(); }}>{shop.isOpen ? "🟢 Open – tap to close shop" : "🔴 Closed – tap to open shop"}</Btn>
      </div>
      {shop.status === "PENDING" && <Alert kind="warn">Your shop is waiting for admin approval. You can add products meanwhile; customers will see your shop after approval.</Alert>}
      {shop.status === "REJECTED" && <Alert>Shop rejected: {shop.rejectReason}. Contact support.</Alert>}
      {shop.status === "SUSPENDED" && <Alert>Your shop is suspended: {shop.rejectReason}</Alert>}
      {vendor.status !== "ACTIVE" && <Alert kind="info">Online payments: <b>{vendor.status.replace(/_/g, " ")}</b>. Until your payment account is ACTIVE, customers can only order with Cash on Delivery. <Link className="font-semibold underline" href="/shop/profile">Set up payments →</Link></Alert>}
      {s.pending > 0 && <Link href="/shop/orders"><Alert kind="success">🔔 You have {s.pending} order(s) in progress. Tap to manage.</Alert></Link>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Today's orders" value={s.today} /><Stat label="Pending / active" value={s.pending} tone={s.pending ? "warn" : undefined} /><Stat label="Completed" value={s.completed} /><Stat label="Total orders" value={s.total} sub={`${s.cancelled} cancelled`} />
        <Stat label="Total sales" value={money(s.sales)} /><Stat label="Platform commission" value={money(s.commission)} /><Stat label="Your net earnings" value={money(s.net)} tone="good" /><Stat label="Products available" value={`${d.data.products.available}/${d.data.products.all}`} />
      </div>
      <Card>
        <h2 className="mb-2 font-bold">⚠️ Low stock</h2>
        {d.data.lowStock.length === 0 ? <div className="text-sm text-slate-500">All products are well stocked.</div> : d.data.lowStock.map((p) => <div key={p.id} className="flex justify-between border-b py-1 text-sm last:border-0"><span>{p.name}</span><b className={p.quantity === 0 ? "text-red-600" : "text-amber-600"}>{p.quantity} left</b></div>)}
        <Link href="/shop/products" className="mt-2 inline-block text-sm font-semibold text-emerald-700">Update stock →</Link>
      </Card>
    </div>
  );
}
