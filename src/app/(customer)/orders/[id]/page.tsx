"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, useApi } from "@/lib/client";
import { useApp } from "@/components/providers";
import { Alert, Badge, Btn, Card, Loading, PaymentPanel, fmtDate, money } from "@/components/ui";
import { OsmMap, routeLink } from "@/components/OsmMap";

type Pay = { id: string; status: string; amount: string; qrImage: string | null; upiIntent: string | null; simulator: boolean; failureReason: string | null };
type Resp = {
  order: { id: string; orderNo: string; status: string; paymentMethod: "ONLINE" | "COD"; paymentStatus: string; subtotal: string; taxAmount: string; deliveryFee: string; total: string; deliveryOtp: string; cancelReason: string | null; createdAt: string; partnerId: string | null; addressSnapshot: { line1: string; lat?: number | null; lng?: number | null; village?: string | null } };
  items: { id: string; name: string; unit: string; quantity: number; lineTotal: string }[];
  history: { id: string; status: string; note: string | null; createdAt: string }[];
  shop: { name: string; phone: string; address: string };
  driver: { name: string; phone: string | null; vehicle: string; lat: number | null; lng: number | null } | null;
  payment: Pay | null; reviewed: boolean;
};
const STEPS = [["NEW", "Order placed"], ["ACCEPTED", "Shop accepted"], ["PREPARING", "Preparing"], ["READY_FOR_PICKUP", "Ready for pickup"], ["PICKED_UP", "Out for delivery"], ["DELIVERED", "Delivered"]];

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { user, t } = useApp();
  const { data, loading, error, reload } = useApi<Resp>(user ? `orders/${id}` : null, { interval: 6000 });
  const waiting = data?.order.status === "PENDING_PAYMENT";
  const ps = useApi<{ orderStatus: string }>(waiting && data?.payment?.status === "PENDING" ? `orders/${id}/payment-status` : null, { interval: 3000 });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ k: "error" | "success"; t: string } | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  useEffect(() => { if (ps.data && data && ps.data.orderStatus !== data.order.status) void reload(); }, [ps.data, data, reload]);

  if (loading) return <Loading />;
  if (!user) return <Alert kind="info"><Link href={`/login?next=/orders/${id}`} className="font-semibold underline">Login</Link> to view this order.</Alert>;
  if (error || !data) return <Alert>{error ?? "Order not found"}</Alert>;
  const { order: o, payment } = data;
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setMsg(null); try { await fn(); await reload(); await ps.reload(); } catch (e) { setMsg({ k: "error", t: (e as Error).message }); } finally { setBusy(false); } };
  const idx = STEPS.findIndex(([s]) => s === o.status);
  const active = ["ACCEPTED", "PREPARING", "READY_FOR_PICKUP", "PICKED_UP"].includes(o.status);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-start justify-between"><div><h1 className="text-2xl font-extrabold">Order #{o.orderNo}</h1><div className="text-sm text-slate-500">{data.shop.name} · {fmtDate(o.createdAt)}</div></div><Badge s={o.status} /></div>
      {msg && <Alert kind={msg.k}>{msg.t}</Alert>}

      {o.status === "PENDING_PAYMENT" && (
        payment && payment.status === "PENDING"
          ? <PaymentPanel payment={payment} busy={busy} onSimulate={(outcome) => act(() => api("payments/simulate", { body: { paymentId: payment.id, outcome } }))} />
          : <Card className="space-y-2"><Alert kind="warn">{payment?.status === "FAILED" ? `Payment failed${payment.failureReason ? ` (${payment.failureReason})` : ""}.` : "Payment not completed yet."} Your order is on hold and will be cancelled automatically if unpaid.</Alert>
              <Btn loading={busy} onClick={() => act(() => api(`orders/${id}/pay`, { method: "POST", body: {} }))}>{t("Pay now")} · {money(o.total)}</Btn></Card>
      )}
      {o.status === "CANCELLED" && <Alert>Order cancelled{o.cancelReason ? `: ${o.cancelReason}` : ""}. {o.paymentStatus === "REFUND_PENDING" && "Your refund is being processed."} {o.paymentStatus === "REFUNDED" && "Your payment has been refunded."}</Alert>}

      {o.status !== "CANCELLED" && o.status !== "PENDING_PAYMENT" && (
        <Card>
          <ol className="space-y-3">
            {STEPS.map(([s, label], i) => {
              const h = data.history.find((x) => x.status === s);
              return <li key={s} className="flex items-center gap-3"><span className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-bold ${i <= idx ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-500"}`}>{i < idx || o.status === "DELIVERED" ? "✓" : i + 1}</span>
                <div className={i <= idx ? "font-semibold" : "text-slate-400"}>{label}{h && <span className="ml-2 text-xs font-normal text-slate-500">{fmtDate(h.createdAt)}</span>}</div></li>;
            })}
          </ol>
        </Card>
      )}

      {active && (
        <Card className="text-center">
          <div className="text-sm text-slate-500">{t("Delivery OTP")} – tell it to the delivery partner only when you receive your order</div>
          <div className="my-1 text-4xl font-extrabold tracking-[0.4em]">{o.deliveryOtp}</div>
        </Card>
      )}
      {data.driver && active && (
        <Card className="space-y-2">
          <div className="font-bold">🛵 {data.driver.name} <span className="text-sm font-normal text-slate-500">({data.driver.vehicle})</span></div>
          {data.driver.phone && <a href={`tel:${data.driver.phone}`} className="inline-block rounded-lg border px-3 py-1.5 text-sm font-semibold">📞 Call driver</a>}
          {o.status === "PICKED_UP" && data.driver.lat != null && data.driver.lng != null && <>
            <OsmMap lat={data.driver.lat} lng={data.driver.lng} />
            {o.addressSnapshot.lat != null && <a className="text-sm font-semibold text-emerald-700" target="_blank" rel="noreferrer" href={routeLink({ lat: data.driver.lat, lng: data.driver.lng }, { lat: o.addressSnapshot.lat, lng: o.addressSnapshot.lng! })}>View route on OpenStreetMap →</a>}
          </>}
        </Card>
      )}
      {active && !data.driver && <Alert kind="info">Finding a delivery partner near the shop…</Alert>}

      <Card>
        <h2 className="mb-2 font-bold">Items</h2>
        {data.items.map((i) => <div key={i.id} className="flex justify-between py-0.5 text-sm"><span>{i.name} ({i.unit}) × {i.quantity}</span><span>{money(i.lineTotal)}</span></div>)}
        <div className="mt-2 space-y-0.5 border-t pt-2 text-sm">
          <div className="flex justify-between"><span>Subtotal</span><span>{money(o.subtotal)}</span></div>
          {Number(o.taxAmount) > 0 && <div className="flex justify-between"><span>Tax</span><span>{money(o.taxAmount)}</span></div>}
          <div className="flex justify-between"><span>Delivery fee</span><span>{money(o.deliveryFee)}</span></div>
          <div className="flex justify-between text-lg font-extrabold"><span>Total</span><span>{money(o.total)}</span></div>
          <div className="flex justify-between text-slate-600"><span>Payment</span><span>{o.paymentMethod === "COD" ? "Cash on Delivery" : "Online (UPI)"} · <Badge s={o.paymentStatus} /></span></div>
        </div>
        <div className="mt-2 text-sm text-slate-500">Deliver to: {o.addressSnapshot.line1}{o.addressSnapshot.village && `, ${o.addressSnapshot.village}`}</div>
      </Card>

      <div className="flex flex-wrap gap-2">
        {["PENDING_PAYMENT", "NEW"].includes(o.status) && <Btn variant="danger" loading={busy} onClick={() => { const reason = prompt("Reason for cancelling?", "Changed my mind"); if (reason) void act(() => api(`orders/${id}/cancel`, { body: { reason } })); }}>Cancel order</Btn>}
        <a href={`tel:${data.shop.phone}`} className="rounded-xl border px-4 py-2.5 font-semibold">📞 Call shop</a>
        <Link href="/contact" className="rounded-xl border px-4 py-2.5 font-semibold">Need help?</Link>
      </div>

      {o.status === "DELIVERED" && !data.reviewed && (
        <Card className="space-y-2"><h2 className="font-bold">Rate this shop</h2>
          <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`${n} stars`} onClick={() => setRating(n)} className={`text-3xl ${n <= rating ? "text-amber-500" : "text-slate-300"}`}>★</button>)}</div>
          <input className="w-full rounded-xl border px-3 py-2" placeholder="Write a comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} />
          <Btn loading={busy} onClick={() => act(() => api(`orders/${id}/review`, { body: { rating, comment: comment || undefined } }))}>Submit review</Btn></Card>
      )}
    </div>
  );
}
