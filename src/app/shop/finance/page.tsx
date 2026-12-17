"use client";
import { useState } from "react";
import { api, download, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Card, Loading, Stat, Table, fmtDate, money } from "@/components/ui";

type F = {
  summary: Record<"totalSales" | "onlineSales" | "codSales" | "platformCommission" | "pendingSettlements" | "completedSettlements" | "codCashPendingFromDrivers" | "codCashReceived" | "refunds", string>;
  transactions: { orderId: string; orderNo: string; date: string; status: string; method: string; subtotal: string; tax: string; commission: string; net: string; cash: string | null }[];
};

export default function ShopFinance() {
  const { data, loading, reload } = useApi<F>("shop/finance");
  const [err, setErr] = useState("");
  if (loading) return <Loading />;
  if (!data) return null;
  const s = data.summary;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-2xl font-extrabold">Finance</h1>
        <Btn variant="secondary" onClick={() => download("shop/statement.csv", "settlement-statement.csv").catch((e) => setErr(e.message))}>⬇ Download settlement statement (CSV)</Btn></div>
      {err && <Alert>{err}</Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total sales" value={money(s.totalSales)} /><Stat label="Online sales" value={money(s.onlineSales)} /><Stat label="COD sales" value={money(s.codSales)} /><Stat label="Platform commission" value={money(s.platformCommission)} />
        <Stat label="Pending settlement (online)" value={money(s.pendingSettlements)} tone="warn" sub="Paid by customers, to be settled to your bank" /><Stat label="Completed settlements" value={money(s.completedSettlements)} tone="good" />
        <Stat label="COD cash with drivers" value={money(s.codCashPendingFromDrivers)} tone="warn" sub="Drivers must hand this over to you" /><Stat label="COD cash received" value={money(s.codCashReceived)} />
        <Stat label="Refunds" value={money(s.refunds)} />
      </div>
      <Alert kind="info">COD orders: the driver collects the full amount. The driver hands you the product amount (minus commission) — confirm below when you receive it. This is tracked separately from online settlements.</Alert>
      <h2 className="font-bold">Transactions</h2>
      <Table head={["Order", "Date", "Status", "Payment", "Amount", "Commission", "You get", "COD cash"]}>
        {data.transactions.map((t) => (
          <tr key={t.orderId}><td className="font-semibold">#{t.orderNo}</td><td>{fmtDate(t.date)}</td><td><Badge s={t.status} /></td><td>{t.method}</td><td>{money(Number(t.subtotal) + Number(t.tax))}</td><td>{money(t.commission)}</td><td className="font-bold">{money(t.net)}</td>
            <td>{t.method === "COD" && t.status === "DELIVERED" ? (t.cash === "PENDING" ? <Btn size="sm" onClick={async () => { await api(`shop/cash/${t.orderId}/confirm`, { body: {} }); await reload(); }}>Confirm received</Btn> : t.cash ? <Badge s={t.cash} /> : "–") : "–"}</td></tr>
        ))}
      </Table>
    </div>
  );
}
