"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, openPrivate, useApi } from "@/lib/client";
import { Alert, Badge, Btn, Card, Field, Input, Loading, Table, fmtDate, money } from "@/components/ui";

type D = { id: string; fullName: string; phone: string; vehicleType: string; vehicleNumber: string | null; status: string; isOnline: boolean; outstandingDues: string; earningsPayable: string; totalEarned: string };
type Detail = {
  partner: D & { licenceNumber: string | null; address: string | null };
  documents: { id: string; type: string; fileUrl: string }[];
  deliveries: { orderNo: string; at: string; earning: string; method: string }[];
  transactions: { id: string; type: string; note: string | null; duesDelta: string; duesAfter: string; createdAt: string }[];
  settlements: { id: string; amount: string; status: string; receiptNo: string | null; createdAt: string }[];
};

function Panel({ id, onDone }: { id: string; onDone: () => void }) {
  const d = useApi<Detail>(`admin/drivers/${id}`);
  const [msg, setMsg] = useState<{ k: "error" | "success"; t: string } | null>(null);
  const [adj, setAdj] = useState({ amount: "", note: "" });
  const run = async (fn: () => Promise<unknown>) => { setMsg(null); try { await fn(); setMsg({ k: "success", t: "Done" }); await d.reload(); onDone(); } catch (e) { setMsg({ k: "error", t: (e as Error).message }); } };
  if (!d.data) return <Loading />;
  const p = d.data.partner;
  const act = (action: string) => { const reason = ["REJECT", "SUSPEND"].includes(action) ? prompt("Reason?") : undefined; if (["REJECT", "SUSPEND"].includes(action) && !reason) return; void run(() => api(`admin/drivers/${id}/action`, { body: { action, reason } })); };
  return (
    <Card className="space-y-3 border-emerald-400">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">{p.fullName} <Badge s={p.status} /></h2>
        <div className="flex gap-2">{p.status !== "APPROVED" && <Btn size="sm" onClick={() => act(p.status === "SUSPENDED" ? "REINSTATE" : "APPROVE")}>{p.status === "SUSPENDED" ? "Reinstate" : "Approve"}</Btn>}{p.status === "PENDING" && <Btn size="sm" variant="danger" onClick={() => act("REJECT")}>Reject</Btn>}{p.status === "APPROVED" && <Btn size="sm" variant="danger" onClick={() => act("SUSPEND")}>Suspend</Btn>}</div></div>
      {msg && <Alert kind={msg.k}>{msg.t}</Alert>}
      <div className="text-sm text-slate-600">{p.phone} · {p.vehicleType} {p.vehicleNumber} · Licence {p.licenceNumber ?? "–"} · {p.address}</div>
      <div className="flex flex-wrap gap-2">{d.data.documents.map((x) => <Btn key={x.id} size="sm" variant="secondary" onClick={() => openPrivate(x.fileUrl).catch((e) => setMsg({ k: "error", t: e.message }))}>📄 {x.type}</Btn>)}{!d.data.documents.length && <span className="text-sm text-slate-500">No documents</span>}</div>
      <div className="grid gap-2 sm:grid-cols-3 text-sm"><div className="rounded-xl bg-slate-50 p-2">Outstanding dues <b className="block text-lg text-red-600">{money(p.outstandingDues)}</b></div><div className="rounded-xl bg-slate-50 p-2">Total earned <b className="block text-lg">{money(p.totalEarned)}</b></div><div className="rounded-xl bg-slate-50 p-2">Earnings payable (online) <b className="block text-lg">{money(p.earningsPayable)}</b></div></div>
      <div className="rounded-xl border p-3"><h3 className="font-semibold">Adjust dues (audited)</h3>
        <div className="mt-1 grid gap-2 sm:grid-cols-3"><Field label="Amount ₹ (negative reduces dues)"><Input type="number" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} /></Field><Field label="Reason"><Input value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} /></Field>
          <div className="flex items-end"><Btn size="sm" disabled={!adj.amount || adj.note.length < 5} onClick={() => run(async () => { await api(`admin/drivers/${id}/adjust`, { body: { amount: Number(adj.amount), note: adj.note } }); setAdj({ amount: "", note: "" }); })}>Apply</Btn></div></div></div>
      <h3 className="font-semibold">Recent deliveries</h3>
      <Table head={["Order", "Delivered", "Payment", "Earning"]}>{d.data.deliveries.map((x) => <tr key={x.orderNo}><td>#{x.orderNo}</td><td>{fmtDate(x.at)}</td><td>{x.method}</td><td>{money(x.earning)}</td></tr>)}</Table>
      <h3 className="font-semibold">Wallet transactions</h3>
      <Table head={["Date", "Type", "Dues Δ", "Dues after"]}>{d.data.transactions.map((x) => <tr key={x.id}><td>{fmtDate(x.createdAt)}</td><td>{x.type.replace(/_/g, " ")}<div className="text-xs text-slate-500">{x.note}</div></td><td>{money(x.duesDelta)}</td><td>{money(x.duesAfter)}</td></tr>)}</Table>
      <h3 className="font-semibold">Settlements</h3>
      <Table head={["Date", "Amount", "Status", "Receipt"]}>{d.data.settlements.map((x) => <tr key={x.id}><td>{fmtDate(x.createdAt)}</td><td>{money(x.amount)}</td><td><Badge s={x.status} /></td><td>{x.receiptNo ?? "–"}</td></tr>)}</Table>
    </Card>
  );
}

function Inner() {
  const [status, setStatus] = useState(useSearchParams().get("status") ?? "");
  const { data, loading, reload } = useApi<{ drivers: D[] }>(`admin/drivers${status ? `?status=${status}` : ""}`);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold">Delivery partners</h1>
      <div className="flex flex-wrap gap-1">{["", "PENDING", "APPROVED", "REJECTED", "SUSPENDED"].map((s) => <button key={s} onClick={() => setStatus(s)} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${status === s ? "bg-slate-900 text-white" : "bg-slate-200"}`}>{s || "All"}</button>)}</div>
      {loading ? <Loading /> : <Table head={["Driver", "Vehicle", "Status", "Online", "Owes platform", "Total earned", ""]}>
        {data?.drivers.map((d) => <tr key={d.id}><td className="font-semibold">{d.fullName}<div className="text-xs text-slate-500">{d.phone}</div></td><td>{d.vehicleType}</td><td><Badge s={d.status} /></td><td>{d.isOnline ? "🟢" : "⚪"}</td><td className={Number(d.outstandingDues) > 0 ? "font-bold text-red-600" : ""}>{money(d.outstandingDues)}</td><td>{money(d.totalEarned)}</td><td><Btn size="sm" variant="secondary" onClick={() => setOpen(open === d.id ? null : d.id)}>{open === d.id ? "Close" : "Manage"}</Btn></td></tr>)}
      </Table>}
      {open && <Panel key={open} id={open} onDone={reload} />}
    </div>
  );
}
export default function AdminDrivers() { return <Suspense><Inner /></Suspense>; }
