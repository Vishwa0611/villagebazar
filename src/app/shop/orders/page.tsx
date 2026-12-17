"use client";
import { useEffect, useRef, useState } from "react";
import { api, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Card, Empty, Loading, fmtDate, money } from "@/components/ui";

type O = { id: string; orderNo: string; status: string; createdAt: string; customerName: string; area: string; instructions: string | null; paymentMethod: string; paymentStatus: string; subtotal: string; total: string; commissionAmount: string; merchantNet: string; driverAssigned: boolean; cancelReason: string | null; items: { name: string; unit: string; quantity: number }[] };

function beep() {
  try {
    const ac = new AudioContext(), o = ac.createOscillator(), g = ac.createGain();
    o.connect(g); g.connect(ac.destination); o.frequency.value = 880; g.gain.value = 0.1; o.start(); o.stop(ac.currentTime + 0.4);
  } catch { /* audio not allowed */ }
}

export default function ShopOrders() {
  const [view, setView] = useState<"active" | "history">("active");
  const { data, loading, error, reload } = useApi<{ orders: O[] }>(`shop/orders?view=${view}`, { interval: 6000 });
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const seen = useRef<number | null>(null);
  const newCount = data?.orders.filter((o) => o.status === "NEW").length ?? 0;
  useEffect(() => { if (view === "active" && data) { if (seen.current != null && newCount > seen.current) beep(); seen.current = newCount; } }, [newCount, data, view]);

  async function act(id: string, fn: () => Promise<unknown>) { setBusy(id); setErr(""); try { await fn(); await reload(); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); } }
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-2xl font-extrabold">Orders</h1>
        <div className="flex gap-1">{(["active", "history"] as const).map((v) => <button key={v} onClick={() => setView(v)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${view === v ? "bg-slate-900 text-white" : "bg-slate-200"}`}>{v === "active" ? "Active" : "History"}</button>)}</div></div>
      {err && <Alert>{err}</Alert>}{error && <Alert>{error}</Alert>}
      {loading && <Loading />}
      {data && !data.orders.length && <Empty icon="📦">{view === "active" ? "No active orders. New orders appear here automatically with a sound." : "No completed orders yet."}</Empty>}
      <div className="grid gap-3 md:grid-cols-2">
        {data?.orders.map((o) => (
          <Card key={o.id} className={o.status === "NEW" ? "border-2 border-sky-400" : ""}>
            <div className="flex items-start justify-between"><div><div className="font-bold">#{o.orderNo}</div><div className="text-xs text-slate-500">{fmtDate(o.createdAt)} · {o.customerName}{o.area && ` · ${o.area}`}</div></div><Badge s={o.status} /></div>
            <ul className="my-2 space-y-0.5 text-sm">{o.items.map((i, k) => <li key={k}>{i.quantity} × {i.name} <span className="text-slate-500">({i.unit})</span></li>)}</ul>
            {o.instructions && <div className="mb-2 rounded-lg bg-amber-50 p-2 text-sm">📝 {o.instructions}</div>}
            <div className="flex flex-wrap items-center gap-2 text-sm"><Badge s={o.paymentMethod === "COD" ? "COD" : "ONLINE"} /><Badge s={o.paymentStatus} /><span className="ml-auto font-bold">{money(o.total)}</span></div>
            <div className="mt-1 text-xs text-slate-500">You receive {money(o.merchantNet)} (commission {money(o.commissionAmount)})</div>
            {o.cancelReason && <div className="mt-1 text-xs text-red-600">{o.cancelReason}</div>}
            {view === "active" && (
              <div className="mt-3 flex flex-wrap gap-2">
                {o.status === "NEW" && <><Btn loading={busy === o.id} onClick={() => act(o.id, () => api(`shop/orders/${o.id}/action`, { body: { action: "ACCEPT" } }))}>✓ Accept</Btn>
                  <Btn variant="danger" onClick={() => { const reason = prompt("Reason for rejecting this order?"); if (reason && reason.length >= 3) void act(o.id, () => api(`shop/orders/${o.id}/reject`, { body: { reason } })); }}>✗ Reject</Btn></>}
                {o.status === "ACCEPTED" && <><Btn loading={busy === o.id} onClick={() => act(o.id, () => api(`shop/orders/${o.id}/action`, { body: { action: "PREPARING" } }))}>Start preparing</Btn><Btn variant="secondary" onClick={() => act(o.id, () => api(`shop/orders/${o.id}/action`, { body: { action: "READY" } }))}>Ready</Btn></>}
                {o.status === "PREPARING" && <Btn loading={busy === o.id} onClick={() => act(o.id, () => api(`shop/orders/${o.id}/action`, { body: { action: "READY" } }))}>Ready for pickup</Btn>}
                {["ACCEPTED", "PREPARING", "READY_FOR_PICKUP"].includes(o.status) && <span className="self-center text-xs text-slate-600">{o.driverAssigned ? "🛵 Driver assigned" : "⏳ Finding driver…"}</span>}
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
