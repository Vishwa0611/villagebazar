"use client";
import Link from "next/link";
import { useApi } from "@/lib/client";
import { useApp } from "@/components/providers";
import { Badge, Btn, Card, Empty, Loading, fmtDate, money } from "@/components/ui";

export default function OrdersPage() {
  const { user, authLoading, t } = useApp();
  const { data, loading } = useApi<{ orders: { id: string; orderNo: string; status: string; paymentMethod: string; paymentStatus: string; total: string; createdAt: string; shopName: string }[] }>(user ? "orders" : null, { interval: 10000 });
  if (authLoading || loading) return <Loading />;
  if (!user) return <Empty icon="🔒"><Link href="/login?next=/orders"><Btn>{t("Login")}</Btn></Link></Empty>;
  if (!data?.orders.length) return <Empty icon="📦">No orders yet.<div><Link href="/"><Btn className="mt-3">Start shopping</Btn></Link></div></Empty>;
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="text-2xl font-extrabold">{t("Order history")}</h1>
      {data.orders.map((o) => (
        <Link key={o.id} href={`/orders/${o.id}`}>
          <Card className="mb-3 hover:border-emerald-400">
            <div className="flex items-start justify-between"><div><div className="font-bold">{o.shopName}</div><div className="text-xs text-slate-500">#{o.orderNo} · {fmtDate(o.createdAt)}</div></div><Badge s={o.status} /></div>
            <div className="mt-2 flex items-center justify-between text-sm"><span>{o.paymentMethod === "COD" ? "Cash on Delivery" : "Online"} · <Badge s={o.paymentStatus} /></span><b>{money(o.total)}</b></div>
          </Card>
        </Link>
      ))}
    </div>
  );
}
