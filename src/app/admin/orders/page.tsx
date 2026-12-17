"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Card, Input, Loading, Table, fmtDate, money } from "@/components/ui";

type O = { id: string; orderNo: string; status: string; paymentMethod: string; paymentStatus: string; total: string; commission: string; createdAt: string; shopName: string; customer: string | null; phone: string; driverAssigned: boolean };
type Detail = {
  order: { orderNo: string; status: string; subtotal: string; taxAmount: string; deliveryFee: string; total: string; commissionPct: string; commissionSource: string; commissionAmount: string; merchantNet: string; driverEarning: string; platformDeliveryShare: string; cancelReason: string | null };
  items: { id: string; name: string; quantity: number; lineTotal: string }[]; history: { id: string; status: string; actorRole: string | null; note: string | null; createdAt: string }[];
  payment: { status: string; provider: string; gatewayOrderId: string; failureReason: string | null } | null; driver: { name: string; phone: string | null } | null;
};

export default function AdminOrders() {
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const { data, loading, reload } = useApi<{ orders: O[] }>(`admin/orders?${status ? `status=${status}&` : ""}${q ? `q=${encodeURIComponent(q)}` : ""}`, { interval: 15000 });
  const [open, setOpen] = useState<string | null>(null);
  const det = useApi<Detail>(open ? `admin/orders/${open}` : null);
  const [err, setErr] = useState("");
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">Orders</h1>
      <div className="flex flex-wrap items-center gap-2">
        {["", "PENDING_PAYMENT", "NEW", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP", "DELIVERED", "CANCELLED"].map((s) => <button key={s} onClick={() => setStatus(s)} className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${status === s ? "bg-slate-900 text-white" : "bg-slate-200"}`}>{s ? s.replace(/_/g, " ") : "All"}</button>)}
        <Input className="!w-48" placeholder="Order no…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {err && <Alert>{err}</Alert>}
      {loading ? <Loading /> : <Table head={["Order", "Date", "Shop", "Customer", "Payment", "Total", "Status", ""]}>
        {data?.orders.map((o) => <tr key={o.id}><td className="font-semibold">#{o.orderNo}</td><td>{fmtDate(o.createdAt)}</td><td>{o.shopName}</td><td>{o.customer}<div className="text-xs text-slate-500">{o.phone}</div></td><td>{o.paymentMethod} <Badge s={o.paymentStatus} /></td><td>{money(o.total)}</td><td><Badge s={o.status} /></td><td><Btn size="sm" variant="secondary" onClick={() => setOpen(open === o.id ? null : o.id)}>View</Btn></td></tr>)}
      </Table>}
      {open && det.data && (
        <Card className="space-y-3 border-emerald-400">
          <div className="flex items-center justify-between"><h2 className="font-bold">Order #{det.data.order.orderNo} <Badge s={det.data.order.status} /></h2>
            {["PENDING_PAYMENT", "NEW", "ACCEPTED", "PREPARING", "READY_FOR_PICKUP"].includes(det.data.order.status) && <Btn size="sm" variant="danger" onClick={async () => { const reason = prompt("Reason for cancelling (paid online orders are queued for refund)?"); if (!reason) return; try { await api(`admin/orders/${open}/cancel`, { body: { reason } }); await det.reload(); await reload(); } catch (e) { setErr((e as Error).message); } }}>Cancel order</Btn>}</div>
          <div className="grid gap-2 text-sm md:grid-cols-2">
            <div>{det.data.items.map((i) => <div key={i.id} className="flex justify-between"><span>{i.quantity} × {i.name}</span><span>{money(i.lineTotal)}</span></div>)}
              <div className="mt-1 border-t pt-1">Subtotal {money(det.data.order.subtotal)} + tax {money(det.data.order.taxAmount)} + delivery {money(det.data.order.deliveryFee)} = <b>{money(det.data.order.total)}</b></div></div>
            <div className="rounded-xl bg-slate-50 p-2">Commission {det.data.order.commissionPct}% ({det.data.order.commissionSource}) = <b>{money(det.data.order.commissionAmount)}</b><br />Shop receives <b>{money(det.data.order.merchantNet)}</b><br />Driver earns {money(det.data.order.driverEarning)} · Platform delivery share {money(det.data.order.platformDeliveryShare)}<br />
              Payment: {det.data.payment ? `${det.data.payment.provider} ${det.data.payment.status} (${det.data.payment.gatewayOrderId})${det.data.payment.failureReason ? ` – ${det.data.payment.failureReason}` : ""}` : "COD / none"}<br />Driver: {det.data.driver ? `${det.data.driver.name} ${det.data.driver.phone ?? ""}` : "not assigned"}</div>
          </div>
          <ol className="space-y-1 text-sm">{det.data.history.map((h) => <li key={h.id}><b>{h.status.replace(/_/g, " ")}</b> · {fmtDate(h.createdAt)} · {h.actorRole}{h.note && ` – ${h.note}`}</li>)}</ol>
        </Card>
      )}
    </div>
  );
}
