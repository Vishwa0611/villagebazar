"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Card, Input, Loading, Stat, money } from "@/components/ui";
import { OsmMap, pointLink, routeLink } from "@/components/OsmMap";

type Me = {
  partner: { status: string; rejectReason: string | null; isOnline: boolean; fullName: string; lat: number | null; lng: number | null };
  wallet: { outstandingDues: string; earningsPayable: string };
  block: { blocked: boolean; reason: string | null; dues: string };
  earnings: { today: string; week: string; completedDeliveries: number };
};
type Offer = { id: string; expiresAt: string; distanceToShopKm: number; orderNo: string; earning: string; paymentMethod: string; cashToCollect: string; deliveryDistanceKm: number; shop: { name: string; address: string }; dropoff: { area: string } };
type Active = {
  id: string; orderNo: string; status: string; paymentMethod: string; cashToCollect: string; earning: string; instructions: string | null; distanceKm: number;
  shop: { name: string; phone: string; address: string; lat: number; lng: number };
  customer: { name: string | null; phone?: string; address: { line1?: string; landmark?: string | null; village?: string | null; city?: string | null; lat?: number | null; lng?: number | null } };
  items: { name: string; quantity: number }[];
};

function getPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((res) => {
    if (!navigator.geolocation) return res(null);
    navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }), () => res(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 });
  });
}

function Countdown({ to }: { to: string }) {
  const [n, setN] = useState(() => Math.max(0, Math.round((new Date(to).getTime() - Date.now()) / 1000)));
  useEffect(() => { const t = setInterval(() => setN(Math.max(0, Math.round((new Date(to).getTime() - Date.now()) / 1000))), 1000); return () => clearInterval(t); }, [to]);
  return <span className="font-mono font-bold text-red-600">{n}s</span>;
}

