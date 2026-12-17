"use client";
import Link from "next/link";
import { useApi } from "@/lib/client";
import { Alert, Loading, Stat, money } from "@/components/ui";

type S = {
  customers: number; shops: { total: number; active: number; pending: number }; partners: { total: number; online: number; pending: number }; orders: { total: number; completed: number; cancelled: number; active: number };
  platformRevenue: string; pendingDriverSettlements: string; driversWithDues: number; pendingMerchantSettlements: string; paymentFailures: number; openTickets: number; openRefunds: number; paymentMode: string;
};

export default function AdminDashboard() {
  const { data: s, loading, error } = useApi<S>("admin/stats", { interval: 15000 });
  if (loading) return <Loading />;
  if (!s) return <Alert>{error}</Alert>;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">Dashboard</h1>
      {s.paymentMode === "simulator" && <Alert kind="warn"><b>Payment mode: SIMULATOR.</b> No real gateway is connected. Set PAYMENT_MODE=cashfree with sandbox credentials (see README) to use Cashfree.</Alert>}
      {(s.shops.pending > 0 || s.partners.pending > 0 || s.openTickets > 0 || s.openRefunds > 0) && (
        <div className="flex flex-wrap gap-2 text-sm font-semibold">
          {s.shops.pending > 0 && <Link className="rounded-lg bg-amber-100 px-3 py-1.5" href="/admin/shops?status=PENDING">{s.shops.pending} shop(s) awaiting approval →</Link>}
          {s.partners.pending > 0 && <Link className="rounded-lg bg-amber-100 px-3 py-1.5" href="/admin/drivers?status=PENDING">{s.partners.pending} driver(s) awaiting approval →</Link>}
          {s.openTickets > 0 && <Link className="rounded-lg bg-amber-100 px-3 py-1.5" href="/admin/disputes">{s.openTickets} open ticket(s) →</Link>}
          {s.openRefunds > 0 && <Link className="rounded-lg bg-amber-100 px-3 py-1.5" href="/admin/finance">{s.openRefunds} refund(s) to process →</Link>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Registered customers" value={s.customers} /><Stat label="Total shops" value={s.shops.total} sub={`${s.shops.active} active`} /><Stat label="Delivery partners" value={s.partners.total} sub={`${s.partners.online} online`} /><Stat label="Orders in progress" value={s.orders.active} />
        <Stat label="Total orders" value={s.orders.total} /><Stat label="Completed" value={s.orders.completed} tone="good" /><Stat label="Cancelled" value={s.orders.cancelled} /><Stat label="Payment failures" value={s.paymentFailures} tone={s.paymentFailures ? "warn" : undefined} />
        <Stat label="Platform revenue (gross)" value={money(s.platformRevenue)} sub="Commission + delivery share" tone="good" /><Stat label="Pending driver settlements" value={money(s.pendingDriverSettlements)} sub={`${s.driversWithDues} driver(s) owe money`} tone="warn" /><Stat label="Pending merchant settlements" value={money(s.pendingMerchantSettlements)} sub="Online + COD cash" tone="warn" />
      </div>
    </div>
  );
}
