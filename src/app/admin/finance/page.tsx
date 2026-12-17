"use client";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Loading, Stat, Table, fmtDate, money } from "@/components/ui";

type F = { totals: Record<string, string>; ledgers: Record<string, number> };

export default function AdminFinance() {
  const f = useApi<F>("admin/finance", { interval: 20000 });
  const [ledger, setLedger] = useState("");
  const led = useApi<{ entries: { id: string; ledger: string; amount: string; description: string | null; createdAt: string }[] }>(`admin/ledger${ledger ? `?ledger=${ledger}` : ""}`);
  const ss = useApi<{ settlements: { id: string; shopName: string; orderNo: string; amount: string; status: string }[] }>("admin/shop-settlements?status=PENDING");
  const mc = useApi<{ entries: { id: string; shopName: string; orderNo: string; driver: string; amount: string; status: string }[] }>("admin/merchant-cash");
  const rf = useApi<{ refunds: { id: string; orderNo: string; amount: string; reason: string | null; status: string; createdAt: string }[] }>("admin/refunds");
  const pays = useApi<{ payments: { id: string; purpose: string; provider: string; gatewayOrderId: string; amount: string; status: string; failureReason: string | null; createdAt: string }[] }>("admin/payments");
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<unknown>) => { setErr(""); try { await fn(); await Promise.all([f.reload(), ss.reload(), rf.reload(), mc.reload(), led.reload(), pays.reload()]); } catch (e) { setErr((e as Error).message); } };
  if (f.loading) return <Loading />;
  if (!f.data) return <Alert>{f.error}</Alert>;
  const t = f.data.totals;
  const cards: [string, string, string?][] = [
    ["Total customer collections", t.customerCollections], ["Online collections", t.onlineCollections], ["COD collections", t.codCollections], ["Platform commissions", t.platformCommissions, "good"],
    ["Delivery commission (platform share)", t.deliveryPlatformShare, "good"], ["Subscriptions", t.subscriptions], ["Shopkeeper settlements – completed", t.shopkeeperSettlementsCompleted], ["Shopkeeper settlements – pending", t.shopkeeperSettlementsPending, "warn"],
    ["COD cash held by drivers for shops", t.merchantCodCashPending, "warn"], ["Driver earnings", t.driverEarnings], ["Driver outstanding dues", t.driverOutstandingDues, "warn"], ["Driver dues collected", t.driverDuesCollected],
    ["Platform owes drivers (online)", t.driverEarningsPayable], ["Refunds", t.refunds], ["Gateway charges (estimated)", t.gatewayChargesEstimated], ["NET platform revenue", t.netPlatformRevenue, "good"],
  ];
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold">Financial dashboard</h1>
      {err && <Alert>{err}</Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{cards.map(([l, v, tone]) => <Stat key={l} label={l} value={money(v)} tone={tone as "warn" | "good" | undefined} />)}</div>
      <Alert kind="info">Merchant money, driver money and platform revenue are kept in separate ledgers. Entries are append-only; corrections are posted as reversals.</Alert>

      <h2 className="font-bold">Refund requests</h2>
      <Table head={["Order", "Amount", "Reason", "Status", ""]}>
        {rf.data?.refunds.map((r) => <tr key={r.id}><td>#{r.orderNo}</td><td>{money(r.amount)}</td><td>{r.reason}</td><td><Badge s={r.status} /></td><td>{r.status !== "PROCESSED" && <Btn size="sm" onClick={() => run(() => api(`admin/refunds/${r.id}/process`, { body: {} }))}>Process refund</Btn>}</td></tr>)}
      </Table>

      <h2 className="font-bold">Pending shop settlements (online orders)</h2>
      <Table head={["Shop", "Order", "Amount", ""]}>
        {ss.data?.settlements.map((s) => <tr key={s.id}><td>{s.shopName}</td><td>#{s.orderNo}</td><td>{money(s.amount)}</td><td><Btn size="sm" onClick={() => { const ref = prompt("Bank/gateway settlement reference (UTR)?"); if (ref) void run(() => api(`admin/shop-settlements/${s.id}/complete`, { body: { reference: ref } })); }}>Mark settled</Btn></td></tr>)}
      </Table>

      <h2 className="font-bold">Merchant COD cash ledger</h2>
      <Table head={["Shop", "Order", "Driver", "Amount", "Status"]}>{mc.data?.entries.map((m) => <tr key={m.id}><td>{m.shopName}</td><td>#{m.orderNo}</td><td>{m.driver}</td><td>{money(m.amount)}</td><td><Badge s={m.status} /></td></tr>)}</Table>

      <h2 className="font-bold">Payments</h2>
      <Table head={["Date", "Purpose", "Provider", "Gateway ID", "Amount", "Status"]}>{pays.data?.payments.map((p) => <tr key={p.id}><td>{fmtDate(p.createdAt)}</td><td>{p.purpose}</td><td>{p.provider}</td><td className="font-mono text-xs">{p.gatewayOrderId}</td><td>{money(p.amount)}</td><td><Badge s={p.status} />{p.failureReason && <div className="text-xs text-red-600">{p.failureReason}</div>}</td></tr>)}</Table>

      <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold">Ledger</h2>
        <select className="rounded-lg border px-2 py-1 text-sm" value={ledger} onChange={(e) => setLedger(e.target.value)}><option value="">All ledgers</option>{Object.keys(f.data.ledgers).map((l) => <option key={l}>{l}</option>)}</select></div>
      <Table head={["Date", "Ledger", "Amount", "Description"]}>{led.data?.entries.map((e) => <tr key={e.id}><td>{fmtDate(e.createdAt)}</td><td className="font-mono text-xs">{e.ledger}</td><td className={Number(e.amount) < 0 ? "text-red-600" : ""}>{money(e.amount)}</td><td>{e.description}</td></tr>)}</Table>
    </div>
  );
}