export default function DriverHome() {
  const router = useRouter();
  const me = useApi<Me>("driver/me", { interval: 15000 });
  const online = !!me.data?.partner.isOnline && me.data.partner.status === "APPROVED";
  const offers = useApi<{ offers: Offer[] }>(online ? "driver/offers" : null, { interval: 4000 });
  const active = useApi<{ active: Active | null }>(me.data?.partner.status === "APPROVED" ? "driver/active" : null, { interval: 5000 });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [otp, setOtp] = useState("");
  const [done, setDone] = useState<{ cashCollected: string; driverEarning: string } | null>(null);
  useEffect(() => { if (me.error && /registration/i.test(me.error)) router.replace("/driver/register"); }, [me.error, router]);

  // Location sharing while online (falls back to last known position if GPS is unavailable).
  const ping = useCallback(async () => {
    const pos = (await getPosition()) ?? (me.data?.partner.lat != null ? { lat: me.data.partner.lat, lng: me.data.partner.lng! } : null);
    if (pos) await api("driver/location", { body: pos }).catch(() => {});
  }, [me.data?.partner.lat, me.data?.partner.lng]);
  useEffect(() => { if (!online) return; void ping(); const t = setInterval(ping, 20000); return () => clearInterval(t); }, [online, ping]);

  const run = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); setErr(""); try { await fn(); await Promise.all([me.reload(), active.reload(), offers.reload()]); } catch (e) { setErr((e as Error).message); } finally { setBusy(""); } };
  if (me.loading) return <Loading />;
  if (!me.data) return <Alert>{me.error}</Alert>;
  const { partner, block, wallet, earnings } = me.data;
  const a = active.data?.active;

  if (partner.status !== "APPROVED") return <Alert kind={partner.status === "PENDING" ? "warn" : "error"}>{partner.status === "PENDING" ? "Your registration is waiting for admin approval. You will be notified." : `Your account is ${partner.status.toLowerCase()}. ${partner.rejectReason ?? ""}`}</Alert>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="text-xl font-extrabold">Hello, {partner.fullName.split(" ")[0]}</h1><Badge s={online ? "ONLINE" : "OFFLINE"} /></div>
      {block.blocked && <Alert><b>Account restricted.</b> {block.reason} <Link href="/driver/wallet" className="ml-1 font-semibold underline">Pay now →</Link></Alert>}
      {err && <Alert>{err}</Alert>}
      <Btn size="lg" className="w-full" variant={online ? "secondary" : "primary"} loading={busy === "online"} onClick={() => run("online", async () => { const pos = online ? null : await getPosition(); await api("driver/status", { body: { online: !online, ...(pos ?? {}) } }); })}>
        {online ? "🔴 Go offline" : "🟢 Go online"}
      </Btn>
      <div className="grid grid-cols-3 gap-2"><Stat label="Today" value={money(earnings.today)} /><Stat label="This week" value={money(earnings.week)} /><Stat label="Deliveries" value={earnings.completedDeliveries} /></div>
      <div className="grid grid-cols-2 gap-2"><Stat label="You owe platform" value={money(wallet.outstandingDues)} tone={Number(wallet.outstandingDues) > 0 ? "warn" : "good"} /><Stat label="Platform owes you" value={money(wallet.earningsPayable)} /></div>

      {done && <Alert kind="success">✅ Delivered! {Number(done.cashCollected) > 0 && <>Cash collected: <b>{money(done.cashCollected)}</b>. </>}Your earning: <b>{money(done.driverEarning)}</b>. <Link href="/driver/wallet" className="underline">View wallet</Link></Alert>}

      {a ? (
        <Card className="space-y-3 border-2 border-emerald-500">
          <div className="flex items-start justify-between"><div className="text-lg font-bold">Active delivery #{a.orderNo}</div><Badge s={a.status} /></div>
          <div className="text-sm">Earning <b>{money(a.earning)}</b> · {a.paymentMethod === "COD" ? <b className="text-red-600">Collect {money(a.cashToCollect)} cash</b> : <b className="text-emerald-700">Paid online – no cash</b>} · {a.distanceKm} km</div>
          {a.status !== "PICKED_UP" ? (
            <>
              <div className="rounded-xl bg-slate-50 p-3 text-sm"><div className="font-bold">1. Pick up from {a.shop.name}</div><div>{a.shop.address}</div><a className="font-semibold text-emerald-700" href={`tel:${a.shop.phone}`}>📞 {a.shop.phone}</a>
                <div className="mt-1 text-slate-600">{a.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}</div></div>
              <OsmMap lat={a.shop.lat} lng={a.shop.lng} height={160} />
              <a target="_blank" rel="noreferrer" className="block text-center font-semibold text-emerald-700" href={me.data.partner.lat != null ? routeLink({ lat: me.data.partner.lat, lng: me.data.partner.lng! }, a.shop) : pointLink(a.shop.lat, a.shop.lng)}>🧭 Navigate to shop</a>
              {a.status === "READY_FOR_PICKUP" ? <Btn size="lg" className="w-full" loading={busy === "pick"} onClick={() => run("pick", () => api(`driver/orders/${a.id}/pickup`, { body: {} }))}>📦 I have picked up the package</Btn> : <Alert kind="warn">Shop is still preparing the order ({a.status.replace("_", " ").toLowerCase()}). You can pick up when it is ready.</Alert>}
            </>
          ) : (
            <>
              <div className="rounded-xl bg-slate-50 p-3 text-sm"><div className="font-bold">2. Deliver to {a.customer.name}</div><div>{a.customer.address.line1}{a.customer.address.landmark && ` (${a.customer.address.landmark})`}</div><div>{[a.customer.address.village, a.customer.address.city].filter(Boolean).join(", ")}</div>
                {a.customer.phone && <a className="font-semibold text-emerald-700" href={`tel:${a.customer.phone}`}>📞 {a.customer.phone}</a>}{a.instructions && <div className="mt-1 rounded bg-amber-50 p-1.5">📝 {a.instructions}</div>}</div>
              {a.customer.address.lat != null && <a target="_blank" rel="noreferrer" className="block text-center font-semibold text-emerald-700" href={pointLink(a.customer.address.lat, a.customer.address.lng!)}>🧭 Navigate to customer</a>}
              <div className="space-y-2"><div className="text-sm font-semibold">Ask the customer for their 4-digit delivery OTP{a.paymentMethod === "COD" && ` and collect ${money(a.cashToCollect)}`}</div>
                <Input inputMode="numeric" maxLength={4} placeholder="0000" className="text-center text-2xl tracking-[0.5em]" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} />
                <Btn size="lg" className="w-full" disabled={otp.length !== 4} loading={busy === "deliver"} onClick={() => run("deliver", async () => { const r = await api<{ cashCollected: string; driverEarning: string }>(`driver/orders/${a.id}/deliver`, { body: { otp } }); setDone(r); setOtp(""); })}>✅ Confirm delivery</Btn></div>
            </>
          )}
        </Card>
      ) : online ? (
        <div className="space-y-3">
          <h2 className="font-bold">Delivery offers</h2>
          {!offers.data?.offers.length && <Card className="text-center text-slate-500">🔎 Looking for orders near you…<div className="text-xs">Keep this screen open. New offers appear automatically.</div></Card>}
          {offers.data?.offers.map((o) => (
            <Card key={o.id} className="space-y-2 border-2 border-amber-400">
              <div className="flex justify-between"><b>New order #{o.orderNo}</b><span>⏱ <Countdown to={o.expiresAt} /></span></div>
              <div className="text-sm">🏪 {o.shop.name} · {o.distanceToShopKm} km from you<br />📍 Drop: {o.dropoff.area} · {o.deliveryDistanceKm} km</div>
              <div className="flex justify-between text-sm"><span>Earn <b className="text-lg text-emerald-700">{money(o.earning)}</b></span><span>{o.paymentMethod === "COD" ? `Cash ${money(o.cashToCollect)}` : "Prepaid"}</span></div>
              <div className="flex gap-2"><Btn className="flex-1" loading={busy === o.id} onClick={() => run(o.id, () => api(`driver/offers/${o.id}/accept`, { body: {} }))}>Accept</Btn><Btn variant="ghost" onClick={() => run(o.id, () => api(`driver/offers/${o.id}/decline`, { body: {} }))}>Decline</Btn></div>
            </Card>
          ))}
        </div>
      ) : <Alert kind="info">You are offline. Go online to receive delivery offers.</Alert>}
    </div>
  );
}
